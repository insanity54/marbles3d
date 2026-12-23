import { test, describe } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  parseYouTubeInput,
  parseUrl,
  extractChannelHandle,
  extractChannelId,
  extractVideoId,
  cleanCommentText,
  cleanDisplayName,
  parseAvatarUrl,
  parseChannelPage,
  decodeHtmlEntities,
  decodeContinuationToken,
  parseInnertubeComments,
  extractJsonObjectAfter,
  resolveYouTubeInput,
} from '../lib/youtube.ts';

describe('parseYouTubeInput', () => {
  test('@handle shorthand', () => {
    assert.deepEqual(parseYouTubeInput('@AverageMann'), { type: 'handle', handle: 'AverageMann' });
    assert.deepEqual(parseYouTubeInput('  @insanity54  '), { type: 'handle', handle: 'insanity54' });
  });

  test('channel URL with @handle', () => {
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/@00p13p'),
      { type: 'handle', handle: '00p13p' }
    );
    assert.deepEqual(
      parseYouTubeInput('youtube.com/@Vorzna'),
      { type: 'handle', handle: 'Vorzna' }
    );
  });

  test('channel URL with channel ID', () => {
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/channel/UCQ8mW2rOZY-Kqm_ZswCoVUg'),
      { type: 'channelId', channelId: 'UCQ8mW2rOZY-Kqm_ZswCoVUg' }
    );
  });

  test('bare channel ID', () => {
    assert.deepEqual(
      parseYouTubeInput('UCQ8mW2rOZY-Kqm_ZswCoVUg'),
      { type: 'channelId', channelId: 'UCQ8mW2rOZY-Kqm_ZswCoVUg' }
    );
  });

  test('video URLs', () => {
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
      { type: 'video', videoId: 'dQw4w9WgXcQ' }
    );
    assert.deepEqual(
      parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ'),
      { type: 'video', videoId: 'dQw4w9WgXcQ' }
    );
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/shorts/abc123'),
      { type: 'video', videoId: 'abc123' }
    );
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/live/xyz789'),
      { type: 'video', videoId: 'xyz789' }
    );
    assert.deepEqual(
      parseYouTubeInput('https://www.youtube.com/embed/embedId'),
      { type: 'video', videoId: 'embedId' }
    );
  });

  test('invalid / empty input returns null', () => {
    assert.equal(parseYouTubeInput(''), null);
    assert.equal(parseYouTubeInput('   '), null);
    assert.equal(parseYouTubeInput('https://example.com/not-youtube'), null);
  });
});

describe('parseUrl / extractors', () => {
  test('parseUrl handles @ prefix and schemeless URLs', () => {
    assert.equal(parseUrl('@foo').href, 'https://www.youtube.com/@foo');
    assert.equal(parseUrl('youtube.com/@foo').href, 'https://youtube.com/@foo');
  });

  test('extractChannelHandle', () => {
    assert.equal(extractChannelHandle(new URL('https://www.youtube.com/@foo')), 'foo');
    assert.equal(extractChannelHandle(new URL('https://www.youtube.com/channel/UCQ8mW2rOZY-Kqm_ZswCoVUg')), null);
  });

  test('extractChannelId only accepts valid UC ids', () => {
    assert.equal(extractChannelId(new URL('https://www.youtube.com/channel/UCQ8mW2rOZY-Kqm_ZswCoVUg')), 'UCQ8mW2rOZY-Kqm_ZswCoVUg');
    assert.equal(extractChannelId(new URL('https://www.youtube.com/channel/not-a-channel')), null);
  });

  test('extractVideoId', () => {
    assert.equal(extractVideoId(new URL('https://www.youtube.com/watch?v=abc')), 'abc');
    assert.equal(extractVideoId(new URL('https://youtu.be/abc')), 'abc');
    assert.equal(extractVideoId(new URL('https://www.youtube.com/@foo')), null);
  });
});

describe('cleanCommentText', () => {
  test('strips tags, decodes entities, collapses whitespace', () => {
    assert.equal(cleanCommentText('<b>Hi</b> &amp;   bye'), 'Hi & bye');
    assert.equal(cleanCommentText('a'.repeat(300)).length, 200);
    assert.equal(cleanCommentText(''), '');
  });
});

