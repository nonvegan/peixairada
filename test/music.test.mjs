// Music on the board (2026-12-06): the setup's `music` (cleanSetup), and end to end against a fake Spotify — the sign-in
// by PKCE on a listener of its own, the refresh token kept 0600 in the state folder and never in the setup file, what
// plays read and its `music` event, the remote, the cover through the server; refused things said by why: a sign-in
// that is no one's, one you said no to, Premium, no device, Spotify's 429, a refresh token let go. A chat asking you does
// what Settings › Music says — nothing, reduce to its percent, pause and play again or not —, and its undoing leaves
// alone what you changed meanwhile; a muted chat does nothing, nor does music switched off. The sign-in's listener is on
// the port the app is registered with, said, its state said (the callback server's mark), and a port taken is a 409
// that says so. Switched off, nothing is asked of Spotify, a sign-in and a command are refused, and the setup keeps
// the source, the app and the sign-in for when it is on again.
// YouTube Music (that night), against a fake session bus (scripts/fakes/fakebusctl.mjs): which player is it, what it
// plays, its commands, what it cannot do said and refused, its cover from a file under the temp folder and from nowhere
// else, a question on it; and the Mac app's tab, through a stream that says it is the app's.
// The board
// as the speaker (the SDK version): the frame's page and script on that listener, framed by the board alone, under a
// policy of its own; its token to the frame alone (its origin, same-origin, the secret); a sign-in without the player's
// scope asked again; the board's page may frame that origin and no other.
import './env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { defaultFixture } from '../scripts/fixture.mjs';
import { fakeBus } from '../scripts/fakes/fakebusctl.mjs';
import { startFakeSpotify } from '../scripts/fakes/fakespotify.mjs';

const { cleanSetup } = await import('../server.mjs');
const { noPlayerWords, playerRank } = await import('../server/youtube.mjs');
const { deviceOf, trackOf } = await import('../server/music.mjs');
const ID = '0123456789abcdef0123456789abcdef';

test('cleanSetup: a source built, a client ID of 32 hex digits or none yet; null is none', () => {
  assert.deepEqual(cleanSetup({ music: { source: 'spotify', clientId: ` ${ID} ` } }, true).setup.music, {
    source: 'spotify',
    clientId: ID,
  });

  assert.deepEqual(cleanSetup({ music: { source: 'spotify' } }, true).setup.music, { source: 'spotify' });
  assert.equal(cleanSetup({ music: null }, true).setup.music, null);

  assert.deepEqual(cleanSetup({ music: { source: 'spotify', onAsk: 'lower' } }, true).setup.music, {
    source: 'spotify',
    onAsk: 'lower',
  });

  assert.deepEqual(
    cleanSetup({ music: { source: 'spotify', onAsk: 'keep', lowerTo: 33, resume: true } }, true).setup.music,
    { source: 'spotify' },
    'do nothing, 33 % and playing again are the defaults, not written',
  );

  assert.deepEqual(
    cleanSetup({ music: { source: 'spotify', onAsk: 'lower', lowerTo: 120 } }, true).setup.music,
    { source: 'spotify', onAsk: 'lower', lowerTo: 95 },
    'the percent clamped, 5 to 95',
  );

  assert.deepEqual(cleanSetup({ music: { source: 'spotify', lowerTo: 2.4 } }, true).setup.music, {
    source: 'spotify',
    lowerTo: 5,
  });

  assert.deepEqual(cleanSetup({ music: { source: 'spotify', onAsk: 'pause', resume: false } }, true).setup.music, {
    source: 'spotify',
    onAsk: 'pause',
    resume: false,
  });

  // the morning's four, as a file on disk may still hold them: read as today's three
  assert.deepEqual(cleanSetup({ music: { source: 'spotify', onAsk: 'resume' } }).setup.music, {
    source: 'spotify',
    onAsk: 'pause',
  });

  assert.deepEqual(cleanSetup({ music: { source: 'spotify', onAsk: 'stay' } }).setup.music, {
    source: 'spotify',
    onAsk: 'pause',
    resume: false,
  });

  assert.deepEqual(
    cleanSetup({ music: { source: 'spotify', clientId: ID, onAsk: 'shout' } }).setup.music,
    { source: 'spotify', clientId: ID },
    'a file: an unknown one is do nothing, the rest kept',
  );

  assert.match(cleanSetup({ music: { source: 'spotify', onAsk: 'shout' } }, true).error, /not what a question does/);
  assert.match(cleanSetup({ music: { source: 'spotify', lowerTo: 'half' } }, true).error, /not a percent/);

  // the switch: off kept with what is set up, or alone with no source; a source still wanted when on
  assert.deepEqual(cleanSetup({ music: { source: 'spotify', clientId: ID, off: true } }, true).setup.music, {
    source: 'spotify',
    clientId: ID,
    off: true,
  });

  assert.deepEqual(cleanSetup({ music: { off: true } }, true).setup.music, { off: true });
  assert.deepEqual(cleanSetup({ music: { source: 'spotify', off: false } }, true).setup.music, { source: 'spotify' });
  // YouTube Music needs nothing else; Spotify's app is kept beside it, for going back
  assert.deepEqual(cleanSetup({ music: { source: 'youtube' } }, true).setup.music, { source: 'youtube' });

  assert.deepEqual(cleanSetup({ music: { source: 'youtube', clientId: ID, onAsk: 'pause' } }, true).setup.music, {
    source: 'youtube',
    clientId: ID,
    onAsk: 'pause',
  });

  assert.match(cleanSetup({ music: {} }, true).error, /not a source/);
  assert.match(cleanSetup({ music: { source: 'winamp' } }, true).error, /not a source — spotify/);
  assert.match(cleanSetup({ music: { source: 'spotify', clientId: 'abc' } }, true).error, /not a Spotify client ID/);
  assert.equal(cleanSetup({ music: 'spotify' }).setup.music, undefined, 'not strict: a bad one is dropped, not kept');
});

