// The player and the launcher's search when things cross (2026-12-16; js/music.js, js/music-library.js), against the fake
// Spotify holding its answers back. What this checks: ⏎ before a search's answer plays what is found, and nothing once the
// box says something else or the launcher was closed; what an older search found is not to be pressed while a newer one is
// awaited, in the card either; a range held by hand stays the one it is through a redraw, its press then made, and none
// over another song or another device; a song in two recordings of one name, each its own press; the same song from
// another playlist, Up next with it, and what is added to the queue elsewhere; a song taken out of a long Liked songs, none skipped by the next page; a library on
// its way to the account before is not the next one's; three settings changed at once, all kept; more devices than the
// card has room for, each within reach.
import { waitFor } from '../../lib/testserver.mjs';
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();
const { catalog } = spotify;
const tide = catalog.song('Low Tide');
const live = { ...tide, id: 'trackLive', uri: 'spotify:track:trackLive' }; // the same song by name, another recording

catalog.songs.push(live);
catalog.lists.deep.songs.push(live);

export const meta = {
  server: true,
  fixture: 'auto',
  env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '400' },
};

const PLAY = 'PUT /v1/me/player/play';
const SEARCH = 'GET /v1/search';

export default async function (ctx) {
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const text = sel => ctx.evaluate(`${find(sel)}?.textContent ?? null`);
  const count = sel => ctx.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const starts = () => spotify.calls[PLAY] || 0;

  const row = title =>
    `[...document.querySelectorAll('#mlist li')].find(el => el.querySelector('.qt').textContent === ${JSON.stringify(title)})`;

  const type = (sel, words) =>
    ctx.evaluate(
      `(() => { const box = ${find(sel)}; box.focus(); box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );

  const key = (code, extra = {}) =>
    ctx.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(code)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }))`,
    );

  const signIn = async () => {
    const page = await fetch((await ctx.server.post('api/music/login', {})).body.url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
  };

  const launcher = async () => {
    await ctx.key('KeyL');
    await ctx.waitFor(`${find('#pick')}.open`, { what: 'the launcher' });
  };

  /** A range taken by the mouse at a share of its width, and let go. */
  const at = (sel, share) =>
    ctx.evaluate(
      `(() => { const box = ${find(sel)}.getBoundingClientRect(); return { x: box.x + box.width * ${share}, y: box.y + box.height / 2 }; })()`,
    );

  const mouse = (what, spot) =>
    ctx.send('Input.dispatchMouseEvent', { type: what, button: 'left', buttons: 1, clickCount: 1, ...spot });

  try {
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    await signIn();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays' });

    // ---- the launcher: ⏎ before the answer
    const found = words => ctx.waitFor(`${find('#picklist')}.textContent.includes(${JSON.stringify(words)})`);

    await launcher();
    let gate = spotify.hold(SEARCH);

    await type('#pickq', '*tidepool');
    await gate.reached;
    await key('Enter');
    await type('#pickq', '> reload');
    gate.go();
    await ctx.sleep(400);

    ctx.assert.deepEqual(
      [await ctx.evaluate(`${find('#pick')}.open`), await ctx.evaluate(`${find('#pickq')}.value`), starts()],
      [true, '> reload', 0],
      'the box says something else by then: nothing of it is done',
    );

    gate = spotify.hold(SEARCH);
    await type('#pickq', '*sardine');
    await gate.reached;
    await key('Enter');
    await type('#pickq', '> reload');
    await type('#pickq', '*sardine');
    gate.go();
    await found('Sardine Season');

    ctx.assert.deepEqual(
      [await ctx.evaluate(`${find('#pick')}.open`), starts()],
      [true, 0],
      'nor once it says it again',
    );

    gate = spotify.hold(SEARCH);
    await type('#pickq', '*riptide');
    await gate.reached;
    await key('Enter');
    await ctx.evaluate(`${find('#pick')}.close()`);
    await launcher();
    gate.go();
    await ctx.sleep(400);
    ctx.assert.deepEqual([await ctx.evaluate(`${find('#pick')}.open`), starts()], [true, 0], 'another opening of it');

    // what an older search found, under newer words
    await type('#pickq', '*tide');
    await found('Tide Table');
    gate = spotify.hold(SEARCH);
    await type('#pickq', '*trawler');
    await gate.reached;
    await key('Enter', { altKey: true });
    await key('ArrowRight');
    await key('ArrowDown');
    await key('Enter');
    await ctx.sleep(200);

    ctx.assert.deepEqual(
      [await ctx.evaluate(`${find('#pick')}.open`), starts(), spotify.calls['POST /v1/me/player/queue'] || 0],
      [true, 0, 0],
      'not to be pressed',
    );

    await type('#pickq', '*cold');
    gate.go();
    await found('Cold Water');
    await ctx.settle();
    out.shotLauncher = await ctx.shot('launcher');
    gate = spotify.hold(SEARCH);
    await type('#pickq', '*night');
    await gate.reached;
    await key('Enter');
    gate.go();
    await waitFor(() => starts() === 1, { what: 'played once it is found' });
    await ctx.waitFor(`!${find('#pick')}.open`, { what: 'the launcher away' });

    // ---- the card's search
    await click('#sbMusic');
    await click('#mtab-search');
    await type('#mfindq', 'tide');
    await ctx.waitFor(`!!${row('Tide Table')} && !${find('#mlist')}.inert`, { what: 'found' });
    gate = spotify.hold(SEARCH);
    await type('#mfindq', 'harbour');
    ctx.assert.equal(await ctx.evaluate(`${find('#mlist')}.inert`), true, 'the older search’s');
    await gate.reached;
    gate.go();
    await ctx.waitFor(`!!${row('Harbour Lights')} && !${find('#mlist')}.inert`, { what: 'its own' });

    // ---- a range held by hand while the card is drawn anew
    const was = await text('#musicp .mtt');

    await ctx.settle();
    await ctx.evaluate(`window.__range = ${find('#musicp [data-m="seek"]')}; 0`);
    await mouse('mousePressed', await at('#musicp [data-m="seek"]', 0.25));
    await mouse('mouseMoved', await at('#musicp [data-m="seek"]', 0.5));
    spotify.player.shuffle_state = true;
    await ctx.waitFor(`peix.music().shuffle`, { what: 'shuffled elsewhere' });
    ctx.assert.equal(await ctx.evaluate(`__range.isConnected`), true, 'the range the hand is on');
    await mouse('mouseReleased', await at('#musicp [data-m="seek"]', 0.5));
    await waitFor(() => spotify.calls['PUT /v1/me/player/seek'] === 1, { what: 'sought' });

    await ctx.waitFor(`${find('#musicp [data-m="shuffle"]')}.getAttribute('aria-pressed') === 'true'`, {
      what: 'drawn once let go',
    });

    ctx.assert.equal(await text('#musicp .mtt'), was);

    // …another song by then
    await mouse('mousePressed', await at('#musicp [data-m="seek"]', 0.2));
    spotify.player.shuffle_state = false;
    spotify.index = (spotify.index + 1) % spotify.tracks.length;
    const next = spotify.tracks[spotify.index].name;

    await ctx.waitFor(`peix.music().track.title === ${JSON.stringify(next)}`, { what: 'the next song' });
    await mouse('mouseReleased', await at('#musicp [data-m="seek"]', 0.2));
    await ctx.waitFor(`${find('#musicp .mtt')}.textContent === ${JSON.stringify(next)}`, { what: 'the next, shown' });
    ctx.assert.equal(spotify.calls['PUT /v1/me/player/seek'], 1, 'a place in a song gone is none');

    // …another device
    const [here, kitchen] = spotify.devices;

    await ctx.settle();
    await mouse('mousePressed', await at('#musicp [data-m="volume"]', 0.9));
    here.is_active = false;
    kitchen.is_active = true;
    await ctx.waitFor(`peix.music().device.id === 'dev-kitchen'`, { what: 'the kitchen' });
    await mouse('mouseReleased', await at('#musicp [data-m="volume"]', 0.9));
    await ctx.waitFor(`${find('#musicp .mon')}.textContent.includes('Kitchen')`, { what: 'the kitchen, shown' });
    ctx.assert.deepEqual([here.volume_percent, kitchen.volume_percent], [60, 40], 'neither’s volume');

    // ---- one song, two recordings
    await ctx.server.post('api/music', { do: 'start', set: 'spotify:playlist:friday', uri: tide.uri });
    await click('#mtab-library');
    await ctx.waitFor(`!!${row('Deep work')}`, { what: 'the library' });
    await ctx.evaluate(`${row('Deep work')}.querySelector('.minto').click()`);
    await ctx.waitFor(`${row('Low Tide')}?.classList.contains('on')`, { what: 'of the name of what plays' });
    ctx.assert.equal(await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').title`), 'Play it');
    const before = starts();
    const no = spotify.hold(PLAY);

    await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').click()`);
    await no.reached;
    no.go({ status: 400, body: { error: { status: 400, message: 'Not now' } } });
    await ctx.waitFor(`${find('#musicp .merr')}?.textContent === 'Not now'`, { what: 'refused' });
    await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').click()`);
    await waitFor(() => starts() === before + 2, { what: 'started, not the other one paused' });
    ctx.assert.equal(spotify.bodies[PLAY].offset.uri, live.uri);

    await ctx.waitFor(`${row('Low Tide')}.querySelector('.mgo').title === 'Pause'`, { what: 'it is that one now' });

    // …and the first of them by its own row's leave alone, another of the name playing since
    spotify.tracks = [tide];
    spotify.index = 0;
    await ctx.waitFor(`${row('Low Tide')}.querySelector('.mgo').title === 'Play it'`, { what: 'the other, elsewhere' });
    await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').click()`);
    await waitFor(() => starts() === before + 3, { what: 'started again' });

    // Spotify has a third copy of it to play: the row's own still
    spotify.tracks = [{ ...tide, id: 'trackThird', uri: 'spotify:track:trackThird' }];
    spotify.index = 0;
    await ctx.waitFor(`peix.music().track?.id === 'trackThird'`, { what: 'a copy of it' });
    await ctx.waitFor(`${row('Low Tide')}.querySelector('.mgo').title === 'Pause'`, { what: 'the one started' });

    // …kept over a Next that Spotify refuses; but the one that played before is never taken for it
    const refused = spotify.hold('POST /v1/me/player/next');

    await click('#musicp [data-m="next"]');
    await refused.reached;
    refused.go({ status: 403, body: { error: { status: 403, message: 'Not that one' } } });
    await ctx.waitFor(`${find('#musicp .merr')}?.textContent === 'Not that one'`, { what: 'refused again' });
    ctx.assert.equal(await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').title`), 'Pause');
    spotify.tracks = [tide];
    await ctx.waitFor(`${row('Low Tide')}.querySelector('.mgo').title === 'Play it'`, { what: 'the first again' });
    const same = spotify.hold(PLAY);

    await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').click()`);
    await same.reached;
    spotify.player.progress_ms = 0;
    same.go({ status: 204 });
    await ctx.sleep(2500);
    ctx.assert.equal(await ctx.evaluate(`${row('Low Tide')}.querySelector('.mgo').title`), 'Play it');

    // ---- the same song, from another playlist
    await click('#mtab-next');
    await ctx.waitFor(`${find('#mlist .mfrom')}?.textContent === 'from Deep work'`, { what: 'from Deep work' });
    await ctx.sleep(2000); // the reads that follow a press
    catalog.lists.friday.songs.push(live);
    spotify.context = 'spotify:playlist:friday';
    await ctx.waitFor(`${find('#mlist .mfrom')}?.textContent === 'from Friday deploys'`, { what: 'from the other' });

    // ---- one more in the queue, added in Spotify's own app
    spotify.queued.push(catalog.song('Cold Water'));

    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Cold Water'`, {
      what: 'read again in a while',
      timeout: 30_000,
    });

    // ---- a long Liked songs with one taken out before its next page
    const days = catalog.songs.filter(song => song.of === 'logbook');

    catalog.liked = days.map(song => song.uri);
    await click('#mtab-library');
    await ctx.waitFor(`!!${row('Liked songs')}`, { what: 'the shelves' });
    await ctx.evaluate(`${row('Liked songs')}.querySelector('.minto').click()`);
    await ctx.waitFor(`document.querySelectorAll('#mlist .mrow').length === 50`, { what: 'its first page' });
    const first = await text('#mlist .mrow .qt');

    await click('#mlist .mrow .mmore');
    await ctx.waitFor(`${find('#ctxm')}.open`, { what: 'the menu' });

    await ctx.evaluate(
      `[...document.querySelectorAll('#ctxm button')].find(el => el.textContent === 'Remove from Liked songs').click()`,
    );

    await ctx.waitFor(`${find('#mlist .mphd .qa')}.textContent === '${days.length - 1} songs'`, { what: 'one less' });
    await ctx.evaluate(`(() => { const list = ${find('#mlist')}; list.scrollTop = list.scrollHeight; })()`);
    await ctx.waitFor(`document.querySelectorAll('#mlist .mrow').length > 50`, { what: 'its next page' });

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#mlist .mrow .qt')].map(el => el.textContent)`),
      days.map(song => song.name).filter(name => name !== first),
      'every one of the others',
    );

    // ---- the library of the account before
    await ctx.waitFor(`!document.querySelector('#musicp .merr')`);

    await ctx.evaluate(
      `${find('#mlist .mrow .mgo')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 700, clientY: 300 }))`,
    );

    await ctx.waitFor(`${find('#ctxm')}.open`, { what: 'a song’s menu' });
    await ctx.server.post('api/music/logout', {});
    await ctx.waitFor(`!${find('#ctxm')}.open`, { what: 'the menu gone with them' });
    await signIn();
    await ctx.waitFor(`peix.music().state === 'playing'`, { what: 'in again' });
    await launcher();
    await type('#pickq', '*');
    await found('Deep work');
    await ctx.server.post('api/music/logout', {});
    const gone = spotify.hold('GET /v1/me/playlists');

    await signIn();
    await ctx.waitFor(`peix.music().state === 'playing'`, { what: 'signed in again' });

    ctx.assert.equal(
      await ctx.evaluate(`${find('#picklist')}.textContent.includes('Deep work')`),
      false,
      'none of theirs in the launcher',
    );

    await ctx.evaluate(`${find('#pick')}.close()`);
    await ctx.evaluate(`${find('#musicp')}.hidden && ${find('#sbMusic')}.click()`);
    await click('#mtab-library');
    await gone.reached;
    await ctx.server.post('api/music/logout', {});
    catalog.lists.deep.name = 'Theirs alone';
    await signIn();
    await ctx.waitFor(`peix.music().state === 'playing'`, { what: 'another signed in' });
    gone.go({ status: 200, body: { total: 1, items: [{ uri: 'spotify:playlist:old', name: 'Of the one before' }] } });
    await ctx.waitFor(`!!${row('Theirs alone')}`, { what: 'their own library' });
    await ctx.sleep(300);
    ctx.assert.equal(await ctx.evaluate(`!!${row('Of the one before')}`), false);

    // ---- more devices than there is room for
    for (let nth = 0; nth < 14; nth++) {
      spotify.devices.push({
        id: `dev-${nth}`,
        name: `Room ${nth}`,
        type: 'Speaker',
        volume_percent: 30,
        is_active: false,
      });
    }

    await ctx.send('Emulation.setDeviceMetricsOverride', {
      width: 1200,
      height: 560,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await click('#musicp [data-m="devices"]');
    await ctx.waitFor(`document.querySelectorAll('#musicp .mdv').length === 16`, { what: 'the devices' });
    await ctx.settle();
    out.shotDevices = await ctx.shot('devices');

    const last = await ctx.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#musicp .mdv')];
      rows.at(-1).scrollIntoView({ block: 'nearest' });
      const box = rows.at(-1).getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const list = document.querySelector('#musicp .mdevs');
      return rows.at(-1).contains(hit) && list.scrollTop > 0 && document.querySelector('#musicp').scrollTop === 0;
    })()`);

    ctx.assert.equal(last, true, 'the last of them under the pointer');
    ctx.assert.ok(await count('#mlist .mrow'), 'the rows still there');
    out.shotLast = await ctx.shot('devices-last');
    await ctx.send('Emulation.clearDeviceMetricsOverride');

    // ---- settings one after another, none waiting for the last
    await ctx.evaluate(`(() => {
      const put = (sel, kind, value) => {
        const el = document.querySelector(sel);
        el[kind] = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      put('#musicAsk', 'value', 'lower');
      put('#musicLower', 'value', '50');
      put('#musicResume', 'checked', false);
    })()`);

    const music = async () => (await ctx.server.api('api/config')).body.music;

    await waitFor(async () => (await music()).resume === false, { what: 'the last of them' });

    ctx.assert.deepEqual(await music(), {
      source: 'spotify',
      clientId: spotify.clientId,
      onAsk: 'lower',
      lowerTo: 50,
      resume: false,
    });

    await ctx.evaluate(
      `(() => { for (const on of [false, true, false]) { const el = ${find('#musicOn')}; el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); } })()`,
    );

    await ctx.sleep(500);
    ctx.assert.deepEqual([(await music()).off, (await music()).onAsk], [true, 'lower']);
    return out;
  } finally {
    await spotify.close();
  }
}