describe('parseAvatarUrl', () => {
  test('accepts youtube/google avatar hosts over https only', () => {
    assert.ok(parseAvatarUrl('https://yt3.googleusercontent.com/abc'));
    assert.ok(parseAvatarUrl('https://i.ytimg.com/vi/x/hq.jpg'));
    assert.equal(parseAvatarUrl('http://yt3.googleusercontent.com/abc'), null);
    assert.equal(parseAvatarUrl('https://evil.example.com/abc'), null);
    assert.equal(parseAvatarUrl(null), null);
  });
});

describe('resolveYouTubeInput (with mocked YouTube API)', () => {
  function fakeFetch(responses) {
    const calls = [];
    const fn = async (url) => {
      calls.push(url);
      for (const [matcher, body] of responses) {
        if (url.includes(matcher)) {
          return { json: async () => body };
        }
      }
      return { json: async () => ({}) };
    };
    fn.calls = calls;
    return fn;
  }

  test('handle lookup calls channels?forHandle=', async () => {
    const f = fakeFetch([['channels', {
      items: [{ id: 'UCabc', snippet: { title: 'Average Mann', thumbnails: { default: { url: 'https://yt3.googleusercontent.com/a' } } } }]
    }]]);
    const players = await resolveYouTubeInput('@AverageMann', 'KEY123', f);
    assert.equal(f.calls.length, 1);
    assert.ok(f.calls[0].includes('channels?part=snippet&forHandle=AverageMann&key=KEY123'));
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Average Mann');
    assert.equal(players[0].youtube_id, 'UCabc');
    assert.equal(players[0].avatar_url, 'https://yt3.googleusercontent.com/a');
    assert.equal(players[0].source_url, '@AverageMann');
  });

  test('channel ID lookup calls channels?id=', async () => {
    const f = fakeFetch([['channels', {
      items: [{ id: 'UCQ8mW2rOZY-Kqm_ZswCoVUg', snippet: { title: 'Some Channel', thumbnails: { default: { url: 'https://yt3.googleusercontent.com/b' } } } }]
    }]]);
    const players = await resolveYouTubeInput('UCQ8mW2rOZY-Kqm_ZswCoVUg', 'KEY123', f);
    assert.ok(f.calls[0].includes('channels?part=snippet&id=UCQ8mW2rOZY-Kqm_ZswCoVUg&key=KEY123'));
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Some Channel');
  });

  test('video lookup calls commentThreads and maps commenters', async () => {
    const f = fakeFetch([['commentThreads', {
      items: [{
        snippet: {
          topLevelComment: {
            snippet: {
              authorDisplayName: 'Alice',
              authorProfileImageUrl: 'https://yt3.googleusercontent.com/c',
              authorChannelId: { value: 'UCalice' },
              textDisplay: '<b>Nice</b> video &amp; stuff'
            }
          }
        }
      }]
    }]]);
    const players = await resolveYouTubeInput('https://youtu.be/dQw4w9WgXcQ', 'KEY123', f);
    assert.ok(f.calls[0].includes('commentThreads?part=snippet&videoId=dQw4w9WgXcQ'));
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Alice');
    assert.equal(players[0].message, 'Nice video & stuff');
    assert.equal(players[0].youtube_id, 'UCalice');
  });

  test('YouTube API error is surfaced as thrown Error', async () => {
    const f = fakeFetch([['channels', {
      error: { code: 400, message: 'API key not valid. Please pass a valid API key.' }
    }]]);
    await assert.rejects(
      () => resolveYouTubeInput('@AverageMann', 'BADKEY', f),
      /API key not valid/
    );
  });

  test('unrecognized input returns [] without calling API', async () => {
    const f = fakeFetch([]);
    const players = await resolveYouTubeInput('https://example.com/nope', 'KEY', f);
    assert.deepEqual(players, []);
    assert.equal(f.calls.length, 0);
  });

  test('falls back to public channel page when API key is invalid', async () => {
    const pageHtml = `<html><head>
      <meta property="og:title" content="Average Man">
      <meta property="og:image" content="https://yt3.googleusercontent.com/avatar">
      <link rel="canonical" href="https://www.youtube.com/channel/UCPhb09d7ErdQtg2cJK778LA">
    </head></html>`;
    const calls = [];
    const f = async (url) => {
      calls.push(url);
      if (url.includes('googleapis.com')) {
        return { ok: false, json: async () => ({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }) };
      }
      if (url.includes('youtube.com/@AverageMann')) {
        return { ok: true, text: async () => pageHtml };
      }
      return { ok: false, text: async () => '' };
    };
    const players = await resolveYouTubeInput('@AverageMann', 'BADKEY', f);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].includes('googleapis.com/youtube/v3/channels'));
    assert.ok(calls[1].includes('youtube.com/@AverageMann'));
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Average Man');
    assert.equal(players[0].youtube_id, 'UCPhb09d7ErdQtg2cJK778LA');
    assert.equal(players[0].avatar_url, 'https://yt3.googleusercontent.com/avatar');
    assert.equal(players[0].source_url, '@AverageMann');
  });

  test('falls back to public channel page when API key is empty', async () => {
    const pageHtml = `<html><head>
      <meta property="og:title" content="Vorzna">
      <meta property="og:image" content="https://yt3.googleusercontent.com/v">
      <link rel="canonical" href="https://www.youtube.com/channel/UCX_vcXgRDQoRcDD0zPvqufw">
    </head></html>`;
    const calls = [];
    const f = async (url) => {
      calls.push(url);
      return { ok: true, text: async () => pageHtml };
    };
    const players = await resolveYouTubeInput('https://www.youtube.com/@Vorzna', '', f);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('youtube.com/@Vorzna'));
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Vorzna');
  });

  test('throws API error when both API and page fallback yield nothing', async () => {
    const f = async (url) => {
      if (url.includes('googleapis.com')) {
        return { ok: false, json: async () => ({ error: { message: 'API key not valid' } }) };
      }
      return { ok: false, text: async () => '' };
    };
    await assert.rejects(() => resolveYouTubeInput('@nope', 'BAD', f), /API key not valid/);
  });
});

