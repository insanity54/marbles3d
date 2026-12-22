import { test, describe } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  buildPlayersQuery,
  parseLines,
  parseSseChunk,
  dedupePlayers,
  mergePlayerEvent,
  describePlayerEvent,
  handlesText,
  avatarSrc,
  escapeHtml,
} from '../public/players.js';

describe('buildPlayersQuery', () => {
  test('produces repeated urls= params, URL-encoded', () => {
    const q = buildPlayersQuery(['@AverageMann', '@00p13p', 'https://youtu.be/abc']);
    assert.equal(q, 'urls=%40AverageMann&urls=%4000p13p&urls=https%3A%2F%2Fyoutu.be%2Fabc');
  });

  test('empty list yields empty string', () => {
    assert.equal(buildPlayersQuery([]), '');
  });
});

describe('parseLines', () => {
  test('splits, trims and drops blank lines', () => {
    assert.deepEqual(parseLines('@a\n\n  @b  \n@c\n'), ['@a', '@b', '@c']);
  });
});

describe('dedupePlayers', () => {
  test('dedupes by youtube_id first, then username', () => {
    const out = dedupePlayers([
      { username: 'Alice', youtube_id: 'UC1' },
      { username: 'Alice duplicate', youtube_id: 'UC1' },
      { username: 'Bob' },
      { username: 'Bob' },
    ]);
    assert.equal(out.length, 2);
    assert.equal(out[0].username, 'Alice');
    assert.equal(out[1].username, 'Bob');
  });

  test('keeps distinct comments by the same author (flattened list)', () => {
    const out = dedupePlayers([
      { username: '@00p13p', youtube_id: 'UC2', comment_text: 'first comment' },
      { username: '@00p13p', youtube_id: 'UC2', comment_text: 'second comment' },
      { username: '@00p13p', youtube_id: 'UC2', comment_text: 'first comment' },
      { username: '@Vorzna', youtube_id: 'UC1', comment_text: '' },
    ]);
    assert.equal(out.length, 3);
    assert.deepEqual(out.map(p => p.comment_text), ['first comment', 'second comment', '']);
  });
});

describe('mergePlayerEvent', () => {
  test('uses cumulative players payload from server', () => {
    const prev = [{ username: 'Alice', youtube_id: 'UC1' }];
    const payload = { players: [{ username: 'Alice', youtube_id: 'UC1' }, { username: 'Bob', youtube_id: 'UC2' }] };
    const merged = mergePlayerEvent(prev, payload);
    assert.equal(merged.length, 2);
  });

  test('falls back to merging found[] when players omitted', () => {
    const prev = [{ username: 'Alice', youtube_id: 'UC1' }];
    const payload = { found: [{ username: 'Bob', youtube_id: 'UC2' }, { username: 'Alice', youtube_id: 'UC1' }] };
    const merged = mergePlayerEvent(prev, payload);
    assert.equal(merged.length, 2);
  });
});

describe('describePlayerEvent', () => {
  test('reports progress and found count', () => {
    const s = describePlayerEvent({ index: 2, total: 4, url: '@00p13p', found: [{}, {}] });
    assert.equal(s, '2/4 @00p13p -- 2 player(s) found');
  });

  test('reports API error', () => {
    const s = describePlayerEvent({ index: 1, total: 4, url: '@AverageMann', error: 'API key not valid' });
    assert.equal(s, '1/4 @AverageMann -- error: API key not valid');
  });
});

describe('parseSseChunk', () => {
  test('parses multiple SSE events and preserves trailing partial block', () => {
    const raw =
      'event: player\ndata: {"url":"@a","players":[],"found":[]}\n\n' +
      'event: done\ndata: {"players":[]}\n\n' +
      'event: player\ndata: {"url":"@b"';
    const { events, rest } = parseSseChunk(raw);
    assert.equal(events.length, 2);
    assert.equal(events[0].event, 'player');
    assert.equal(events[0].data.url, '@a');
    assert.equal(events[1].event, 'done');
    assert.equal(rest, 'event: player\ndata: {"url":"@b"');
  });
});

describe('handlesText', () => {
  test('prefixes usernames with @ and joins with spaces', () => {
    assert.equal(
      handlesText([{ username: 'Alice' }, { username: '@Bob' }, { username: '' }]),
      '@Alice @Bob'
    );
  });
});

describe('avatarSrc / escapeHtml', () => {
  test('routes external URLs through /api/avatar proxy', () => {
    assert.equal(avatarSrc('https://yt3.googleusercontent.com/a'), '/api/avatar?url=' + encodeURIComponent('https://yt3.googleusercontent.com/a'));
    assert.equal(avatarSrc(''), '');
  });

  test('escapes HTML special characters', () => {
    assert.equal(escapeHtml('<script>"x" & \'y\'</script>'), '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;');
  });
});