test("Spotify's answer is shaped before the page draws it (2026-12-06): texts strings and cut, numbers whole", () => {
  const odd = {
    id: { $: 1 },
    uri: 'spotify:track:x',
    name: 'A'.repeat(1000),
    duration_ms: '1" onfocus="alert(1)',
    artists: [{ name: '<b>One</b>' }, { name: 7 }, null],
    album: { name: ['x'], images: [{ url: 'https://i.example/a.jpg', width: 300 }, { url: 5, width: 640 }, null] },
  };

  const track = trackOf(odd);

  assert.equal(track.id, 'x', 'an id not a string: the one in its uri');
  assert.equal(track.title.length, 300);
  assert.equal(track.durationMs, 0, 'a duration no number: none');
  assert.equal(track.artist, '<b>One</b>', 'text left as text: the page escapes it');
  assert.equal(track.album, '');
  assert.equal(track.artUrl, 'https://i.example/a.jpg', 'a cover whose url is no string is none');
  assert.equal(trackOf({ ...odd, duration_ms: 1e12 }).durationMs, 24 * 3600_000, 'clamped to a day');
  assert.equal(trackOf({ ...odd, duration_ms: 201_000.4 }).durationMs, 201_000);
  assert.equal(trackOf({ ...odd, album: { images: 'nope' } }).artUrl, null);

  for (const bare of [
    { uri: { toString: 1 }, name: { toString: 1 } },
    { artists: 'x', album: { images: [{}] } },
  ]) {
    assert.deepEqual([trackOf(bare).title, trackOf(bare).artist, trackOf(bare).artUrl], ['', '', null], 'of no shape');
  }

  const device = deviceOf({ id: 12, name: { toString: 1 }, type: 'Computer', volume_percent: '50%' });

  assert.deepEqual(
    [device.id, device.name, device.kind, device.volume],
    [null, '', 'Computer', 0],
    'a device likewise; a volume no number is 0',
  );

  assert.equal(deviceOf({ id: 'a', volume_percent: null }).volume, null, 'no volume said stays none');
  assert.equal(deviceOf({ id: 'a', volume_percent: 140 }).volume, 100);
});

