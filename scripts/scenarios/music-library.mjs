// What there is to play, in the player's card and the launcher (2026-12-06, later; js/music-library.js), against the fake
// Spotify and its catalogue. What this checks: Up next says what it plays from, and a song in it, clicked, is skipped to;
// the playing song's artist and album open their pages in the tab, back step by step to where it was, the keys with it;
// its heart. Search: asked once the typing rests, the box keeping its words through every draw; a song found plays, its +
// is a tick and it is next; nothing found says so; esc empties the box, then puts the card away. Library: your playlists,
// Liked songs, both in sight; one pressed plays, its arrow opens it; one of yours played from a song on; one that is not yours closed, and playing all the same; a long list by
// pages as it is scrolled; a row's menu by ··· and by a right-click, which leaves the card up. A sign-in from before your
// library was asked for: its tab asks for another, and has it once given. The keys alone: the tabs, the rows. The launcher
// behind a star: ⏎ plays, before the answer too; ⌥⏎ adds and it stays up; → opens an artist in the card; your playlists
// with no words. The card comes up on your library while nothing is queued, a tab picked by hand staying. In a low window
// the rows give way, not the remote.
import { waitFor } from '../../lib/testserver.mjs';
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const OLD = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const spotify = await startFakeSpotify({ grant: OLD });

export const meta = {
  server: true,
  fixture: 'auto',
  env: {
    SPOTIFY_API: spotify.url,
    SPOTIFY_ACCOUNTS: spotify.url,
    MUSIC_POLL_MS: '400',
    MUSIC_SKIP_GAP_MS: '20',
  },
};

