// Music on the board (2026-12-06), against a fake Spotify (scripts/fakes/fakespotify.mjs). What this checks: with
// nothing set up the bar's note is quiet and its click is Settings › Music; the source, the app's ID and the sign-in
// there (the browser's hop done by hand, as a browser would), the callback server's mark on while it waits and off
// after; the segment left of the machine's meters, built from the parts ticked (the album image, the time, back · play
// · next on the bar, none the note alone); the player's card — what plays, its cover a blob: of the server's bytes, Up
// next, play · pause from the card and from ⌥⌘Q again, next, the devices —, esc putting it away; the track's progress, a
// line along the segment's foot, and *paused* in the artist's place; its four places (the bar's right and left, under the
// list, only when called) — under the list a small player with parts of its own: the cover, title, artist · album, the
// buttons, the volume and the seek bar moved from there, what is next, the parts unticked one by one, at the list's
// narrowest, its default and a wide width —; what a question does, set from the pane — reduce
// to 40 %; the switch off taking all of it away, ⌥⌘Q then Settings › Music on the switch, and on again bringing it
// back. The redirect URI the pane says is the server's, port and all.
import { createServer } from 'node:http';
import { waitFor } from '../../lib/testserver.mjs';
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();

// the sign-in's listener on a port of the scenario's, as an app is registered with one (2026-12-06)
const port = await new Promise(resolve => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const free = /** @type {import('node:net').AddressInfo} */ (probe.address()).port;

    probe.close(() => resolve(free));
  });
});

export const meta = {
  server: true,
  fixture: 'auto',
  env: {
    SPOTIFY_API: spotify.url,
    SPOTIFY_ACCOUNTS: spotify.url,
    SPOTIFY_REDIRECT_PORT: String(port),
    MUSIC_POLL_MS: '400',
  },
};