/** The board's event stream: each `music` event's data, in order. */
async function musicEvents(srv, app = false) {
  const response = await fetch(`${srv.url}events?key=${srv.key}${app ? '&app=1' : ''}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const seen = { all: [], told: [], snapshot: null, close: () => reader.cancel().catch(() => {}) };
  let text = '';

  (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true, value: undefined }));

      if (done) return;
      text += decoder.decode(value, { stream: true });
      let end;

      while ((end = text.indexOf('\n\n')) >= 0) {
        const block = text.slice(0, end);

        text = text.slice(end + 2);
        const event = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];

        if (event === 'music') seen.all.push(JSON.parse(data));
        if (event === 'music-do') seen.told.push(JSON.parse(data)); // what the app's page passes on to its tab
        if (event === 'snapshot') seen.snapshot = JSON.parse(data).music;
      }
    }
  })();

  return seen;
}

/** Spotify's page as a browser would go through it: the authorize address, its redirect to the board's listener. */
async function signIn(srv) {
  const login = await srv.post('api/music/login', {});

  assert.equal(login.status, 200, JSON.stringify(login.body));
  const page = await fetch(login.body.url, { redirect: 'manual' });

  assert.equal(page.status, 302);
  const landing = await fetch(page.headers.get('location'));

  return { url: login.body.url, back: page.headers.get('location'), landing, words: await landing.text() };
}

const start = (spotify, env = {}, more = {}) =>
  startTestServer({
    env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '250', ...env },
    ...more,
  });

const putMusic = (srv, music) =>
  srv.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music }),
  });

test(
  'end to end: signed in by PKCE, what plays read and said, the remote, the cover',
  { timeout: 60_000 },
  async () => {
    const spotify = await startFakeSpotify();
    const srv = await start(spotify);

    try {
      assert.deepEqual(
        (await srv.api('api/music')).body,
        { source: null, state: 'off', redirect: null, listener: 'off' },
        'no source: off (a test server listens on any port, so no redirect to name)',
      );

      const put = await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ music: { source: 'spotify' } }),
      });

      assert.equal(put.status, 200);
      assert.equal((await srv.api('api/music')).body.needs, 'clientId');
      assert.equal((await srv.post('api/music/login', {})).status, 409, 'no client ID: no sign-in');

      await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
      });

      const before = (await srv.api('api/music')).body;

      assert.equal(before.state, 'signin');
      assert.equal(before.needs, 'signin');
      const events = await musicEvents(srv);

      await waitFor(() => events.snapshot, { what: 'the snapshot' });
      assert.equal(events.snapshot.state, 'signin', 'the snapshot carries music');

      // a landing that is no sign-in the board began is refused, and changes nothing
      const login = await srv.post('api/music/login', {});
      const redirect = new URL(login.body.url).searchParams.get('redirect_uri');

      assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+\/callback$/, 'a loopback IP literal, never localhost');
      assert.notEqual(new URL(redirect).port, String(srv.port), "a listener of its own, not the board's port");
      const forged = await fetch(`${redirect}?code=x&state=forged`);

      assert.equal(forged.status, 400);
      assert.doesNotMatch(await forged.text(), /forged/, 'nothing of the request said back');

      const signed = await signIn(srv);

      assert.equal(signed.landing.status, 200);
      assert.match(signed.words, /Signed in to Spotify/);
      assert.equal(new URL(signed.url).searchParams.get('code_challenge_method'), 'S256');

      assert.equal(
        (await fetch(signed.back).catch(() => null))?.status ?? 'closed',
        'closed',
        'the listener is gone after',
      );

      const playing = await waitFor(
        async () => {
          const now = (await srv.api('api/music')).body;

          return now.state === 'playing' && now;
        },
        { what: 'what plays' },
      );

      assert.equal(playing.track.title, 'Low Tide');
      assert.equal(playing.track.artist, 'The Anchovies');
      assert.equal(playing.track.art, true);
      assert.equal(playing.device.here, true, "this computer's app, by its name");
      assert.equal(playing.needs, null);
      assert.doesNotMatch(JSON.stringify(playing), /image\/|127\.0\.0\.1/, "the cover's address stays the server's");
      await waitFor(() => events.all.some(event => event.state === 'playing'), { what: 'a music event' });

      // the token: in the state folder, this user's alone, for this app — never in the setup file
      const kept = join(srv.dir, 'spotify-token');

      assert.equal(statSync(kept).mode & 0o777, 0o600);
      assert.equal(JSON.parse(readFileSync(kept, 'utf8')).clientId, spotify.clientId);
      assert.doesNotMatch(readFileSync(join(srv.dir, 'config.json'), 'utf8'), new RegExp(spotify.refreshes[0]));

      // the remote
      assert.equal((await srv.post('api/music', { do: 'pause' })).body.state, 'paused', 'said at once');
      assert.equal(spotify.player.is_playing, false);
      assert.equal((await srv.post('api/music', { do: 'toggle' })).body.state, 'playing');
      await srv.post('api/music', { do: 'next' });
      await waitFor(async () => (await srv.api('api/music')).body.track?.title === 'Sardine Season', { what: 'next' });
      await srv.post('api/music', { do: 'seek', ms: 90_000 });
      assert.equal(spotify.player.progress_ms, 90_000);
      await srv.post('api/music', { do: 'volume', pct: 25 });
      assert.equal(spotify.devices[0].volume_percent, 25);
      assert.equal((await srv.post('api/music', { do: 'volume', pct: 250 })).status, 400);
      assert.equal((await srv.post('api/music', { do: 'eject' })).status, 400);
      await srv.post('api/music', { do: 'device', id: 'dev-kitchen' });
      assert.deepEqual(spotify.bodies['PUT /v1/me/player'], { device_ids: ['dev-kitchen'], play: true });

      assert.deepEqual(
        (await srv.api('api/music/devices')).body.devices.map(device => device.name),
        [spotify.devices[0].name, 'Kitchen speaker'],
      );

      // the cover, its bytes through the server — of the track the page shows, none of another's
      const shown = (await srv.api('api/music')).body.track.id;
      const art = await fetch(new URL(`api/music/art?id=${shown}`, srv.url), { headers: { 'x-peix-key': srv.key } });

      assert.equal(art.status, 200);
      assert.equal(art.headers.get('content-type'), 'image/png');

      const stale = await fetch(new URL('api/music/art?id=track9', srv.url), { headers: { 'x-peix-key': srv.key } });

      assert.equal(stale.status, 404);

      // what plays next: the first few of Spotify's queue, no cover's address
      const { queue } = (await srv.api('api/music/queue')).body;

      assert.equal(queue.length, 12);
      assert.equal(queue[0].title, spotify.tracks[spotify.index + 1].name);
      assert.equal('artUrl' in queue[0], false);

      // signed out: the token goes
      assert.equal((await srv.post('api/music/logout', {})).body.state, 'signin');
      assert.equal(existsSync(kept), false);
      events.close();
    } finally {
      await srv.stop();
      await spotify.close();
    }
  },
);

test(
  'refused, each said by why: refresh, Premium, no device, a 429, a sign-in let go',
  { timeout: 60_000 },
  async () => {
    const spotify = await startFakeSpotify({ premium: false });
    const srv = await start(spotify);

    try {
      await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
      });

      // you said no on Spotify's page
      spotify.deny = true;
      const denied = await signIn(srv);

      assert.match(denied.words, /Not signed in/);
      assert.equal((await srv.api('api/music')).body.error.why, 'signin');
      spotify.deny = false;
      await signIn(srv);
      await waitFor(async () => (await srv.api('api/music')).body.state === 'playing', { what: 'signed in' });

      // an access token refused before its time: refreshed, once, and the turned refresh token kept
      const first = spotify.refreshes[0];

      spotify.expire();
      assert.equal((await srv.api('api/music/devices')).status, 200);
      assert.notEqual(spotify.refreshes[0], first);
      assert.equal(JSON.parse(readFileSync(join(srv.dir, 'spotify-token'), 'utf8')).refresh, spotify.refreshes[0]);

      // Premium
      const free = await srv.post('api/music', { do: 'pause' });

      assert.equal(free.status, 403);
      assert.equal(free.body.why, 'premium');

      // nothing active anywhere: a play wakes this computer's app
      spotify.premium = true;
      for (const device of spotify.devices) device.is_active = false;
      const woke = await srv.post('api/music', { do: 'play' });

      assert.equal(woke.status, 200, JSON.stringify(woke.body));
      assert.deepEqual(spotify.bodies['PUT /v1/me/player'], { device_ids: ['dev-here'], play: true });

      // a 429: said, and no call before its wait
      spotify.limit(30);
      const limited = await srv.post('api/music', { do: 'next' });

      assert.equal(limited.body.why, 'rate');
      const asked = spotify.calls['GET /v1/me/player'] || 0;
      const events = await musicEvents(srv);

      await new Promise(resolve => setTimeout(resolve, 1200));
      assert.equal(spotify.calls['GET /v1/me/player'] || 0, asked, 'no look while Spotify asks to wait');
      events.close();

      // the refresh token let go on Spotify's side: forgotten, a sign-in asked for
      spotify.revoke();
      spotify.expire();
      const gone = await srv.api('api/music/devices');

      assert.equal(gone.body.why, 'signin');
      assert.equal(existsSync(join(srv.dir, 'spotify-token')), false);
      assert.equal((await srv.api('api/music')).body.state, 'signin');
    } finally {
      await srv.stop();
      await spotify.close();
    }
  },
);

test(
  'a chat asking you: paused and played again, reduced to its percent and back, paused for good, nothing; a muted chat and music off do nothing',
  { timeout: 90_000 },
  async () => {
    const spotify = await startFakeSpotify();
    const fx = defaultFixture(tmpDir('peix-fx-'));
    const chat = fx.chats[1];

    const entry = {
      pid: process.pid,
      sessionId: chat.id,
      cwd: chat.cwd,
      startedAt: Date.now(),
      version: 'fixture',
      kind: 'interactive',
      entrypoint: 'cli',
      status: 'idle',
    };

    const reg = join(fx.dir, 'sessions', `${process.pid}.json`);

    const ask = on =>
      writeFileSync(
        reg,
        JSON.stringify({
          ...entry,
          status: on ? 'waiting' : 'idle',
          ...(on && { waitingFor: 'input needed' }),
          statusUpdatedAt: Date.now(),
        }),
      );

    writeFileSync(reg, JSON.stringify(entry));
    const srv = await start(spotify, {}, { claudeDir: fx.dir });
    const playing = () => spotify.player.is_playing;
    const still = () => new Promise(resolve => setTimeout(resolve, 1500));

    const app = { source: 'spotify', clientId: spotify.clientId };

    try {
      await putMusic(srv, { ...app, onAsk: 'pause' });
      await signIn(srv);
      await waitFor(async () => (await srv.api('api/music')).body.state === 'playing', { what: 'signed in' });

      // full pause, and play again once answered (its default)
      ask(true);
      await waitFor(() => !playing(), { what: 'paused for the question' });
      assert.equal((await srv.api('api/music')).body.ducked, 'pause');
      ask(false);
      await waitFor(playing, { what: 'playing again once answered' });

      // reduced to 50 % of what it was, and back
      await putMusic(srv, { ...app, onAsk: 'lower', lowerTo: 50 });
      assert.equal(spotify.devices[0].volume_percent, 60);
      ask(true);
      await waitFor(() => spotify.devices[0].volume_percent === 30, { what: 'reduced to half' });
      assert.equal(playing(), true, 'still playing');
      ask(false);
      await waitFor(() => spotify.devices[0].volume_percent === 60, { what: 'back up' });

      // …but a volume you moved meanwhile is yours
      ask(true);
      await waitFor(() => spotify.devices[0].volume_percent === 30, { what: 'reduced again' });
      await srv.post('api/music', { do: 'volume', pct: 45 });
      ask(false);
      await waitFor(async () => (await srv.api('api/music')).body.ducked === null, { what: 'undone' });
      await still();
      assert.equal(spotify.devices[0].volume_percent, 45);

      // full pause, not to play again
      await putMusic(srv, { ...app, onAsk: 'pause', resume: false });
      ask(true);
      await waitFor(() => !playing(), { what: 'paused for good' });
      ask(false);
      await still();
      assert.equal(playing(), false, 'still paused once answered');

      // do nothing, the default
      await srv.post('api/music', { do: 'play' });
      await putMusic(srv, app);
      ask(true);
      await still();
      assert.equal(playing(), true, 'kept playing');
      ask(false);

      // music switched off: a question does nothing, and nothing is asked of Spotify
      await putMusic(srv, { ...app, onAsk: 'pause', off: true });
      const before = JSON.stringify(spotify.calls);

      ask(true);
      await still();
      assert.equal(playing(), true, 'off: the music left be');
      assert.equal(JSON.stringify(spotify.calls), before, 'off: no call to Spotify');
      ask(false);
      await still();

      // a muted chat calls you on nothing
      await putMusic(srv, { ...app, onAsk: 'pause' });
      await srv.post(`api/sessions/${chat.id}/mute`, { on: true });
      ask(true);
      await still();
      assert.equal(playing(), true, 'a muted chat asking leaves the music be');
    } finally {
      await srv.stop();
      await spotify.close();
    }
  },
);

/** A port nothing listens on just now. */
const freePort = () =>
  new Promise(resolve => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (probe.address());

      probe.close(() => resolve(port));
    });
  });

test("the sign-in's port: the one the app is registered with, said; taken, a 409 that says so", async () => {
  const spotify = await startFakeSpotify();
  const port = await freePort();
  const srv = await start(spotify, { SPOTIFY_REDIRECT_PORT: String(port) });
  const redirect = `http://127.0.0.1:${port}/callback`;
  let blocker = null;

  try {
    assert.equal((await srv.api('api/music')).body.redirect, redirect, 'said before a source is picked');
    await putMusic(srv, { source: 'spotify', clientId: spotify.clientId });
    assert.equal((await srv.api('api/music')).body.redirect, redirect);
    assert.equal((await srv.api('api/music')).body.listener, 'off', 'the callback server: off till a sign-in');

    // begun twice in a row (Sign in again…): the first listener let go, the port free for the second at once
    for (const time of ['first', 'again']) {
      const login = await srv.post('api/music/login', {});

      assert.equal(login.status, 200, `${time}: ${JSON.stringify(login.body)}`);
      assert.equal(new URL(login.body.url).searchParams.get('redirect_uri'), redirect, `${time}: as registered`);
    }

    assert.equal((await srv.api('api/music')).body.listener, 'on', 'on while a sign-in waits');
    const signed = await signIn(srv);

    assert.equal(new URL(signed.back).port, String(port));
    assert.match(signed.words, /Signed in to Spotify/);
    assert.equal((await srv.api('api/music')).body.listener, 'off', 'off once Spotify sent you back');

    // something else on the port: no sign-in, and why
    blocker = createServer();
    await new Promise(resolve => blocker.listen(port, '127.0.0.1', resolve));
    const taken = await srv.post('api/music/login', {});

    assert.equal(taken.status, 409);
    assert.equal(taken.body.why, 'port');
    assert.match(taken.body.error, new RegExp(`port ${port} is taken`));
    assert.equal((await srv.api('api/music')).body.listener, 'taken', 'said taken, till a sign-in starts there');

    // the port free again: a sign-in starts, and the mark is on
    await new Promise(resolve => blocker.close(resolve));
    blocker = null;
    assert.equal((await srv.post('api/music/login', {})).status, 200);
    assert.equal((await srv.api('api/music')).body.listener, 'on');
  } finally {
    blocker?.close();
    await srv.stop();
    await spotify.close();
  }
});