export default async function (ctx) {
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const text = sel => ctx.evaluate(`${find(sel)}?.textContent ?? null`);
  const rows = () => ctx.evaluate(`[...document.querySelectorAll('#mlist .mrow .qt')].map(el => el.textContent)`);

  const row = title =>
    `[...document.querySelectorAll('#mlist li')].find(el => el.querySelector('.qt').textContent === ${JSON.stringify(title)})`;

  const press = (title, sel = '.mgo') => ctx.evaluate(`${row(title)}.querySelector(${JSON.stringify(sel)}).click()`);
  const into = title => press(title, 'button.minto'); // the arrow at its end
  const tab = name => click(`#musicp [data-m="tab"][data-id="${name}"]`);
  const shows = title => ctx.waitFor(`!!${row(title)}`, { what: `${title} in the list` });

  const plays = title =>
    ctx.waitFor(`${find('#musicp .mtt')}?.textContent === ${JSON.stringify(title)}`, { what: `${title} playing` });

  const menu = () => ctx.evaluate(`[...document.querySelectorAll('#ctxm button')].map(el => el.textContent)`);

  const menuPress = title =>
    ctx.evaluate(
      `[...document.querySelectorAll('#ctxm button')].find(el => el.textContent === ${JSON.stringify(title)}).click()`,
    );

  const type = (sel, words) =>
    ctx.evaluate(
      `(() => { const box = ${find(sel)}; box.focus(); box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );

  const key = (code, extra = {}) =>
    ctx.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(code)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }))`,
    );

  const signIn = async url => {
    const page = await fetch(url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
  };

  /** The card, its covers in. */
  const shot = async name => {
    await ctx.settle();

    await ctx.waitFor(
      `[...document.querySelectorAll('#mlist [data-art]')].filter(el => { const at = el.getBoundingClientRect(), box = ${find('#mlist')}.getBoundingClientRect(); return at.top < box.bottom && at.bottom > box.top; }).every(el => el.querySelector('img')?.complete)`,
      { what: 'the covers in sight' },
    );

    const clip = await ctx.evaluate(
      `(() => { const at = ${find('#musicp')}.getBoundingClientRect(); return { x: at.x - 12, y: at.y - 12, width: at.width + 24, height: at.height + 24, scale: 2 }; })()`,
    );

    return ctx.shot(name, clip);
  };

  try {
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    await signIn((await ctx.server.post('api/music/login', {})).body.url);
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays' });

    // Up next: what it plays from, and a song in it
    await click('#sbMusic');
    await shows('Sardine Season');
    ctx.assert.equal(await text('#mlist .mfrom'), 'from Friday deploys');

    ctx.assert.equal(
      await ctx.evaluate(`document.querySelectorAll('#mlist .madd').length`),
      0,
      'no + on what is queued',
    );

    out.next = await rows();
    out.shotNext = await shot('next');
    await press('Night Trawler');
    await plays('Night Trawler');
    ctx.assert.equal(spotify.calls['POST /v1/me/player/next'], 4);
    ctx.assert.equal(spotify.context, 'spotify:playlist:friday', 'the playlist goes on');
    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Riptide Lullaby'`, { what: 'the queue moved on' });

    // the names under the title: the artist's page, an album from it, and back step by step
    await click('#musicp .mar .mlk');
    await shows('Brackish');
    ctx.assert.equal(await text('#mlist .mback'), 'Up next');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.className`), 'mback', 'the keys on the way back');

    ctx.assert.equal(
      await ctx.evaluate(`${row('Night Trawler')}.classList.contains('on')`),
      true,
      'the one playing, marked',
    );

    out.shotArtist = await shot('artist');
    await into('Brackish');
    await shows('Kelp Forest');
    ctx.assert.equal(await text('#mlist .mback'), 'The Anchovies');
    out.album = await text('#mlist .mphd');
    await press('Kelp Forest');
    await plays('Kelp Forest');

    ctx.assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'], {
      context_uri: 'spotify:album:brackish',
      offset: { uri: 'spotify:track:track2' },
    });

    await ctx.waitFor(`!!${find('#mlist .mrow.on:has(.num) .meq')}`, { what: 'its bars' });
    out.shotAlbum = await shot('album');
    await click('#mlist .mback');
    await shows('Night Nets');

    ctx.assert.equal(
      await ctx.evaluate(
        `document.activeElement.matches('.mgo') && document.activeElement.closest('.mrow').querySelector('.qt').textContent`,
      ),
      'Brackish',
      'back on the row it was opened from',
    );

    await click('#mlist .mback');
    await ctx.waitFor(`${find('#mlist .mfrom')}?.textContent === 'from Brackish'`, { what: 'Up next, from the album' });

    // a sign-in from before your library was asked for: the heart and the tab ask for another
    await click('#musicp .mtop .mheart');

    await ctx.waitFor(`${find('#mlist .mask b')}?.textContent === 'Spotify has to say yes once more'`, {
      what: 'the ask',
    });

    out.shotAsk = await shot('ask');
    spotify.grant = null;
    await ctx.evaluate('window.open = url => { window.__opened = url; }');
    await click('#mlist [data-m="signin"]');
    await signIn(await ctx.waitFor('window.__opened', { what: 'Spotify’s page' }));
    await shows('Liked songs');
    await shows('Lisbon at night');
    out.library = await ctx.evaluate(`[...document.querySelectorAll('#mlist li .qa')].map(el => el.textContent)`);

    // yours and the playlists, both in sight at its top
    out.top = await ctx.evaluate(
      `(() => { const box = ${find('#mlist')}.getBoundingClientRect(); return [...document.querySelectorAll('#mlist li')].filter(el => el.getBoundingClientRect().bottom <= box.bottom).map(el => el.querySelector('.qt').textContent); })()`,
    );

    ctx.assert.deepEqual(out.top, [
      'Liked songs',
      'Played lately',
      'Albums',
      'Friday deploys',
      'Deep work',
      'Lisbon at night',
    ]);

    out.shotLibrary = await shot('library');

    // the heart, now that it may
    await ctx.waitFor(`${find('#musicp .mtop .mheart')}.getAttribute('aria-pressed') === 'false'`, {
      what: 'not liked',
    });

    await click('#musicp .mtop .mheart');
    await ctx.waitFor(`${find('#musicp .mtop .mheart')}.getAttribute('aria-pressed') === 'true'`, { what: 'liked' });
    ctx.assert.equal(spotify.catalog.liked[0], 'spotify:track:track2');
    await ctx.waitFor(`${row('Liked songs')}.querySelector('.qa').textContent === '4'`, { what: 'counted' });

    // pressed, a playlist plays, where it is; so do Liked songs and what you played lately, by name
    await press('Friday deploys');
    await plays('Low Tide');
    ctx.assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'], { context_uri: 'spotify:playlist:friday' });
    await ctx.waitFor(`${row('Friday deploys')}.matches('.on')`, { what: 'it is what plays' });
    ctx.assert.equal(await ctx.evaluate(`!!${find('#mlist .mback')}`), false, 'not opened');
    out.shotPlaying = await shot('playing');
    await press('Liked songs');
    await plays('Kelp Forest');
    ctx.assert.equal(spotify.bodies['PUT /v1/me/player/play'].uris.length, 4);
    await ctx.waitFor(`${row('Liked songs')}.matches('.on')`, { what: 'Liked songs, playing' });
    await press('Played lately');
    await plays('Cold Water');
    await into('Albums');
    await ctx.waitFor(`${find('#mlist .mphd b')}?.textContent === 'Albums'`, { what: 'the albums, opened' });
    await shows('Night Nets');
    await press('Night Nets');
    await plays('Night Trawler');
    await click('#mlist .mback');
    await shows('Lisbon at night');

    // a playlist that is not yours: closed, and it plays; one of yours, from a song on
    await into('Lisbon at night');
    await ctx.waitFor(`${find('#mlist .msay')}?.textContent.includes('your own playlists only')`, { what: 'closed' });
    out.shotClosed = await shot('closed');
    await click('#mlist [data-m="playall"]');
    await plays('Day 1');
    await click('#mlist .mback');
    await shows('Deep work');
    await into('Deep work');
    await shows('Tide Table');
    await press('Tide Table');
    await plays('Tide Table');

    // Liked songs: no set of Spotify's, so by name, from the one clicked on
    await click('#mlist .mback');
    await into('Liked songs');
    await shows('Tidepool');
    await press('Tidepool');
    await plays('Tidepool');

    ctx.assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'].uris, [
      'spotify:track:track6',
      'spotify:track:track8',
      'spotify:track:track3',
    ]);

    // a long album, its next page read as the end comes into sight
    await tab('library');
    await into('Albums');
    await shows('The Long Logbook');
    await into('The Long Logbook');
    await shows('Day 50');
    ctx.assert.equal((await rows()).length, 50);
    await ctx.evaluate(`${find('#mlist')}.scrollTop = 1e6`);
    await shows('Day 60');
    ctx.assert.equal(await ctx.evaluate(`!!${find('#mlist .mnext')}`), false, 'no more to show');

    // Search: asked once the typing rests; + makes it next
    await tab('search');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.id`), 'mfindq', 'the keys in the box');
    const before = spotify.calls['GET /v1/search'] || 0;

    for (const words of ['t', 'ti', 'tid', 'tide']) await type('#mfindq', words);
    await shows('Riptide Lullaby');
    ctx.assert.equal(spotify.calls['GET /v1/search'], before + 1, 'one search for four letters');
    ctx.assert.equal(await ctx.evaluate(`${find('#mfindq')}.value`), 'tide');
    await press('Low Tide', '.madd');
    await ctx.waitFor(`${row('Low Tide')}.querySelector('.madd').classList.contains('ok')`, { what: 'the tick' });
    ctx.assert.equal(await text('#msaid'), 'Low Tide, added to the queue');
    ctx.assert.equal(spotify.queued[0].name, 'Low Tide');
    out.shotSearch = await shot('search');
    await tab('next');
    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Low Tide'`, { what: 'it is next' });
    await tab('search');
    ctx.assert.equal(await ctx.evaluate(`${find('#mfindq')}.value`), 'tide', 'the words are still there');
    await press('Tide Table');
    await plays('Tide Table');
    await tab('next');
    await ctx.waitFor(`${find('#mlist .mfrom')}?.textContent === 'from your search'`, { what: 'from your search' });
    await tab('search');
    await type('#mfindq', 'tidde poool');

    await ctx.waitFor(`${find('#mlist .mask b')}?.textContent === 'Nothing for “tidde poool”'`, {
      what: 'nothing found',
    });

    // a row's menu: by ···, and by a right-click; the card stays up under it
    await type('#mfindq', 'anchovies');
    await shows('Night Nets');
    await press('Harbour Lights', '.mmore');
    out.menu = await menu();

    ctx.assert.deepEqual(out.menu, [
      'Play now',
      'Add to the queue',
      'Save to Liked songs',
      'Go to the artist',
      'Go to the album',
      'Open in Spotify',
    ]);

    await ctx.settle();
    out.shotMenu = await ctx.shot('menu');
    await menuPress('Save to Liked songs');
    await waitFor(() => spotify.catalog.liked[0] === 'spotify:track:track5', { what: 'saved' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), false, 'the card stays up');

    await ctx.evaluate(
      `${row('Harbour Lights')}.querySelector('.mgo').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))`,
    );

    await menuPress('Go to the album');
    await ctx.waitFor(`${find('#mlist .mphd b')}?.textContent === 'Night Nets'`, { what: 'its album' });
    ctx.assert.equal(await text('#mlist .mback'), 'Search');
    await shows('Harbour Lights');
    await ctx.evaluate('window.__opened = null');
    await press('Harbour Lights', '.mmore');
    await menuPress('Open in Spotify');
    ctx.assert.equal(await ctx.evaluate('window.__opened'), 'https://open.spotify.com/track/track5');

    // the keys alone: ← back, → into one, ↓ from the box to the rows, ↑ back to it, the tabs
    await ctx.evaluate(`${find('#mlist .mrow .mgo')}.focus()`);
    await key('ArrowLeft');
    await shows('The Anchovies');
    await ctx.evaluate(`${row('The Anchovies')}.querySelector('.mgo').focus()`);
    await key('ArrowRight');
    await ctx.waitFor(`${find('#mlist .mphd b')}?.textContent === 'The Anchovies'`, { what: '→, into the artist' });
    await key('ArrowLeft');
    await shows('The Anchovies');
    await ctx.evaluate(`${find('#mfindq')}.focus()`);
    await key('ArrowDown');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.dataset.k`), '0');
    await key('ArrowDown');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.dataset.k`), '1');
    await key('ArrowUp');
    await key('ArrowUp');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.id`), 'mfindq');
    await key('ArrowUp');
    await key('ArrowRight');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.id`), 'mtab-library');

    // esc: the box first, then the card
    await tab('search');
    await key('Escape');

    ctx.assert.equal(
      await ctx.evaluate(`${find('#mfindq')}.value + ${find('#musicp')}.hidden`),
      'false',
      'emptied, still up',
    );

    await key('Escape');
    await ctx.waitFor(`${find('#musicp')}.hidden`, { what: 'put away' });

    // ⌥⌘L *: ⏎ before the answer is the answer's first
    const launch = async words => {
      await ctx.key('KeyL');
      await ctx.waitFor(`${find('#pick')}.open`, { what: 'the launcher' });
      await type('#pickq', words);
    };

    const picks = () => ctx.evaluate(`[...document.querySelectorAll('#picklist .pkrow .n')].map(el => el.textContent)`);

    await launch('* riptide');
    await key('Enter');
    await ctx.waitFor(`!${find('#pick')}.open`, { what: 'played, the launcher gone' });
    await ctx.waitFor(`${find('#sbMusic')}.textContent.includes('Riptide Lullaby')`, { what: 'the song found' });

    // ⌥⏎ adds, and it stays up; its rows have their covers
    await launch('*tide');
    await ctx.waitFor(`document.querySelectorAll('#picklist .pkrow.song').length === 4`, { what: 'its songs' });
    out.foot = await text('#pickfoot');
    await key('ArrowDown');
    await key('Enter', { altKey: true });
    await ctx.waitFor(`${find('#picklist .pkrow.sel .num')}.textContent.includes('queued')`, { what: 'queued' });
    ctx.assert.equal(spotify.queued.at(-1).name, 'Tide Table');
    await ctx.settle();

    await ctx.waitFor(`[...document.querySelectorAll('#picklist [data-art]')].every(el => el.querySelector('img'))`, {
      what: 'covers',
    });

    out.shotLaunch = await ctx.shot('launch');

    // → an artist, in the card, its search behind it
    await type('#pickq', '*percebes');

    await ctx.waitFor(
      `[...document.querySelectorAll('#picklist .pkrow .n')].some(el => el.textContent.startsWith('Os Percebes'))`,
      { what: 'two songs, the artist, an album' },
    );

    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowRight');

    await ctx.waitFor(`!${find('#pick')}.open && ${find('#mlist .mphd b')}?.textContent === 'Os Percebes'`, {
      what: 'the artist',
    });

    await click('#mlist .mback');
    await shows('Low Rocks');
    ctx.assert.equal(await ctx.evaluate(`${find('#mfindq')}.value`), 'percebes');
    await click('#sbMusic'); // no × since 2026-12-11: its segment again

    // no words: your playlists
    await launch('*');
    out.star = await picks();
    ctx.assert.match(out.star[0], /^Friday deploys/);
    await key('Enter');
    await ctx.waitFor(`${find('#sbMusic')}.textContent.includes('Low Tide')`, { what: 'the playlist, from its start' });

    // the card comes up on the tab it was left on; with nothing queued, on your library, and back once something is
    const on = () => ctx.evaluate(`${find('#musicp [role="tab"][aria-selected="true"]')}.textContent`);
    const close = () => click('#sbMusic');
    const comesUpOn = name => waitFor(async () => (await on()) === name, { what: `${name}, as it comes up` });

    await click('#sbMusic');
    await tab('next');
    await shows('Sardine Season');

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#musicp [role="tab"]')].map(el => el.textContent)`),
      ['Library', 'Up next', 'Search'],
    );

    // …each as wide as the next, the card as high on one as on another
    out.sizes = [];

    for (const name of ['library', 'search', 'next']) {
      await tab(name);
      await ctx.settle(); // the card rises as it comes up

      out.sizes.push(
        await ctx.evaluate(
          `[${find('#musicp')}, ...document.querySelectorAll('#musicp [role="tab"]')].map(el => { const at = el.getBoundingClientRect(); return [at.width, at.height, at.top].map(Math.round).join(); }).join(' ')`,
        ),
      );
    }

    ctx.assert.equal(new Set(out.sizes).size, 1, JSON.stringify(out.sizes));

    ctx.assert.equal(
      await ctx.evaluate(
        `new Set([...document.querySelectorAll('#musicp [role="tab"]')].map(el => Math.round(el.getBoundingClientRect().width))).size`,
      ),
      1,
      'the tabs alike',
    );

    await close();
    await click('#sbMusic');
    ctx.assert.equal(await on(), 'Up next');
    await close();
    spotify.bare = true;
    await click('#sbMusic');
    await comesUpOn('Library');
    await shows('Friday deploys');
    await tab('next');

    await ctx.waitFor(`${find('#mlist .msay')}?.textContent === 'Nothing queued'`, {
      what: 'picked by hand, it stays',
    });

    await close();
    await click('#sbMusic');
    ctx.assert.equal(await on(), 'Library', 'at once: it is known');
    await close();
    spotify.bare = false;
    await click('#sbMusic');
    await comesUpOn('Up next');
    await close();
    const player = spotify.player;

    spotify.player = null;
    await ctx.waitFor(`!${find('#sbMusic')}.textContent.includes('Low Tide')`, { what: 'nothing playing' });
    await click('#sbMusic');
    ctx.assert.equal(await on(), 'Library', 'nothing playing: the same');
    await close();
    spotify.player = player;
    await ctx.waitFor(`${find('#sbMusic')}.textContent.includes('Low Tide')`, { what: 'playing again' });

    // dark, and a low window: the rows give way
    await ctx.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await click('#sbMusic');
    await tab('library');
    await shows('Liked songs');
    out.shotDark = await shot('dark');

    await ctx.send('Emulation.setDeviceMetricsOverride', {
      width: 1000,
      height: 420,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await ctx.settle();

    out.low = await ctx.evaluate(
      `(() => { const card = ${find('#musicp')}.getBoundingClientRect(), list = ${find('#mlist')}.getBoundingClientRect(); return { top: Math.round(card.top), card: Math.round(card.height), list: Math.round(list.height), inside: list.bottom <= card.bottom }; })()`,
    );

    ctx.assert.ok(out.low.top >= 7 && out.low.inside && out.low.list > 60, JSON.stringify(out.low));
    out.shotLow = await ctx.shot('low');
  } finally {
    await spotify.close();
  }

  return out;
}