describe('parseChannelPage / decodeHtmlEntities', () => {
  test('extracts title, avatar and channel id', () => {
    const html = `<meta property="og:title" content="Tlet3">
<meta property="og:image" content="https://yt3.googleusercontent.com/t">
<link rel="canonical" href="https://www.youtube.com/channel/UCBpDY7mFEzLSvBj07_S8M9Q">`;
    const p = parseChannelPage(html, '@tlet3');
    assert.equal(p.username, 'Tlet3');
    assert.equal(p.avatar_url, 'https://yt3.googleusercontent.com/t');
    assert.equal(p.youtube_id, 'UCBpDY7mFEzLSvBj07_S8M9Q');
    assert.equal(p.source_url, '@tlet3');
  });

  test('channelId meta fallback and entity decoding', () => {
    const html = `<meta content="A &amp; B" property="og:title">
<meta itemprop="channelId" content="UCQ8mW2rOZY-Kqm_ZswCoVUg">`;
    const p = parseChannelPage(html, 'UCQ8mW2rOZY-Kqm_ZswCoVUg');
    assert.equal(p.username, 'A & B');
    assert.equal(p.youtube_id, 'UCQ8mW2rOZY-Kqm_ZswCoVUg');
  });

  test('returns null when page has no title (e.g. 404 page)', () => {
    assert.equal(parseChannelPage('<html><body>404</body></html>', '@nope'), null);
  });

  test('decodeHtmlEntities handles numeric and named entities', () => {
    assert.equal(decodeHtmlEntities('&#39;x&#x27; &amp; &quot;y&quot;'), "'x' & \"y\"");
  });

  test('cleanDisplayName strips leading @ handles', () => {
    assert.equal(cleanDisplayName('@Vorzna'), 'Vorzna');
    assert.equal(cleanDisplayName('  @00p13p  '), '00p13p');
    assert.equal(cleanDisplayName('Alice'), 'Alice');
  });
});