test('music switched off: nothing asked of Spotify, a sign-in and a command refused, the setup kept for on again', async () => {
  const spotify = await startFakeSpotify();
  const srv = await start(spotify);

  try {
    await putMusic(srv, { source: 'spotify', clientId: spotify.clientId });
    await signIn(srv);
    await waitFor(async () => (await srv.api('api/music')).body.state === 'playing', { what: 'playing' });
    const events = await musicEvents(srv); // a page listening: the poll would ask

    await waitFor(() => events.snapshot, { what: 'the snapshot' });
    const off = await putMusic(srv, { source: 'spotify', clientId: spotify.clientId, off: true });

    assert.equal(off.status, 200);

    assert.deepEqual((await srv.api('api/config')).body.music, {
      source: 'spotify',
      clientId: spotify.clientId,
      off: true,
    });

    const summary = (await srv.api('api/music')).body;

    assert.equal(summary.off, true);
    assert.equal(summary.state, 'off');
    assert.equal(summary.track, undefined, 'nothing of what played');
    const before = JSON.stringify(spotify.calls);

    await new Promise(resolve => setTimeout(resolve, 1500)); // six polls' worth
    assert.equal(JSON.stringify(spotify.calls), before, 'no call to Spotify while off');
    const login = await srv.post('api/music/login', {});

    assert.equal(login.status, 409);
    assert.equal(login.body.why, 'off');
    assert.match(login.body.error, /music is off/);
    const act = await srv.post('api/music', { do: 'pause' });

    assert.equal(act.status, 409);
    assert.equal(act.body.why, 'off');
    assert.equal((await srv.api('api/music/queue')).body.why, 'off');
    assert.equal(JSON.stringify(spotify.calls), before, 'none for them either');
    assert.equal(existsSync(join(srv.dir, 'spotify-token')), true, 'the sign-in kept');

    // on again: what plays is looked at at once, the sign-in as it was
    await putMusic(srv, { source: 'spotify', clientId: spotify.clientId });
    await waitFor(async () => (await srv.api('api/music')).body.state === 'playing', { what: 'playing, on again' });
    assert.equal((await srv.api('api/music')).body.off, undefined);
  } finally {
    await srv.stop();
    await spotify.close();
  }
});

