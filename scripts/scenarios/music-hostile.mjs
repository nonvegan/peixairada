// Names made to harm (2026-12-06, the review; server/music-said.mjs): songs, artists, albums, playlists, their owners and a
// device whose names are markup — tags, quotes that end an attribute, handlers —, a length and a volume that are markup
// too, a name that turns its line round, one that is no text at all, a file of one's own whose address is words. What this
// checks: in every place music shows — the bar, the player and its lists, a playlist opened, the menus, under the chat
// list, Home, the launcher, Settings — they are drawn as the letters they are: no element of theirs, no handler, nothing
// run, and nothing the page's policy had to stop (the runner fails on a violation).
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();
const { catalog } = spotify;
const TAG = '<img src=x class=evil onerror="window.evil=1"><script class=evil>window.evil=1</script>';
const OWNER = `Cod owner ${TAG}`;
const QUOTE = `" class="evil" autofocus onfocus="window.evil=1" data-m='close' x='`;

for (const id of Object.keys(catalog.named.artists)) catalog.named.artists[id] = `Cod ${id} ${QUOTE}`;
for (const album of Object.values(catalog.named.albums)) album.name = `Cod ${TAG}`;

for (const song of catalog.songs) {
  song.name = `Cod ${song.id} ${TAG}`;
  for (const artist of song.artists) artist.name = `Cod ${QUOTE}`;
}

Object.assign(catalog.songs[0], {
  name: `Cod \u202egnp.exe\n\x1b]0;evil\x07 ${TAG}`,
  duration_ms: `200000" class="evil" onfocus="window.evil=1" x="`,
});

catalog.songs[1].duration_ms = { evil: TAG };
catalog.songs[1].artists.push({ name: `Cod two ${TAG}`, uri: 'spotify:artist:brisa' }); // …two of them: a menu names each
Object.assign(catalog.lists.friday, { name: `Cod list ${TAG}` });
Object.assign(catalog.lists.deep, { name: `Cod deep ${QUOTE}` });
Object.assign(catalog.lists.lisbon, { name: `Cod theirs ${TAG}`, owner: `${QUOTE}${TAG}`, by: OWNER });

const file = {
  type: 'track',
  id: null,
  uri: `spotify:local:${QUOTE}:${TAG}:Cod+file:90`,
  name: `Cod file ${TAG}`,
  is_local: true,
  duration_ms: 90_000,
  artists: [{ name: `Cod ${QUOTE}`, uri: `javascript:window.evil=1//${QUOTE}` }],
  album: { name: `Cod ${TAG}`, uri: `"><img src=x class=evil>`, images: [] },
};

Object.assign(spotify.devices[0], { name: `Cod speaker ${TAG}`, type: QUOTE, volume_percent: 60 });
Object.assign(spotify.devices[1], { name: `Cod kitchen ${QUOTE}` });

export const meta = {
  server: true,
  fixture: 'auto',
  env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '400' },
};