export default async function (ctx) {
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);

  const pick = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

  const config = async () => (await ctx.server.api('api/config')).body.music;

  try {
    // nothing set up: a quiet note on the bar's right, and its click is Settings › Music
    await ctx.waitFor(`!!${find('#sbRight #sbMusic.quiet')}`, { what: 'the quiet note' });
    out.quietTitle = await ctx.evaluate(`${find('#sbMusic')}.title`);
    await click('#sbMusic');
    await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: 'Settings › Music' });

    ctx.assert.equal(
      await ctx.evaluate(`${find('#musicIdRow')}.classList.contains('off')`),
      true,
      'no source: no ID yet',
    );

    ctx.assert.equal(
      await ctx.evaluate(`${find('#musicRedirect')}.textContent`),
      `http://127.0.0.1:${port}/callback`,
      'the redirect URI to register, with the port the server listens on',
    );

    // the source, the app's ID, the sign-in
    await pick('#musicSrc', 'spotify');
    await ctx.waitFor(`!${find('#musicIdRow')}.classList.contains('off')`, { what: 'the ID row' });
    ctx.assert.equal((await config())?.source, 'spotify');
    await pick('#musicId', spotify.clientId);
    await ctx.waitFor(`!${find('#musicSignRow')}.classList.contains('off')`, { what: 'the sign-in row' });
    await ctx.evaluate('window.open = url => { window.__opened = url; }');
    await click('#musicSign');
    const opened = await ctx.waitFor('window.__opened', { what: "Spotify's page asked for" });

    ctx.assert.equal(new URL(opened).searchParams.get('redirect_uri'), `http://127.0.0.1:${port}/callback`, 'as said');

    ctx.assert.match(await ctx.evaluate(`${find('#musicSignWord')}.textContent`), /Waiting/);
    await ctx.waitFor(`${find('#musicListen')}.dataset.state === 'on'`, { what: 'the callback server: on' });
    out.listenOn = await ctx.evaluate(`${find('#musicListen')}.textContent`);
    await ctx.settle();
    out.shotListening = await ctx.shot('listening', await rowClip(ctx, '#musicSignRow'));
    const page = await fetch(opened, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
    await ctx.waitFor(`${find('#musicSignWord')}.textContent === 'Signed in to Spotify'`, { what: 'signed in' });
    await ctx.waitFor(`${find('#musicListen')}.dataset.state === 'off'`, { what: 'the callback server: off again' });
    out.listenOff = await ctx.evaluate(`${find('#musicListen')}.textContent`);
    out.signSay = await ctx.evaluate(`${find('#musicSignSay')}.textContent`);
    await ctx.settle();
    out.shotSettings = await ctx.shot('settings');
    await ctx.evaluate(`${find('#settings')}.close()`);

    // what plays, on the bar
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, on the bar' });

    ctx.assert.equal(
      await ctx.evaluate(`!!${find('#sbMusic .meq:not(.still)')}`),
      true,
      'the bars move while it plays',
    );

    out.barText = await ctx.evaluate(`${find('#sbMusic')}.textContent`);

    // what it shows there as it comes: the bars, the album image, the title, the artist, the track's line, its time, its
    // controls
    ctx.assert.deepEqual(
      await ctx.evaluate(
        `['.meq', '.mcov', '.mt', '.mtm', '.mln', '.mwhere'].filter(sel => document.querySelector('#sbMusic ' + sel))`,
      ),
      ['.meq', '.mcov', '.mt', '.mtm', '.mln'],
    );

    ctx.assert.match(out.barText, /Low Tide.*The Anchovies/);

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#sbMusicCtl [data-m]')].map(el => el.dataset.m)`),
      ['prev', 'toggle', 'next'],
    );

    out.shotDefault = await ctx.shot('bar-default', await barClip(ctx));

    // the bar redrawn — every 3 s, by the CPU's number — makes the bars anew: they go on where they were, all on one clock
    await ctx.evaluate(`${find('#sbMusic .meq')}.dataset.old = '1'; ${find('#sbRight')}._drawn = null`);

    await ctx.waitFor(`!!${find('#sbMusic .meq:not([data-old])')}`, { what: 'the bar redrawn' });
    await ctx.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);

    out.barsFrom = await ctx.evaluate(
      `[...document.querySelectorAll('#sbMusic .meq i, #home .meq i')].map(bar => bar.getAnimations()[0]?.startTime)`,
    );

    ctx.assert.deepEqual(out.barsFrom, [0, 0, 0, 0, 0, 0], 'the bars never start over');

    // the track's progress, a line along its foot
    await setParts(ctx, ['bars', 'title', 'artist', 'progress']);
    await ctx.waitFor(`!!${find('#sbMusic .mln i')}?.style.transform`, { what: 'the line' });
    const lineAt = () => ctx.evaluate(`new DOMMatrix(getComputedStyle(${find('#sbMusic .mln i')}).transform).a`);

    out.line = await lineAt();
    ctx.assert.ok(out.line > 0 && out.line < 1, "the progress line at the track's place");
    spotify.player.progress_ms = 120_000; // the fake's track stands where it is put
    await waitFor(async () => (await lineAt()) > out.line * 2, { what: 'the line follows the track' });
    spotify.player.progress_ms = 30_000;

    // left of the machine's meters, on the bar's right
    out.order = await ctx.evaluate(
      `[...${find('#sbRight')}.children].map(el => el.id || (el.querySelector('.m') ? 'meters' : el.className))`,
    );

    ctx.assert.ok(
      out.order.indexOf('sbMusic') >= 0 && out.order.indexOf('sbMusic') < out.order.indexOf('meters'),
      'what plays, left of the meters',
    );

    // Home says it too, and is a way to the card
    await ctx.waitFor(`${find('#home [data-go="music"]')}?.textContent === 'Low Tide'`, { what: "Home's line" });
    const homeBars = `${find('#home .hday:has([data-go=music])')}.querySelector('.meq')`;

    out.homeBars = await ctx.evaluate(
      `(bars => ({ still: bars.classList.contains('still'), height: bars.getBoundingClientRect().height, runs: bars.firstElementChild.getAnimations().length }))(${homeBars})`,
    );

    ctx.assert.deepEqual(out.homeBars, { still: false, height: 11, runs: 1 }, 'the bars on Home, dancing');
    out.shotHome = await ctx.shot('home');
    await click('#home [data-go="music"]');
    await ctx.waitFor(`!${find('#musicp')}.hidden`, { what: 'the card from Home' });
    await ctx.sleep(50);
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), false, 'and it stays');
    await ctx.evaluate(`document.body.click()`);
    await ctx.waitFor(`${find('#musicp')}.hidden`, { what: 'put away' });

    // the card
    await click('#sbMusic');

    await ctx.waitFor(`!${find('#musicp')}.hidden && ${find('#musicp .mtt')}?.textContent === 'Low Tide'`, {
      what: 'the card',
    });

    await ctx.waitFor(`${find('#musicp .mcover img')}?.src.startsWith('blob:')`, { what: 'the cover' });
    await ctx.waitFor(`document.querySelectorAll('#mlist .mrow').length === 12`, { what: 'Up next' });
    out.next = await ctx.evaluate(`${find('#mlist .mrow .qt')}.textContent`);
    out.pos = await ctx.evaluate(`${find('#musicp .mpos')}.textContent`);
    await ctx.settle();
    out.shotCard = await ctx.shot('card');

    // play · pause from the card, then ⌥⌘Q again from it
    await click('#musicp [data-m="toggle"]');
    await ctx.waitFor(`!!${find('#sbMusic .meq.still')}`, { what: 'paused, the bars still' });
    await ctx.waitFor(`${homeBars}.classList.contains('still')`, { what: 'and on Home' });
    out.pausedText = await ctx.evaluate(`${find('#sbMusic')}.textContent`);
    ctx.assert.match(out.pausedText, /· paused$/, "paused, said in the artist's place");
    out.shotPaused = await ctx.shot('bar-paused', await barClip(ctx));
    ctx.assert.equal(spotify.player.is_playing, false);
    await ctx.key('KeyQ');
    await ctx.waitFor(`!!${find('#sbMusic .meq:not(.still)')}`, { what: '⌥⌘Q again: playing' });
    ctx.assert.equal(spotify.player.is_playing, true);
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), false, 'the card stays');

    // next: the card and Up next follow
    await click('#musicp [data-m="next"]');
    await ctx.waitFor(`${find('#musicp .mtt')}?.textContent === 'Sardine Season'`, { what: 'the next track' });
    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Kelp Forest'`, { what: 'Up next moved on' });

    // the devices
    await click('#musicp [data-m="devices"]');
    await ctx.waitFor(`document.querySelectorAll('#musicp .mdv').length === 2`, { what: 'the devices' });
    out.devices = await ctx.evaluate(`[...document.querySelectorAll('#musicp .mdv')].map(el => el.textContent)`);
    await ctx.settle();
    out.shotDevices = await ctx.shot('devices');
    await click('#musicp .mdv[data-id="dev-kitchen"]');

    await ctx.waitFor(`${find('#musicp .mon')}?.textContent === 'on Kitchen speaker'`, {
      what: 'on the kitchen speaker',
    });

    // esc puts it away
    await ctx.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`,
    );

    await ctx.waitFor(`${find('#musicp')}.hidden`, { what: 'esc closes the card' });

    // the parts: the album image added to the default
    await setParts(ctx, ['cover', 'bars', 'title', 'artist', 'progress']);
    await ctx.waitFor(`${find('#sbMusic img.mcov')}?.src.startsWith('blob:')`, { what: 'the album image' });
    out.coverText = await ctx.evaluate(`${find('#sbMusic')}.textContent`);
    out.shotCover = await ctx.shot('bar-cover', await barClip(ctx));

    // the time — a slot the tick fills —, where it plays, back · play · next
    await setParts(ctx, ['cover', 'bars', 'title', 'device', 'time', 'controls']);

    await ctx.waitFor(`/^\\d+:\\d\\d \\/ \\d+:\\d\\d$/.test(${find('#sbMusic .mtm')}?.textContent || '')`, {
      what: 'the time',
    });

    out.timeMarkup = await ctx.evaluate(`${find('#sbMusic .mtm')}.outerHTML`);
    out.where = await ctx.evaluate(`${find('#sbMusic .mwhere')}?.textContent ?? null`);

    // left to right: the bars, the cover, what plays, the controls
    out.across = await ctx.evaluate(
      `['#sbMusic .meq', '#sbMusic .mcov', '#sbMusic .mt', '#sbMusic .mtm', '#sbMusicCtl'].map(sel => Math.round(document.querySelector(sel).getBoundingClientRect().left))`,
    );

    ctx.assert.deepEqual(
      out.across,
      [...out.across].sort((one, two) => one - two),
      "the bars at the cover's left, the controls on the right",
    );

    ctx.assert.equal(
      await ctx.evaluate(
        `getComputedStyle(${find('#sbMusicCtl')}).borderLeftWidth + getComputedStyle(${find('#sbMusic')}).borderRightWidth`,
      ),
      '0px0px',
      'no line between what plays and the controls',
    );

    out.shotAll = await ctx.shot('bar-parts', await barClip(ctx));
    await click('#sbMusicCtl [data-m="toggle"]');
    await waitFor(() => !spotify.player.is_playing, { what: "paused from the bar's own button" });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), true, "the bar's buttons open no card");
    await click('#sbMusicCtl [data-m="toggle"]');
    await waitFor(() => spotify.player.is_playing, { what: 'playing again' });

    // none: the note alone, the title on hover
    await setParts(ctx, []);
    await ctx.waitFor(`!${find('#sbMusic .mt')} && !!${find('#sbMusic .mnote')}`, { what: 'none: the note alone' });
    ctx.assert.equal(await ctx.evaluate(`!!${find('#sbMusicCtl')}`), false, 'no buttons either');
    out.noteTitle = await ctx.evaluate(`${find('#sbMusic')}.title`);
    out.shotNote = await ctx.shot('bar-note', await barClip(ctx));
    await setParts(ctx, ['bars', 'title', 'artist']);
    out.shotBars = await ctx.shot('bar-bars', await barClip(ctx));

    // a narrow window: the words go, the bars — with none, the note — stay
    await ctx.send('Emulation.setDeviceMetricsOverride', {
      width: 860,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const seenIn = sel => ctx.evaluate(`!!${find(sel)}?.getClientRects().length`);

    ctx.assert.deepEqual([await seenIn('#sbMusic .mt'), await seenIn('#sbMusic .meq')], [false, true], 'narrow');
    await setParts(ctx, ['title']);
    ctx.assert.deepEqual([await seenIn('#sbMusic .mt'), await seenIn('#sbMusic .mnote')], [false, true], 'the note');
    await setParts(ctx, ['bars', 'title', 'artist']);
    out.shotNarrow = await ctx.shot('bar-narrow', await barClip(ctx));
    await ctx.send('Emulation.clearDeviceMetricsOverride');

    // its places: the bar's left, a strip under the list, only when called
    await pickPlace(ctx, 'left');
    await ctx.waitFor(`!!${find('#sbLeft #sbMusic')} && !${find('#sbRight #sbMusic')}`, { what: "the bar's left" });
    await pickPlace(ctx, 'list');
    await ctx.waitFor(`!${find('#mstrip')}.hidden && !${find('#sbMusic')}`, { what: 'the strip under the list' });

    out.stripRect = await ctx.evaluate(
      `(() => { const r = ${find('#mstrip')}.getBoundingClientRect(); const l = ${find('#slist')}.getBoundingClientRect(); return { top: r.top, height: r.height, listBottom: l.bottom }; })()`,
    );

    ctx.assert.ok(out.stripRect.top >= out.stripRect.listBottom - 1, 'under the list, not over it');
    // all of it there: what the bar has no room for too, the bar's own set left as it was
    await ctx.waitFor(`${find('#mstrip .mscov img')}?.src.startsWith('blob:')`, { what: 'the cover, under the list' });
    await ctx.waitFor(`${find('#mstrip .msnext b')}?.textContent === 'Kelp Forest'`, { what: 'what is next' });

    out.strip = await ctx.evaluate(
      `(() => { const at = sel => document.querySelector('#mstrip ' + sel)?.textContent; return { title: at('.mst b'), by: at('.msby'), pos: at('.mpos'), dur: at('.mdur'), where: at('.mwhere'), volume: document.querySelector('#mstrip [data-m="volume"]').value }; })()`,
    );

    ctx.assert.equal(out.strip.title, 'Sardine Season');
    ctx.assert.match(out.strip.by, /·/, 'the artist · the album');
    ctx.assert.match(out.strip.pos, /^\d+:\d\d$/);
    ctx.assert.equal(await ctx.evaluate(`document.querySelectorAll('#musicParts input:disabled').length`), 0);

    for (const [name, width] of [
      ['narrow', 300],
      ['wide', 620],
      ['', 380],
    ]) {
      await ctx.evaluate(`${find('#sessions')}.style.width = '${width}px'`);
      await ctx.settle();

      const over = await ctx.evaluate(
        `(() => { const strip = ${find('#mstrip')}; const box = strip.getBoundingClientRect(); return [...strip.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.right > box.right + 0.5 || r.left < box.left - 0.5); }).map(el => el.className || el.tagName); })()`,
      );

      ctx.assert.deepEqual(over, [], `nothing past its edges at ${width} px`);
      out[`shotStrip${name}`] = await ctx.shot(`strip${name && `-${name}`}`, await stripClip(ctx));
    }

    out.shotStripBoard = await ctx.shot('strip-board');
    await ctx.evaluate(`document.documentElement.dataset.theme = 'dark'`);
    await ctx.settle();
    out.shotStripDark = await ctx.shot('strip-dark', await stripClip(ctx));
    await ctx.evaluate(`document.documentElement.dataset.theme = 'light'`);

    // the seek bar and the volume, from there
    await pick('#mstrip [data-m="seek"]', '60000');
    await waitFor(() => spotify.player.progress_ms >= 60000, { what: 'sought from under the list' });
    await ctx.waitFor(`/^1:0\\d$/.test(${find('#mstrip .mpos')}.textContent)`, { what: 'and it says so' });
    await pick('#mstrip [data-m="volume"]', '25');

    await waitFor(() => spotify.devices.find(one => one.is_active).volume_percent === 25, {
      what: 'the volume from under the list',
    });

    // where it plays, pressed: the devices; this computer picked, it says so — here and on the bar, never nothing
    ctx.assert.equal(out.strip.where, 'Kitchen speaker');
    await click('#mstrip [data-m="where"]');
    await ctx.waitFor(`document.querySelectorAll('#musicp .mdv').length === 2`, { what: 'the devices, from there' });
    await click('#musicp .mdv[data-id="dev-here"]');
    await ctx.waitFor(`${find('#mstrip .mwhere')}?.textContent === 'This computer'`, { what: 'on this computer' });
    out.shotStripHere = await ctx.shot('strip-here', await stripClip(ctx));
    await ctx.evaluate(`document.body.click()`);
    await ctx.waitFor(`${find('#musicp')}.hidden`, { what: 'the card put away' });

    // its own parts, unticked: the cover gone, then all but the title's fallback
    await setParts(ctx, ['title', 'artist', 'progress', 'controls']);
    await ctx.waitFor(`!${find('#mstrip .mscov')} && !${find('#mstrip .msfoot')}`, { what: 'fewer parts' });
    out.shotStripFew = await ctx.shot('strip-few', await stripClip(ctx));
    await setParts(ctx, ['cover']);

    await ctx.waitFor(`${find('#mstrip')}.children.length === 1 && !!${find('#mstrip button.mscov')}`, {
      what: 'the cover alone, the button',
    });

    await setParts(ctx, []);
    await ctx.waitFor(`${find('#mstrip .mst b')}?.textContent === 'Sardine Season'`, { what: 'none: the title' });
    out.shotStripNone = await ctx.shot('strip-none', await stripClip(ctx));
    await setParts(ctx, 'cover bars title artist album device progress time controls modes volume next'.split(' '));

    ctx.assert.deepEqual(
      await ctx.evaluate(`window.peix.prefs().musicParts`),
      ['bars', 'title', 'artist'],
      "the bar's set is its own",
    );

    await click('#mstrip [data-m="toggle"]');

    await ctx.waitFor(`${find('#mstrip [data-m="toggle"]')}?.getAttribute('aria-label') === 'Play'`, {
      what: 'paused from the strip',
    });

    await click('#mstrip .msopen');
    await ctx.waitFor(`!${find('#musicp')}.hidden`, { what: 'the card from the strip' });
    await ctx.settle();
    out.shotStripCard = await ctx.shot('strip-card');

    // …with none of what is under the list already; one part of it unticked there, it is the card's; the list hidden, all
    const remote = () =>
      ctx.evaluate(
        `['.mcover', '[data-m="seek"]', ...['shuffle', 'prev', 'toggle', 'next', 'repeat', 'volume', 'devices'].map(what => '[data-m="' + what + '"]')].filter(sel => document.querySelector('#musicp ' + sel)).length`,
      );

    ctx.assert.equal(await remote(), 0, 'no control twice');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.id`), 'mtab-next', 'the keys on its tabs');
    ctx.assert.equal(await ctx.evaluate(`!!${find('#musicp .mheart')} && !!${find('#musicp .mar .mlk')}`), true);

    out.stripCard = await ctx.evaluate(
      `(() => { const card = ${find('#musicp')}.getBoundingClientRect(); return { card: Math.round(card.height), over: Math.round(card.bottom - ${find('#mstrip')}.getBoundingClientRect().top), list: ${find('#mlist')}.clientHeight, all: ${find('#mlist')}.scrollHeight }; })()`,
    );

    ctx.assert.ok(out.stripCard.over <= 0, 'over the player, not on it');
    ctx.assert.ok(out.stripCard.card < 400 && out.stripCard.all > out.stripCard.list, 'low, its rows by a scroll');
    await ctx.key('KeyB');
    await waitFor(async () => (await remote()) === 9, { what: 'the list hidden: the whole remote' });
    await ctx.key('KeyB');
    await waitFor(async () => (await remote()) === 0, { what: 'the list back' });
    await ctx.evaluate(`document.body.click()`);
    await ctx.waitFor(`${find('#musicp')}.hidden`, { what: 'a click elsewhere closes it' });
    await pickPlace(ctx, 'called');
    await ctx.waitFor(`${find('#mstrip')}.hidden && !${find('#sbMusic')}`, { what: 'nothing on screen' });
    await ctx.key('KeyQ');
    await ctx.waitFor(`!${find('#musicp')}.hidden`, { what: '⌥⌘Q calls it' });

    await ctx.sleep(300); // its rise

    out.calledAt = await ctx.evaluate(
      `(() => { const r = ${find('#musicp')}.getBoundingClientRect(); return { right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom) }; })()`,
    );

    await ctx.settle();
    ctx.assert.ok(out.calledAt.bottom > 26 && out.calledAt.right === 8, 'over the bar, at its right end');
    out.shotCalled = await ctx.shot('called');
    await ctx.evaluate(`document.documentElement.dataset.theme = 'dark'`);
    await ctx.settle();
    out.shotDark = await ctx.shot('called-dark');
    await ctx.evaluate(`document.documentElement.dataset.theme = 'light'`);
    await ctx.key('KeyQ');
    await waitFor(() => spotify.player.is_playing, { what: '⌥⌘Q again plays' });

    // a question, from the pane: the setup's — reduce to 40 %
    await ctx.evaluate(`document.body.click()`);
    await pickPlace(ctx, 'right');
    await ctx.cmd('Comma');
    await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: 'the settings, on Music' });
    const off = sel => ctx.evaluate(`${find(sel)}.classList.contains('off')`);

    ctx.assert.equal(await off('#musicLowerRow'), true, 'the percent: only with Reduce');
    ctx.assert.equal(await off('#musicResumeRow'), true, 'playing again: only with Full pause');
    await pick('#musicAsk', 'lower');
    await waitFor(async () => (await config())?.onAsk === 'lower', { what: 'what a question does, saved' });
    await ctx.waitFor(`!${find('#musicLowerRow')}.classList.contains('off')`, { what: 'the percent, open' });
    await pick('#musicLower', '40');
    await waitFor(async () => (await config())?.lowerTo === 40, { what: '40 %, saved' });
    await pick('#musicLower', '300');
    await waitFor(async () => (await config())?.lowerTo === 95, { what: 'clamped to 95' });
    await ctx.waitFor(`${find('#musicLower')}.value === '95'`, { what: '95 in the box' });
    await pick('#musicLower', '40');
    await waitFor(async () => (await config())?.lowerTo === 40, { what: '40 % again' });
    await ctx.evaluate(`${find('#musicLowerRow')}.scrollIntoView({ block: 'center' })`);
    await ctx.settle();
    out.shotAsk = await ctx.shot('ask-lower');
    await pick('#musicAsk', 'pause');
    await waitFor(async () => (await config())?.onAsk === 'pause', { what: 'full pause, saved' });
    await ctx.waitFor(`!${find('#musicResumeRow')}.classList.contains('off')`, { what: 'playing again, open' });
    ctx.assert.equal(await off('#musicLowerRow'), true, 'the percent shut again');
    await pick('#musicAsk', 'lower');
    await waitFor(async () => (await config())?.onAsk === 'lower', { what: 'reduce again' });
    out.ask = await config();

    // the switch off: nothing anywhere, ⌥⌘Q is the switch's row; the setup kept
    await ctx.evaluate(
      `(() => { const box = ${find('#musicOn')}; box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

    await waitFor(async () => (await config())?.off === true, { what: 'off, saved' });
    await ctx.waitFor(`!${find('#sbMusic')} && ${find('#mstrip')}.hidden`, { what: 'nothing on the bar' });
    out.offConfig = await config();
    await ctx.waitFor(`${find('#musicSrcRow')}.classList.contains('off')`, { what: 'the rows greyed' });

    out.offRows = await ctx.evaluate(
      `['#musicSrcRow', '#musicIdRow', '#musicSignRow', '#musicPlaceRow', '#musicPartsRow', '#musicAskRow'].map(sel => document.querySelector(sel).classList.contains('off'))`,
    );

    ctx.assert.equal(await ctx.evaluate(`${find('#musicListen')}.hidden`), true, 'no callback mark');
    await ctx.evaluate(`${find('#musicOnRow')}.scrollIntoView({ block: 'center' })`);
    await ctx.settle();
    out.shotOff = await ctx.shot('off-settings');
    await ctx.evaluate(`${find('#settings')}.close()`);
    await ctx.settle();
    await ctx.key('KeyQ');
    await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: '⌥⌘Q: Settings › Music' });
    await ctx.waitFor(`${find('#musicOnRow')}.classList.contains('sflash')`, { what: 'on the switch' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), true, 'no card');
    await ctx.evaluate(`${find('#settings')}.close()`);
    out.shotOffBar = await ctx.shot('off-bar', await barClip(ctx));

    // on again: the segment back, the setup as it was
    await ctx.evaluate(
      `(() => { const box = ${find('#musicOn')}; box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

    await waitFor(async () => (await config())?.off === undefined, { what: 'on, saved' });
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('·')`, { what: 'what plays, back on the bar' });
    await setParts(ctx, ['title', 'device']);
    await ctx.waitFor(`${find('#sbMusic .mwhere')}?.textContent === 'This computer'`, { what: 'where, on the bar' });
    out.shotBarHere = await ctx.shot('bar-here', await barClip(ctx));
    out.onConfig = await config();
    return out;
  } finally {
    await spotify.close();
  }
}

/** Settings › Music's look and place, by their selects (closed, the dialog's controls still answer). */
async function setIn(ctx, sel, value) {
  await ctx.evaluate(
    `(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );

  await ctx.settle();
}

const pickPlace = (ctx, value) => setIn(ctx, '#musicPlace', value);

/** Settings › Music's parts, ticked as listed (closed, the dialog's controls still answer). */
async function setParts(ctx, parts) {
  await ctx.evaluate(
    `(() => { const boxes = [...document.querySelectorAll('#musicParts input')]; for (const box of boxes) box.checked = ${JSON.stringify(parts)}.includes(box.dataset.part); boxes[0].dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );

  await ctx.settle();
}

/** A settings row, for a shot of it. */
async function rowClip(ctx, sel) {
  await ctx.evaluate(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`);
  await ctx.settle();

  return ctx.evaluate(
    `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 16, scale: 2 }; })()`,
  );
}

/** The list's foot, for a shot of the player there. */
async function stripClip(ctx) {
  await ctx.settle();

  return ctx.evaluate(
    `(() => { const r = document.querySelector('#mstrip').getBoundingClientRect(); return { x: 0, y: r.top - 60, width: r.right + 12, height: r.height + 92, scale: 2 }; })()`,
  );
}

/** The bar's right end, for a shot of the segment. */
async function barClip(ctx) {
  await ctx.settle();

  return ctx.evaluate(
    `(() => { const r = document.querySelector('#sbar').getBoundingClientRect(); return { x: Math.max(0, r.right - 700), y: r.top - 4, width: 700, height: r.height + 4, scale: 2 }; })()`,
  );
}