/** A request with the headers as given — a browser's own included (Origin, Sec-Fetch-Site, Host), which fetch may not set. */
const raw = (url, { method = 'GET', headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const asked = request(url, { method, headers }, res => {
      let body = '';

      res.setEncoding('utf8');

      res.on('data', chunk => {
        body += chunk;
      });

      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });

    asked.on('error', reject);
    asked.end();
  });

test('the board as the speaker: the frame on the music origin, its token to it alone, the scope it wants', async () => {
  const spotify = await startFakeSpotify();
  const port = await freePort();
  const sdk = `${spotify.url}/sdk.js`;
  const srv = await start(spotify, { SPOTIFY_REDIRECT_PORT: String(port), SPOTIFY_SDK_URL: sdk });
  const own = `http://127.0.0.1:${port}`;
  const board = `http://127.0.0.1:${srv.port}`;

  try {
    const page = await fetch(srv.url);

    assert.match(
      page.headers.get('content-security-policy'),
      new RegExp(`frame-src ${own.replace(/[.]/g, '\\.')}(;|$)`),
      "the board's page may frame the music origin, and no other",
    );

    await putMusic(srv, { source: 'spotify', clientId: spotify.clientId });
    assert.equal((await srv.post('api/music/player', {})).body.why, 'signin', 'no sign-in: no player');

    // a sign-in from before the player: its scope lacks streaming — asked again
    spotify.grant = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
    await signIn(srv);
    assert.equal((await srv.api('api/music')).body.streaming, false);
    const old = await srv.post('api/music/player', {});

    assert.equal(old.status, 409);
    assert.equal(old.body.why, 'scope');
    spotify.grant = null;
    const signed = await signIn(srv);
    const scopes = new URL(signed.url).searchParams.get('scope').split(' ');

    for (const scope of ['streaming', 'user-read-email', 'user-read-private', 'user-modify-playback-state']) {
      assert.ok(scopes.includes(scope), `the sign-in asks ${scope}`);
    }

    assert.equal((await srv.api('api/music')).body.streaming, true);

    // the player: its address on the music origin and a secret, never a token
    const player = await srv.post('api/music/player', {});

    assert.equal(player.status, 200, JSON.stringify(player.body));
    assert.equal(player.body.url, `${own}/player`);
    assert.match(player.body.secret, /^[\w-]{32}$/);
    assert.ok(!spotify.accessTokens.some(token => JSON.stringify(player.body).includes(token)), 'no token in it');

    // the frame's page: the SDK's script and its own, framed by the board's addresses alone
    const frame = await raw(player.body.url);
    const policy = frame.headers['content-security-policy'];

    assert.equal(frame.status, 200);

    for (const directive of [
      "default-src 'none'",
      `script-src 'self' ${spotify.url}`,
      `frame-src ${spotify.url}`,
      "base-uri 'none'",
      "form-action 'none'",
      `frame-ancestors ${board} http://localhost:${srv.port}`,
    ]) {
      assert.ok(policy.split('; ').includes(directive), `${directive} in ${policy}`);
    }

    assert.match(frame.body, /<script src="\/player\.js"><\/script>/);
    assert.ok(frame.body.includes(`<meta name="peix-sdk" content="${sdk}">`));
    const script = await raw(`${own}/player.js`);

    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /^text\/javascript/);
    assert.match(script.body, /onSpotifyWebPlaybackSDKReady/);

    assert.equal(
      (await raw(player.body.url, { headers: { host: `localhost:${port}` } })).status,
      421,
      'its own name only',
    );

    // the token: to the frame's own POST alone
    const right = { origin: own, 'sec-fetch-site': 'same-origin', 'x-peix-player': player.body.secret };
    const token = await raw(`${own}/token`, { method: 'POST', headers: right });

    assert.equal(token.status, 200, token.body);
    assert.ok(spotify.accessTokens.includes(JSON.parse(token.body).token), "an access token of Spotify's");
    const another = await raw(`${own}/token`, { method: 'POST', headers: right });

    assert.equal(another.status, 200, another.body);

    assert.notEqual(
      JSON.parse(another.body).token,
      JSON.parse(token.body).token,
      'asked again, another: the SDK refuses the same one twice',
    );

    for (const [why, headers, method = 'POST'] of /** @type {[string, Record<string, string>, string?][]} */ ([
      ['no secret', { ...right, 'x-peix-player': '' }],
      ['another secret', { ...right, 'x-peix-player': 'x'.repeat(32) }],
      ['another site', { ...right, 'sec-fetch-site': 'cross-site' }],
      ['no word from a browser', { origin: own, 'x-peix-player': player.body.secret }],
      ["the board's own page", { ...right, origin: board, 'sec-fetch-site': 'same-site' }],
      ['a GET', right, 'GET'],
    ])) {
      const refused = await raw(`${own}/token`, { method, headers });

      assert.equal(refused.status, 403, why);
      assert.ok(!spotify.accessTokens.some(one => refused.body.includes(one)), `${why}: no token`);
    }

    // a sign-in while the player plays: the listener stays up after it
    await signIn(srv);
    assert.equal((await raw(player.body.url)).status, 200, 'the frame still served after a sign-in');
    assert.equal((await srv.post('api/music/look', {})).status, 200);

    // signed out: the player goes, and the listener with it
    await srv.post('api/music/logout', {});
    await waitFor(async () => !(await raw(player.body.url).catch(() => null)), { what: 'the listener closed' });
  } finally {
    await srv.stop();
    await spotify.close();
  }
});

