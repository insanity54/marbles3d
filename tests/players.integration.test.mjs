import { test, describe } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  parseSseChunk,
  parseLines,
  buildPlayersQuery,
  mergePlayerEvent,
  describePlayerEvent,
} from '../public/players.js';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function readSseUntilDone(url, { timeoutMs = 15000, maxEvents = 100 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(url, { signal: controller.signal });
    assert.equal(res.status, 200, 'SSE endpoint should return 200');
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.equal(res.headers.get('cache-control'), 'no-cache');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (events.length < maxEvents) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseChunk(buffer);
      buffer = parsed.rest;
      for (const ev of parsed.events) {
        events.push(ev);
        if (ev.event === 'done') {
          await reader.cancel().catch(() => {});
          return events;
        }
      }
    }
    return events;
  } finally {
    clearTimeout(timer);
  }
}

describe('/players page integration', () => {
  test('GET /players serves the page with expected controls and loads /players.js', async () => {
    const res = await fetch(`${BASE_URL}/players`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('<title>Players'), 'title present');
    assert.ok(html.includes('id="fetchPlayers"'), 'fetch button present');
    assert.ok(html.includes('id="fetchSpinner"'), 'spinner present');
    assert.ok(html.includes('id="fetchStatus"'), 'status element present');
    assert.ok(html.includes('id="urlStatus"'), 'per-url status element present');
    assert.ok(html.includes('id="playerUrls"'), 'textarea present');
    assert.ok(html.includes('src="/players.js"'), 'loads /players.js');
  });

  test('GET /players.js serves the client module', async () => {
    const res = await fetch(`${BASE_URL}/players.js`);
    assert.equal(res.status, 200);
    const js = await res.text();
    assert.ok(js.includes('buildPlayersQuery'));
    assert.ok(js.includes("addEventListener('player'"));
    assert.ok(js.includes("addEventListener('done'"));
  });

  test('GET /api/players (SSE) streams player events then done', async () => {
    const url = `${BASE_URL}/api/players?urls=${encodeURIComponent('@AverageMann')}&urls=${encodeURIComponent('@00p13p')}`;
    const events = await readSseUntilDone(url);
    const players = events.filter(e => e.event === 'player');
    const done = events.find(e => e.event === 'done');
    assert.equal(players.length, 2, 'one player event per URL');
    assert.ok(done, 'done event received');
    assert.ok(Array.isArray(done.data.players));

    for (const [i, ev] of players.entries()) {
      assert.equal(ev.data.index, i + 1);
      assert.equal(ev.data.total, 2);
      assert.ok(ev.data.url);
      assert.ok(Array.isArray(ev.data.players));
      assert.ok(Array.isArray(ev.data.found));
      assert.ok('error' in ev.data);
    }
  });

  test('SSE accepts mixed input formats (handle, channel URL, channel id, video URL)', async () => {
    const inputs = [
      '@AverageMann',
      'https://www.youtube.com/channel/UCQ8mW2rOZY-Kqm_ZswCoVUg',
      'UCQ8mW2rOZY-Kqm_ZswCoVUg',
      'https://youtu.be/dQw4w9WgXcQ',
    ];
    const qs = inputs.map(u => `urls=${encodeURIComponent(u)}`).join('&');
    const events = await readSseUntilDone(`${BASE_URL}/api/players?${qs}`);
    const players = events.filter(e => e.event === 'player');
    const done = events.find(e => e.event === 'done');
    assert.equal(players.length, 4);
    assert.deepEqual(players.map(p => p.data.url), inputs);
    assert.ok(done);
  });

  test('POST /api/players returns JSON players array', async () => {
    const res = await fetch(`${BASE_URL}/api/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: ['@AverageMann', 'UCQ8mW2rOZY-Kqm_ZswCoVUg'] }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.players));
  });

  test('GET /api/players with no urls returns just done event', async () => {
    const events = await readSseUntilDone(`${BASE_URL}/api/players`);
    assert.equal(events.length, 1);
    assert.equal(events[0].event, 'done');
    assert.deepEqual(events[0].data.players, []);
  });

  test('fetches the four handles entered on /players as a player data list, error free', async () => {
    const input = [
      '@AverageMann',
      '@00p13p',
      '@Vorzna',
      '@tlet3',
    ];
    const urls = parseLines(input.join('\n'));
    assert.equal(urls.length, 4);

    const events = await readSseUntilDone(`${BASE_URL}/api/players?${buildPlayersQuery(urls)}`);
    const playerEvents = events.filter(e => e.event === 'player');
    const done = events.find(e => e.event === 'done');
    assert.equal(playerEvents.length, 4, 'one player event per handle');
    assert.ok(done, 'done event present');

    // Mirror the page's client-side handling and verify every event is error free.
    let players = [];
    for (const [i, ev] of playerEvents.entries()) {
      const d = ev.data;
      assert.equal(d.url, urls[i]);
      assert.equal(d.error, null, `no error for ${urls[i]}`);
      assert.ok(Array.isArray(d.found), 'found array');
      assert.equal(d.found.length, 1, `one player for ${urls[i]}`);
      const player = d.found[0];
      assert.ok(player.username, 'player has username');
      assert.ok(player.avatar_url && /^https:\/\//.test(player.avatar_url), 'player has avatar_url');
      assert.ok(player.youtube_id && /^UC[A-Za-z0-9_-]{22}$/.test(player.youtube_id), 'player has channel youtube_id');
      assert.equal(player.source_url, urls[i]);
      const status = describePlayerEvent(d);
      assert.ok(status.includes('1 player(s) found'), `status ok: ${status}`);
      players = mergePlayerEvent(players, d);
    }

    assert.equal(players.length, 4, 'final list has 4 unique players');
    assert.equal(done.data.players.length, 4, 'done payload has 4 players');
    const names = players.map(p => p.username).sort();
    assert.deepEqual(names, ['Average Man', 'ChamleySteve', 'Tlet3', 'Vorzna']);
    const ids = new Set(players.map(p => p.youtube_id));
    assert.equal(ids.size, 4, 'unique channel ids');

    // Avatars served through the server-side proxy
    const avatarRes = await fetch(`${BASE_URL}/api/avatar?url=${encodeURIComponent(players[0].avatar_url)}`);
    assert.equal(avatarRes.status, 200);
    assert.ok((avatarRes.headers.get('content-type') || '').startsWith('image/'));
  });

  test('fetches a YouTube video URL as player data with name, profile image and comment text, error free', async () => {
    const input = 'https://www.youtube.com/watch?v=DpNuf9efJtw';
    const events = await readSseUntilDone(`${BASE_URL}/api/players?urls=${encodeURIComponent(input)}`);
    const playerEvents = events.filter(e => e.event === 'player');
    const done = events.find(e => e.event === 'done');
    assert.equal(playerEvents.length, 1);
    assert.ok(done);

    const d = playerEvents[0].data;
    assert.equal(d.url, input);
    assert.equal(d.error, null, 'video lookup is error free');
    assert.ok(Array.isArray(d.found));
    assert.ok(d.found.length >= 4, `expected at least 4 comments, got ${d.found.length}`);

    for (const p of d.found) {
      assert.ok(p.username, 'commenter name present');
      assert.ok(!p.username.startsWith('@'), `commenter should use display name, got ${p.username}`);
      assert.ok(p.avatar_url && /^https:\/\//.test(p.avatar_url), 'commenter profile image present');
      assert.ok(p.comment_text && p.comment_text.trim().length > 0, 'comment text present');
      assert.equal(p.source_url, input);
    }
    const texts = d.found.map(p => p.comment_text);
    assert.ok(texts.includes('You gotta be kidding me'));
    assert.ok(texts.includes('wombo combo'));
    assert.ok(d.found.some(p => p.username === 'Vorzna'));

    // Final done payload carries the player data list (each comment preserved)
    assert.equal(done.data.players.length, d.found.length);
    for (const p of done.data.players) {
      assert.ok(p.username);
      assert.ok(p.avatar_url);
      assert.ok(p.comment_text);
    }
  });

  test('flattens combined user URLs and video URLs into one player data array, error free', async () => {
    const inputs = [
      '@AverageMann',
      'https://www.youtube.com/watch?v=DpNuf9efJtw',
      '@Vorzna',
    ];
    const events = await readSseUntilDone(`${BASE_URL}/api/players?${buildPlayersQuery(inputs)}`);
    const playerEvents = events.filter(e => e.event === 'player');
    const done = events.find(e => e.event === 'done');
    assert.equal(playerEvents.length, 3);
    assert.ok(done);

    let flattened = [];
    for (const ev of playerEvents) {
      assert.equal(ev.data.error, null, `no error for ${ev.data.url}`);
      assert.ok(Array.isArray(ev.data.found));
      flattened = flattened.concat(ev.data.found);
    }

    // 1 handle + 4 comments + 1 handle = 6 entries, flattened in order
    assert.equal(flattened.length, 6, `flattened length ${flattened.length}`);

    // User URL entries: name + profile image, comment text absent/empty
    const channelEntries = flattened.filter(p => p.source_url !== 'https://www.youtube.com/watch?v=DpNuf9efJtw');
    assert.equal(channelEntries.length, 2);
    for (const p of channelEntries) {
      assert.ok(p.username);
      assert.ok(p.avatar_url && /^https:\/\//.test(p.avatar_url));
      assert.equal(p.comment_text || '', '');
    }
    assert.deepEqual(channelEntries.map(p => p.username), ['Average Man', 'Vorzna']);

    // Video entries: name + profile image + comment text
    const commentEntries = flattened.filter(p => p.source_url === 'https://www.youtube.com/watch?v=DpNuf9efJtw');
    assert.equal(commentEntries.length, 4);
    for (const p of commentEntries) {
      assert.ok(p.username);
      assert.ok(p.avatar_url && /^https:\/\//.test(p.avatar_url));
      assert.ok(p.comment_text && p.comment_text.trim().length > 0);
    }

    // The done payload equals the flattened list (same length, no data loss)
    assert.equal(done.data.players.length, flattened.length);
  });
});