describe('innertube video comments fallback', () => {
  const watchHtml = `<html><head><script>
    var ytcfg = {"INNERTUBE_API_KEY":"TEST_KEY","INNERTUBE_CLIENT_VERSION":"2.0"};
    var ytInitialData = {"contents":[{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"COMMENTS_TOKEN"}}}}],"header":"x"};
  </script></head><body></body></html>`;

  test('resolveYouTubeInput(video) falls back to innertube when API key is invalid', async () => {
    const calls = [];
    const f = async (url, init) => {
      calls.push({ url, method: init?.method || 'GET' });
      if (url.includes('googleapis.com')) {
        return { ok: false, json: async () => ({ error: { message: 'API key not valid' } }) };
      }
      if (url.includes('/watch?v=')) {
        return {
          ok: true,
          text: async () => watchHtml,
        };
      }
      if (url.includes('/channel/UCX_vcXgRDQoRcDD0zPvqufw')) {
        return { ok: true, text: async () => '<meta property="og:title" content="Vorzna Display">' };
      }
      if (url.includes('/channel/UCg2SEIA4UYHxXNO3Thq41eg')) {
        return { ok: true, text: async () => '<meta property="og:title" content="00p13p Display">' };
      }
      if (url.includes('/youtubei/v1/next')) {
        return {
          ok: true,
          json: async () => ({
            frameworkUpdates: {
              entityBatchUpdate: {
                mutations: [
                  {
                    payload: {
                      commentEntityPayload: {
                        properties: { commentId: 'c1', content: { content: 'Hello <b>world</b> &amp; more' } },
                        author: {
                          displayName: '@Vorzna',
                          channelId: 'UCX_vcXgRDQoRcDD0zPvqufw',
                          avatarThumbnailUrl: 'https://yt3.ggpht.com/dUqw',
                        },
                      },
                    },
                  },
                  {
                    payload: {
                      commentEntityPayload: {
                        properties: { commentId: 'c2', content: { content: 'Second comment' } },
                        author: {
                          displayName: '@00p13p',
                          channelId: 'UCg2SEIA4UYHxXNO3Thq41eg',
                          avatarThumbnailUrl: 'https://yt3.ggpht.com/x',
                        },
                      },
                    },
                  },
                ],
              },
            },
          }),
        };
      }
      return { ok: false, text: async () => '' };
    };

    const players = await resolveYouTubeInput('https://www.youtube.com/watch?v=DpNuf9efJtw', 'BADKEY', f);
    assert.equal(players.length, 2);
    assert.equal(players[0].username, 'Vorzna Display');
    assert.equal(players[0].comment_text, 'Hello <b>world</b> &amp; more');
    assert.equal(players[0].message, 'Hello world & more');
    assert.equal(players[0].avatar_url, 'https://yt3.ggpht.com/dUqw');
    assert.equal(players[0].youtube_id, 'UCX_vcXgRDQoRcDD0zPvqufw');
    assert.equal(players[0].source_url, 'https://www.youtube.com/watch?v=DpNuf9efJtw');
    assert.equal(players[1].comment_text, 'Second comment');
    assert.equal(players[1].username, '00p13p Display');

    // API attempted, watch page fetched, then innertube next POST
    assert.ok(calls[0].url.includes('googleapis.com/youtube/v3/commentThreads'));
    assert.ok(calls[1].url.includes('youtube.com/watch?v=DpNuf9efJtw'));
    assert.ok(calls[2].url.includes('youtubei/v1/next'));
    assert.equal(calls[2].method, 'POST');
  });

  test('parseInnertubeComments extracts commenters and next token', () => {
    const payload = {
      frameworkUpdates: {
        entityBatchUpdate: {
          mutations: [
            {
              payload: {
                commentEntityPayload: {
                  properties: { commentId: 'c1', content: { content: 'Hi' } },
                  author: { displayName: 'Alice', channelId: 'UC1', avatarThumbnailUrl: 'https://yt3.ggpht.com/a' },
                },
              },
            },
            { payload: { otherThing: true } },
          ],
        },
      },
      contents: [
        { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'NEXT_TOKEN' } } } },
      ],
    };
    const { players, nextToken } = parseInnertubeComments(payload, 'https://youtu.be/x');
    assert.equal(players.length, 1);
    assert.equal(players[0].username, 'Alice');
    assert.equal(players[0].comment_text, 'Hi');
    assert.equal(players[0].source_url, 'https://youtu.be/x');
    assert.equal(nextToken, 'NEXT_TOKEN');
  });

  test('decodeContinuationToken decodes url-encoded base64 tokens', () => {
    const encoded = encodeURIComponent(Buffer.from('comments-section').toString('base64'));
    assert.equal(decodeContinuationToken(encoded), 'comments-section');
    assert.equal(decodeContinuationToken('%%%invalid'), '');
  });
});

describe('extractJsonObjectAfter', () => {
  test('extracts balanced JSON with braces inside strings', () => {
    const src = 'var ytInitialData = {"a":"}); not the end","b":{"c":[1,2]}}; var other = 1;';
    const json = extractJsonObjectAfter(src, 'ytInitialData');
    assert.deepEqual(JSON.parse(json), { a: '}); not the end', b: { c: [1, 2] } });
  });

  test('returns null when marker is missing', () => {
    assert.equal(extractJsonObjectAfter('<html></html>', 'ytInitialData'), null);
  });
});