// ---- YouTube Music ------------------------------------------------------------------------------------------------------
const CHROMIUM = 'org.mpris.MediaPlayer2.chromium.instance42';
const YTM_APP = 'org.mpris.MediaPlayer2.YoutubeMusic';

const TRACKS = [
  { title: 'Low Tide', artist: 'The Sardines', album: 'Harbour', lengthMs: 187_000 },
  { title: 'Kelp Forest', artist: 'The Sardines', album: 'Harbour', lengthMs: 201_000 },
];

// the smallest PNG there is
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const startYt = async (more = {}) => {
  const srv = await startTestServer({ env: { MUSIC_POLL_MS: '250' }, ...more });

  return { srv, bus: fakeBus(srv.env), now: async () => (await srv.api('api/music')).body };
};

test('which player is YouTube Music: its page, its app by name, else a browser that names no page', () => {
  const page = 'https://music.youtube.com/watch?v=x';

  assert.equal(playerRank('org.mpris.MediaPlayer2.firefox.instance_1_2', 'Mozilla Firefox', page), 3);
  assert.equal(playerRank(YTM_APP, 'Pear Desktop', ''), 2, 'by the name on the bus');
  assert.equal(playerRank('org.mpris.MediaPlayer2.app', 'YouTube Music', ''), 2, 'by the name it goes by');
  assert.equal(playerRank(CHROMIUM, 'Chromium', ''), 1);
  assert.equal(playerRank(CHROMIUM, 'Chromium', 'https://www.youtube.com/watch?v=x'), 0, 'a page that is another');
  assert.equal(playerRank(CHROMIUM, 'Chromium', 'https://music.youtube.com.evil.test/'), 0);
  assert.equal(playerRank('org.mpris.MediaPlayer2.vlc', 'VLC media player', ''), 0);
  assert.equal(playerRank('org.mpris.MediaPlayer2.spotify', 'Spotify', 'https://open.spotify.com/track/x'), 0);
  assert.match(noPlayerWords(true, false), /in a browser or its app on this computer/);
  assert.match(noPlayerWords(false, false), /needs the Mac app, .* or Linux/);
  assert.match(noPlayerWords(false, true), /in a tab here/);
});