export default async function (ctx) {
  const out = { looked: [] };
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);

  /** The words are there as letters, and nothing of them is an element or a handler, anywhere on the page. */
  const clean = async (where, box) => {
    const seen = await ctx.evaluate(`(() => {
      const bad = [...document.querySelectorAll('*')].filter(el =>
        el.classList.contains('evil') || el.getAttribute('src') === 'x' ||
        [...el.attributes].some(one => /^on/i.test(one.name) || /^\\s*javascript:/i.test(one.value)));
      return {
        evil: window.evil ?? null,
        bad: bad.map(el => el.outerHTML.slice(0, 160)),
        words: ${find(box)}?.textContent || '',
      };
    })()`);

    ctx.assert.equal(seen.evil, null, `${where}: something ran`);
    ctx.assert.deepEqual(seen.bad, [], `${where}: their markup is the page's`);
    ctx.assert.ok(seen.words.includes('Cod'), `${where}: ${seen.words.slice(0, 200)}`);
    ctx.assert.doesNotMatch(seen.words, /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|\[object/, where);
    out.looked.push(where);
  };

  const set = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${JSON.stringify(value)}; for (const kind of ['input', 'change']) el.dispatchEvent(new Event(kind, { bubbles: true })); })()`,
    );

  try {
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    const page = await fetch((await ctx.server.post('api/music/login', {})).body.url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Cod')`, { what: 'what plays' });

    await ctx.evaluate(
      `(() => { const boxes = [...document.querySelectorAll('#musicParts input')]; for (const box of boxes) box.checked = true; boxes[0].dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

    await ctx.waitFor(`!!${find('#sbMusic .mwhere')}`, { what: 'every part' });
    await clean('the bar', '#sbMusic');

    await ctx.waitFor(`document.body.textContent.includes('Music') && !!${find('[data-go="music"]')}`, {
      what: 'Home',
    });

    await clean('Home', '[data-go="music"]');

    // the player, Up next under it, the devices
    await click('#sbMusic');

    await ctx.waitFor(`${find('#musicp .mfrom')}?.textContent.includes('Cod list')`, {
      what: 'Up next, and from what',
    });

    await clean('the player', '#musicp .mnow');
    await clean('Up next', '#mlist');
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp [data-m="seek"]')}.max`), '0', 'a length that is none');
    await click('#musicp [data-m="devices"]');
    await ctx.waitFor(`document.querySelectorAll('#musicp .mdv').length === 2`, { what: 'the devices' });
    await clean('the devices', '#musicp .mdevs');
    await ctx.settle();
    out.shotCard = await ctx.shot('card');
    await click('#musicp [data-m="devices"]');

    // a song's menu
    await click('#mlist .mmore');
    await ctx.waitFor(`${find('#ctxm')}.open`, { what: 'the menu' });
    await clean('a song’s menu', '#ctxm');
    await ctx.evaluate(`${find('#ctxm')}.close()`);

    // a search: songs, artists, albums, playlists; an album opened
    await click('#mtab-search');
    await set('#mfindq', 'cod');
    await ctx.waitFor(`document.querySelectorAll('#mlist .mlab').length === 4`, { what: 'what was found' });
    await clean('a search', '#mlist');

    await ctx.evaluate(
      `[...document.querySelectorAll('#mlist .mrow')].find(el => /Album/.test(el.textContent)).querySelector('.minto').click()`,
    );

    await ctx.waitFor(`!!${find('#mlist .mphd .mgo')}`, { what: 'an album' });
    await clean('an album', '#mlist');

    // the library; a playlist of yours with a file of one's own in it, and another's
    catalog.lists.deep.songs.unshift(file);
    await click('#mtab-library');
    await ctx.waitFor(`document.querySelectorAll('#mlist .mthing').length === 6`, { what: 'the library' });
    await clean('the library', '#mlist');

    const line = () => ctx.evaluate(`[...document.querySelectorAll('#mlist .qa')].map(el => el.textContent)`);

    ctx.assert.ok((await line()).includes(`Playlist · ${OWNER}`), JSON.stringify(await line()));

    for (const name of ['Cod deep', 'Cod theirs']) {
      await ctx.evaluate(
        `[...document.querySelectorAll('#mlist .mrow')].find(el => el.textContent.includes(${JSON.stringify(name)})).querySelector('.minto').click()`,
      );

      await ctx.waitFor(`!!${find('#mlist .mphd .mgo')}`, { what: name });
      await clean(`${name}, opened`, '#mlist');
      if (name === 'Cod theirs') ctx.assert.ok((await line()).includes(`Playlist by ${OWNER}`), 'whose it is');
      await click('#mlist .mback');
    }

    await click('#sbMusic'); // no × since 2026-12-11: its segment again

    // the launcher
    await ctx.key('KeyL');
    await ctx.waitFor(`${find('#pick')}.open`, { what: 'the launcher' });
    await set('#pickq', '*cod');
    await ctx.waitFor(`document.querySelectorAll('#picklist .pkrow').length > 8`, { what: 'its rows' });
    await clean('the launcher', '#picklist');
    await set('#pickq', `*hake${TAG}`);
    await ctx.waitFor(`${find('#picklist')}.textContent.includes('nothing for')`, { what: 'none' });
    await ctx.evaluate(`${find('#pick')}.close()`);

    // under the list; a file of one's own playing: nothing of it to open, to like or to go to
    await set('#musicPlace', 'list');
    await ctx.waitFor(`${find('#mstrip .mswords')}?.textContent.includes('Cod')`, { what: 'under the list' });
    await clean('under the list', '#mstrip');
    Object.assign(spotify, { tracks: [file, ...spotify.tracks], index: 0 });
    await ctx.waitFor(`${find('#mstrip .mswords')}?.textContent.includes('Cod file')`, { what: 'the file, playing' });
    await clean('a file of one’s own', '#mstrip');
    await click('#mstrip .mswords');
    await ctx.waitFor(`${find('#musicp .mnow')}?.textContent.includes('Cod file')`, { what: 'in the player' });
    await clean('…in the player', '#musicp .mnow');
    await ctx.settle();
    out.shotFile = await ctx.shot('file');

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#musicp .mnow button')].map(el => el.dataset.m)`),
      [],
      'no link of its own making, no heart',
    );

    return out;
  } finally {
    await spotify.close();
  }
}
