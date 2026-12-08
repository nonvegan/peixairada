// What a press on a row of the player's card does, said on its picture (2026-12-08; `pressPic`, js/music-library.js), under
// a real pointer, against the fake Spotify. What this checks: the row lit and its picture darker with ▶, the same in Up
// next, Search, Library and the head of what is open; a shelf's icon and an album's numbers giving way to it; none on the
// pointer's way to the row's other buttons, nor on the Albums shelf, which only opens. Pressed, the head plays it all; what
// plays has ⏸ there, and its press pauses, the next goes on — the head, a song, a playlist's row, a shelf —, nothing
// started anew; a double-click is one press. The keys have the same. The bars are on the song that plays, by its length, in
// every list, and on no list's own row. The shelves: Liked songs, with a full heart, Played lately, Albums.
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();

export const meta = {
  server: true,
  fixture: 'auto',
  env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '400', MUSIC_SKIP_GAP_MS: '20' },
};

export default async function (ctx) {
  const { assert } = ctx;
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const tab = name => click(`#mtab-${name}`);
  const HEAD = find('#mlist .mphd');

  const row = title =>
    `[...document.querySelectorAll('#mlist li')].find(el => el.querySelector('.qt').textContent === ${JSON.stringify(title)})`;

  const shows = title => ctx.waitFor(`!!${row(title)}`, { what: `${title} in the list` });

  /** The pointer on a part of a row, or a press there. */
  const point = async (line, sel = '.mw, .qt', types = ['mouseMoved'], clickCount = 1) => {
    await ctx.settle();

    const at = await ctx.evaluate(
      `(el => { el.scrollIntoView({ block: 'nearest' }); const box = el.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })(${line}.querySelector(${JSON.stringify(sel)}))`,
    );

    for (const type of types) {
      await ctx.send('Input.dispatchMouseEvent', {
        type,
        ...at,
        button: type === 'mouseMoved' ? 'none' : 'left',
        clickCount,
      });
    }
  };

  const press = line => point(line, '.mw, .qt', ['mouseMoved', 'mousePressed', 'mouseReleased']);

  /** What a row says: lit, its mark (none, play, pause), the picture's shade under it, what was there before. */
  const said = line =>
    ctx.evaluate(
      `(el => { const mark = el.querySelector('.mpl'), under = mark?.previousElementSibling; return { lit: getComputedStyle(el).backgroundColor !== getComputedStyle(${find('#mlist')}).backgroundColor, mark: !mark || getComputedStyle(mark).opacity === '0' ? null : mark.querySelector('path').getAttribute('d') === 'M4.5 2.6v10.8L13.2 8Z' ? 'play' : 'pause', shade: mark && getComputedStyle(mark).backgroundColor, under: under && getComputedStyle(under).opacity, title: el.querySelector('.mgo').title }; })(${line})`,
    );

  const shot = async name => {
    await ctx.settle();

    const clip = await ctx.evaluate(
      `(() => { const at = ${find('#musicp')}.getBoundingClientRect(); return { x: at.x - 12, y: at.y - 12, width: at.width + 24, height: at.height + 24, scale: 2 }; })()`,
    );

    return ctx.shot(name, clip);
  };

  const DARKER = { lit: true, mark: 'play', shade: 'rgba(0, 0, 0, 0.35)', under: '1', title: 'Play it' };
  const INSTEAD = { ...DARKER, shade: 'rgba(0, 0, 0, 0)', under: '0' }; // no picture there

  /** Whose the bars in the list are, and how far from its length: `[]`, none. */
  const bars = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#mlist .meq')].map(el => { const line = el.closest('li, .mphd'); return [line.querySelector('.qt, b').textContent, Math.round(line.querySelector('.qd').getBoundingClientRect().left - el.getBoundingClientRect().right)]; })`,
    );

  const starts = () => spotify.calls['PUT /v1/me/player/play'] || 0;
  const pauses = () => spotify.calls['PUT /v1/me/player/pause'] || 0;

  /** What plays, pressed twice: paused, then on from where it was. */
  const twice = async (line, what) => {
    const before = starts();

    delete spotify.bodies['PUT /v1/me/player/play'];
    await point(line);
    await ctx.waitFor(`${line}.querySelector('.mgo').title === 'Pause'`, { what: `${what}, playing` });
    assert.deepEqual(await said(line).then(({ mark, title }) => [mark, title]), ['pause', 'Pause'], what);
    await press(line);
    await ctx.waitFor(`${line}.querySelector('.mgo').title === 'Play'`, { what: `${what}, paused` });
    assert.equal(spotify.player.is_playing, false, what);
    assert.equal((await said(line)).mark, 'play', what);
    await press(line);
    await ctx.waitFor(`${line}.querySelector('.mgo').title === 'Pause'`, { what: `${what}, on again` });
    assert.equal(spotify.player.is_playing, true, what);
    assert.equal(starts(), before + 1, what);
    assert.equal(spotify.bodies['PUT /v1/me/player/play'], undefined, `${what}, not started anew`);
  };

  try {
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    const page = await fetch((await ctx.server.post('api/music/login', {})).body.url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays' });
    await click('#sbMusic');

    // Up next: at rest nothing on the picture, then the same as everywhere
    await tab('next');
    await shows('Sardine Season');
    assert.equal((await said(row('Sardine Season'))).mark, null);
    await point(row('Sardine Season'));
    assert.deepEqual(await said(row('Sardine Season')), { ...DARKER, title: 'Skip to it' });
    out.shotNext = await shot('next');

    // Search: a song, not on the way to its + or ···; an artist, an album
    await tab('search');

    await ctx.evaluate(
      `(box => { box.value = 'anchovies'; box.dispatchEvent(new Event('input', { bubbles: true })); })(${find('#mfindq')})`,
    );

    await shows('Night Nets');

    for (const name of ['Harbour Lights', 'The Anchovies', 'Night Nets']) {
      await point(row(name));
      assert.deepEqual(await said(row(name)), DARKER, name);
    }

    for (const [name, sel] of [
      ['Harbour Lights', '.madd'],
      ['Harbour Lights', '.mmore'],
      ['Night Nets', '.minto'],
    ]) {
      await point(row(name), sel);
      assert.deepEqual(await said(row(name)).then(({ lit, mark }) => [lit, mark]), [true, null], `${name} ${sel}`);
    }

    // Library: the shelves, Albums last, which only opens; a playlist
    await tab('library');
    await shows('Friday deploys');

    assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#mlist .mtile .qt')].map(el => el.textContent)`),
      ['Liked songs', 'Played lately', 'Albums'],
    );

    for (const name of ['Liked songs', 'Played lately']) {
      await point(row(name));
      assert.deepEqual(await said(row(name)), INSTEAD, name);
    }

    out.shotShelf = await shot('shelf');
    await point(row('Albums'));
    assert.deepEqual(await said(row('Albums')).then(({ mark, title }) => [mark, title]), [null, 'Open']);
    await point(row('Deep work'));
    assert.deepEqual(await said(row('Deep work')), DARKER);
    out.shotList = await shot('list');

    // opened: no button of its own, the head is the row it was; pressed, it plays, then pauses and goes on
    await ctx.evaluate(`${row('Deep work')}.querySelector('.minto').click()`);
    await shows('Tide Table');
    assert.equal(await ctx.evaluate(`document.querySelectorAll('#mlist .mphd button').length`), 1);
    assert.equal((await said(HEAD)).mark, null);
    await point(HEAD);
    assert.deepEqual(await said(HEAD), DARKER);
    out.shotHead = await shot('head');
    await press(HEAD);
    await ctx.waitFor(`${HEAD}.matches('.on')`, { what: 'it is what plays' });
    assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'], { context_uri: 'spotify:playlist:deep' });
    await twice(HEAD, 'the head');
    await point(HEAD);
    out.shotPause = await shot('pause');
    const first = await ctx.evaluate(`${find('#mlist .mrow.on .qt')}.textContent`);

    assert.deepEqual(await bars(), [[first, 10]], 'in a playlist');
    await twice(row(first), 'the song');
    out.shotSong = await shot('song');
    await click('#mlist .mback');
    await shows('Deep work');
    assert.deepEqual(await bars(), [], 'a list has none of its own');
    await twice(row('Deep work'), 'its row');

    // a shelf, by its songs' names
    await press(row('Liked songs'));
    await ctx.waitFor(`${row('Liked songs')}.matches('.on')`, { what: 'Liked songs, playing' });
    await twice(row('Liked songs'), 'a shelf');
    assert.deepEqual(await bars(), [], 'nor a shelf');

    assert.notEqual(
      await ctx.evaluate(`getComputedStyle(${row('Liked songs')}.querySelector('.ic.st path')).fill`),
      'none',
      'a full heart',
    );

    // a double-click on a song is one press: it plays, and is not paused by the second
    await ctx.evaluate(`${row('Liked songs')}.querySelector('.minto').click()`);
    await shows('Tidepool');
    const other = row(await ctx.evaluate(`${find('#mlist .mrow:not(.on) .qt')}.textContent`));

    await press(other);
    await ctx.waitFor(`${other}.matches('.on')`, { what: 'the song, playing' });
    const before = [starts(), pauses()];

    await point(other, '.mw', ['mousePressed', 'mouseReleased'], 2);
    await ctx.settle();
    assert.deepEqual([starts(), pauses()], before, 'one press');
    await click('#mlist .mback');
    await shows('Friday deploys');

    // an album: its numbers give way; the heart stays at the head's end
    await ctx.evaluate(`${row('Albums')}.querySelector('.mgo').click()`);
    await shows('Night Nets');
    assert.equal(await ctx.evaluate(`!!${HEAD}.querySelector('.mgo')`), false, 'your albums are many lists');
    await ctx.evaluate(`${row('Night Nets')}.querySelector('.minto').click()`);
    await shows('Harbour Lights');
    await press(row('Harbour Lights'));
    await ctx.waitFor(`${row('Harbour Lights')}.matches('.on')`, { what: 'a song of the album, playing' });
    assert.deepEqual(await bars(), [['Harbour Lights', 10]], 'in an album');
    await point(row('Harbour Lights'));
    assert.deepEqual(await said(row('Harbour Lights')), { ...INSTEAD, mark: 'pause', title: 'Pause' });
    out.shotNumber = await shot('number');
    await press(row('Night Trawler'));
    await ctx.waitFor(`${row('Night Trawler')}.matches('.on')`, { what: 'another' });
    await point(row('Harbour Lights'));
    assert.deepEqual(await said(row('Harbour Lights')), INSTEAD);
    out.shotAlbum = await shot('album');
    await point(HEAD, '.mheart');
    assert.equal((await said(HEAD)).mark, null, 'on the heart');

    // a search finds the one playing
    await tab('search');
    await shows('Night Trawler');
    assert.deepEqual(await bars(), [['Night Trawler', 10]], 'in a search');
    await tab('library');
    await ctx.evaluate(`${row('Albums')}.querySelector('.mgo').click()`);
    await shows('The Long Logbook');
    await ctx.evaluate(`${row('The Long Logbook')}.querySelector('.minto').click()`);
    await shows('Day 1');

    // the keys: down from the way back to the head, then its songs
    const key = name =>
      ctx.evaluate(
        `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }))`,
      );

    await ctx.evaluate(`${find('#mlist .mback')}.focus()`);
    await ctx.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft' }); // by the keyboard
    await ctx.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft' });
    await key('ArrowDown');
    assert.equal(await ctx.evaluate(`document.activeElement.dataset.m`), 'playall');
    assert.equal((await said(HEAD)).mark, 'play', 'the keys on it');
    await key('ArrowDown');
    assert.equal(await ctx.evaluate(`document.activeElement.dataset.m + document.activeElement.dataset.k`), 'song0');
    await key('ArrowUp');
    assert.equal(await ctx.evaluate(`document.activeElement.dataset.m`), 'playall');
  } finally {
    await spotify.close();
  }

  return out;
}