test(
  'YouTube Music on Linux: the player found on the bus, what plays, its commands, what it cannot do refused',
  { timeout: 60_000 },
  async () => {
    const { srv, bus, now } = await startYt();

    try {
      const events = await musicEvents(srv);

      bus.set('org.mpris.MediaPlayer2.vlc', {
        Identity: 'VLC media player',
        tracks: [{ title: 'A film', artist: '' }],
      });

      assert.equal((await putMusic(srv, { source: 'youtube' })).status, 200);
      const none = await waitFor(async () => ((await now()).state === 'idle' ? now() : null), { what: 'looked at' });

      assert.equal(none.needs, null, 'nothing to sign in to');
      assert.equal(none.track, null, 'a film in VLC is none of it');
      assert.match(none.hint, /Play YouTube Music in a browser or its app on this computer/);

      assert.deepEqual(none.caps, {
        queue: false,
        devices: false,
        seek: false,
        volume: false,
        signin: false,
        modes: false,
        browse: false,
        library: false,
      });

      const play = await srv.post('api/music', { do: 'play' });

      assert.equal(play.status, 409);
      assert.match(play.body.error, /Play YouTube Music in a browser/);

      // a browser: what it plays, at its place
      bus.set(CHROMIUM, { Identity: 'Chromium', tracks: TRACKS, positionMs: 60_000, deaf: true });
      await waitFor(async () => (await now()).state === 'playing', { what: 'the browser found' });
      const on = await now();

      assert.equal(on.track.title, 'Low Tide');
      assert.equal(on.track.artist, 'The Sardines');
      assert.equal(on.track.album, 'Harbour');
      assert.equal(on.track.durationMs, 187_000);
      assert.ok(on.progressMs >= 60_000 && on.progressMs < 90_000, `at its place: ${on.progressMs}`);
      assert.equal(on.device.name, 'Chromium');
      assert.equal(on.hint, null);

      assert.deepEqual(on.caps, {
        queue: false,
        devices: false,
        seek: true,
        volume: false,
        signin: false,
        modes: false,
        browse: false,
        library: false,
      });

      assert.ok(!JSON.stringify(on).includes('/org/fake/'), 'nothing of the bus said to the page');
      await waitFor(() => events.all.some(one => one.track?.title === 'Low Tide'), { what: 'its event' });

      // the remote
      assert.equal((await srv.post('api/music', { do: 'toggle' })).body.state, 'paused');
      assert.equal(bus.player(CHROMIUM).PlaybackStatus, 'Paused');
      bus.edit(CHROMIUM, { PlaybackStatus: 'Playing', since: Date.now() }); // …and played again from its own page:

      assert.equal(
        (await srv.post('api/music', { do: 'toggle' })).body.state,
        'paused',
        'a toggle turns what it does now',
      );

      await srv.post('api/music', { do: 'play' });
      assert.equal(bus.player(CHROMIUM).PlaybackStatus, 'Playing');
      await srv.post('api/music', { do: 'next' });
      await waitFor(async () => (await now()).track?.title === 'Kelp Forest', { what: 'the next track' });
      await srv.post('api/music', { do: 'prev' });
      await waitFor(async () => (await now()).track?.title === 'Low Tide', { what: 'the one before' });
      await srv.post('api/music', { do: 'seek', ms: 90_000 });
      assert.equal(bus.player(CHROMIUM).positionMs, 90_000);

      for (const call of ['Pause', 'Play', 'Next', 'Previous', 'SetPosition ox /org/fake/Track0 90000000']) {
        assert.ok(
          bus
            .log()
            .some(line => line.endsWith(`${CHROMIUM} /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player ${call}`)),
          call,
        );
      }

      // what it cannot do: said in the summary, and refused
      for (const body of [
        { do: 'volume', pct: 40 },
        { do: 'device', id: 'dev' },
      ]) {
        const answer = await srv.post('api/music', body);

        assert.equal(answer.status, 409, JSON.stringify(body));
        assert.equal(answer.body.why, 'cap');
      }

      for (const path of ['queue', 'devices']) assert.equal((await srv.api(`api/music/${path}`)).status, 409, path);
      assert.equal((await srv.post('api/music/login', {})).status, 409, 'no sign-in');

      // its desktop app, surer than a browser that names no page: that one, with a volume
      bus.set(YTM_APP, { Identity: 'YouTube Music', tracks: [TRACKS[1]], Volume: 0.8, PlaybackStatus: 'Paused' });
      await waitFor(async () => (await now()).device?.name === 'YouTube Music', { what: 'its own app' });
      assert.equal((await now()).device.volume, 80);
      assert.equal((await srv.post('api/music', { do: 'volume', pct: 40 })).body.device.volume, 40);
      assert.equal(bus.player(YTM_APP).Volume, 0.4);

      // a player that takes a volume and does not move: said, and the volume no longer offered
      bus.edit(YTM_APP, { deaf: true });
      const deaf = await srv.post('api/music', { do: 'volume', pct: 70 });

      assert.equal(deaf.status, 409);
      assert.match(deaf.body.error, /YouTube Music takes no volume from here/);
      await waitFor(async () => (await now()).caps.volume === false, { what: 'no volume offered' });

      // no bus to ask: said, in its own words
      bus.fail('Failed to connect to bus: No medium found');

      await waitFor(async () => /No medium found/.test((await now()).error?.words || ''), {
        what: 'the bus gone, said',
      });

      events.close();
    } finally {
      await srv.stop();
    }
  },
);

test('YouTube Music’s cover: a file a browser left under the temp folder, and nothing else of the disk', async () => {
  const { srv, bus, now } = await startYt();
  const dir = tmpDir('peix-art-');
  const cover = join(dir, '.org.chromium.Chromium.a1b2c3'); // no extension, as Chromium's
  const words = join(dir, 'words');
  const outside = join(fileURLToPath(new URL('..', import.meta.url)), 'public', 'vendor');
  const link = join(dir, 'link');

  writeFileSync(cover, PNG);
  writeFileSync(words, 'not a picture');
  symlinkSync(fileURLToPath(new URL('../package.json', import.meta.url)), link);

  const shows = async artUrl => {
    bus.set(CHROMIUM, { Identity: 'Chromium', tracks: [{ ...TRACKS[0], title: artUrl, artUrl }] });

    const track = await waitFor(async () => ((await now()).track?.title === artUrl ? (await now()).track : null), {
      what: artUrl,
    });

    assert.equal(track.art, true);
    assert.ok(!('artUrl' in track), 'never its address');

    return fetch(`${srv.url}api/music/art?id=${track.id}`, { headers: { 'x-peix-key': srv.key } });
  };

  try {
    const events = await musicEvents(srv);

    await putMusic(srv, { source: 'youtube' });
    const art = await shows(pathToFileURL(cover).href);

    assert.equal(art.status, 200);
    assert.equal(art.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await art.arrayBuffer()), PNG);

    for (const [url, why] of [
      [pathToFileURL(words).href, 'not an image'],
      [pathToFileURL(link).href, 'a link out of the temp folder'],
      [pathToFileURL(outside).href, 'a folder elsewhere'],
      ['file:///etc/hostname', 'a file elsewhere'],
      [`${pathToFileURL(dir).href}/../../etc/hostname`, 'a path out of it'],
      [pathToFileURL(dir).href, 'a folder'],
      ['ftp://127.0.0.1/cover.png', 'another scheme'],
    ]) {
      assert.equal((await shows(url)).status, 404, why);
    }

    events.close();
  } finally {
    await srv.stop();
  }
});

test(
  'YouTube Music and a chat asking you: paused and played again in a browser, lowered only where there is a volume',
  { timeout: 60_000 },
  async () => {
    const fx = defaultFixture(tmpDir('peix-fx-'));
    const chat = fx.chats[1];
    const reg = join(fx.dir, 'sessions', `${process.pid}.json`);

    const ask = on =>
      writeFileSync(
        reg,
        JSON.stringify({
          pid: process.pid,
          sessionId: chat.id,
          cwd: chat.cwd,
          startedAt: Date.now(),
          version: 'fixture',
          kind: 'interactive',
          entrypoint: 'cli',
          status: on ? 'waiting' : 'idle',
          ...(on && { waitingFor: 'input needed' }),
          statusUpdatedAt: Date.now(),
        }),
      );

    ask(false);
    const { srv, bus, now } = await startYt({ claudeDir: fx.dir });
    const still = () => new Promise(resolve => setTimeout(resolve, 1500));
    const status = () => bus.player(CHROMIUM).PlaybackStatus;

    try {
      bus.set(CHROMIUM, { Identity: 'Chromium', tracks: TRACKS, deaf: true });
      await putMusic(srv, { source: 'youtube', onAsk: 'pause' }); // no page listens: the question alone has it looked at
      ask(true);
      await waitFor(() => status() === 'Paused', { what: 'paused for the question' });
      assert.equal((await now()).ducked, 'pause');
      ask(false);
      await waitFor(() => status() === 'Playing', { what: 'playing again' });

      // lower, in a browser that has no volume to give: left be
      await putMusic(srv, { source: 'youtube', onAsk: 'lower', lowerTo: 50 });
      ask(true);
      await still();
      assert.equal(status(), 'Playing');
      assert.equal((await now()).ducked, null);
      assert.ok(!bus.log().some(line => line.includes('set-property')), 'no volume asked of it');
      ask(false);
      await still();

      // …and in its app, which has one
      bus.set(YTM_APP, { Identity: 'YouTube Music', tracks: TRACKS, Volume: 0.6 });
      ask(true);
      await waitFor(() => bus.player(YTM_APP).Volume === 0.3, { what: 'lowered to half' });
      ask(false);
      await waitFor(() => bus.player(YTM_APP).Volume === 0.6, { what: 'and back' });
    } finally {
      await srv.stop();
    }
  },
);

test('YouTube Music’s tab in the Mac app: heard through the app’s page, told through its stream, gone with it', async () => {
  const { srv, bus, now } = await startYt();

  const said = {
    title: 'Sardine Season',
    artist: 'The Sardines',
    album: 'Harbour',
    art: 'https://lh3.googleusercontent.com/x',
    playing: true,
    ms: 30_000,
    durationMs: 187_000,
    volume: 70,
  };

  try {
    await putMusic(srv, { source: 'youtube' });
    const page = await musicEvents(srv);

    await srv.post('api/music/tab', said);
    assert.equal((await now()).track, null, 'no app’s page listens: no tab to be');
    const app = await musicEvents(srv, true);

    bus.set(CHROMIUM, { Identity: 'Chromium', tracks: TRACKS });
    await srv.post('api/music/tab', said);
    const on = await now();

    assert.equal(on.track.title, 'Sardine Season', 'the tab before any browser');
    assert.equal(on.track.art, true);
    assert.equal(on.state, 'playing');
    assert.equal(on.device.volume, 70);

    assert.deepEqual(on.caps, {
      queue: false,
      devices: false,
      seek: true,
      volume: true,
      signin: false,
      modes: false,
      browse: false,
      library: false,
    });

    // commands go to the app's page alone, not onto the bus
    assert.equal((await srv.post('api/music', { do: 'toggle' })).body.state, 'paused');
    await srv.post('api/music', { do: 'next' });
    await srv.post('api/music', { do: 'seek', ms: 5000 });
    await srv.post('api/music', { do: 'volume', pct: 0 });
    await waitFor(() => app.told.length === 4, { what: 'four commands' });

    assert.deepEqual(app.told, [
      { do: 'pause', value: null },
      { do: 'next', value: null },
      { do: 'seek', value: 5000 },
      { do: 'volume', value: 0 },
    ]);

    assert.deepEqual(page.told, [], 'a browser’s page is told nothing');
    assert.ok(!bus.log().some(line => / (Play|Pause|Next|SetPosition)\b/.test(line)), 'nothing said on the bus');

    // everything in it is a page's word: cut and clamped
    await srv.post('api/music/tab', { title: 'x'.repeat(9000), art: 'file:///etc/hostname', volume: 4000, ms: -5 });
    const odd = await now();

    assert.equal(odd.track.title.length, 300);
    assert.equal(odd.track.art, false, 'a cover over https or none');
    assert.equal(odd.device.volume, 100);
    assert.equal(odd.progressMs, 0);

    // closed, the next player there is; and the app gone, its tab with it
    await srv.post('api/music/tab', { gone: true });
    assert.equal((await now()).device.name, 'Chromium');
    await srv.post('api/music/tab', said);
    assert.equal((await now()).track.title, 'Sardine Season');
    app.close();
    await waitFor(async () => (await now()).device?.name === 'Chromium', { what: 'the app gone' });

    // another source: no one's word
    await putMusic(srv, { source: 'spotify' });
    await srv.post('api/music/tab', said);
    assert.equal((await now()).state, 'signin');
    assert.equal((await now()).caps.signin, true);
    page.close();
  } finally {
    await srv.stop();
  }
});
