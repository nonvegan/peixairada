// The player's card made taller or shorter (2026-12-07; js/music-library.js's mlowSize), against the fake Spotify. What this
// checks: its top edge dragged up, the rows have the room and the remote and the card's foot stay; let go over the board, it
// is no click elsewhere; every tab as high as the next; never past the window's top, nor under a row; a long list's next
// page read as more of it comes into sight; kept over a reload; a low window takes it from the rows and gives it back; the
// keys; a double-click, the card's own height again. Over the player under the list, the same.
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();

export const meta = {
  server: true,
  fixture: 'auto',
  env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '400' },
};

export default async function (ctx) {
  const out = {};
  const { assert } = ctx;
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const tab = name => click(`#musicp [data-m="tab"][data-id="${name}"]`);
  const pref = () => ctx.evaluate('window.peix.prefs().musicHeight');

  const row = title =>
    `[...document.querySelectorAll('#mlist li')].find(el => el.querySelector('.qt').textContent === ${JSON.stringify(title)})`;

  const shows = title => ctx.waitFor(`!!${row(title)}`, { what: `${title} in the list` });
  const press = (title, sel) => ctx.evaluate(`${row(title)}.querySelector(${JSON.stringify(sel)}).click()`);

  const look = () =>
    ctx.evaluate(
      `(() => { const at = sel => document.querySelector(sel).getBoundingClientRect(), card = at('#musicp'); return { top: Math.round(card.top), foot: Math.round(card.bottom), remote: Math.round(at('#musicp .mtop').height), rows: Math.round(at('#musicp .mlow').height) }; })()`,
    );

  const mouse = (type, left, top, more = {}) =>
    ctx.send('Input.dispatchMouseEvent', { type, x: left, y: top, ...more });

  /** The top edge dragged by `dy`, as a hand does. */
  const drag = async (dy, clickCount = 1) => {
    const { x, y } = await ctx.evaluate(
      `(at => ({ x: Math.round(at.left + 60), y: Math.round(at.top + 5) }))(${find('#musicp')}.getBoundingClientRect())`,
    );

    await mouse('mouseMoved', x, y);
    await mouse('mousePressed', x, y, { button: 'left', clickCount });

    for (let step = 1; dy && step <= 5; step++) {
      await mouse('mouseMoved', x, y + (dy * step) / 5, { button: 'left', buttons: 1 });
    }

    await mouse('mouseReleased', x, y + dy, { button: 'left', clickCount });
    await ctx.settle();
  };

  const opened = async () => {
    await click('#sbMusic');
    await ctx.waitFor(`!${find('#musicp .mlow')}.hidden`, { what: 'the card' });
    await ctx.settle();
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
    await opened();
    await shows('Sardine Season');

    // up: the rows' alone, the card where it stood
    const own = await look();

    assert.equal(own.rows, 262);
    assert.equal(await ctx.evaluate(`getComputedStyle(${find('#musicp .msize')}).cursor`), 'ns-resize');
    await drag(-120);
    const tall = (out.tall = await look());

    assert.deepEqual(tall, { ...own, top: own.top - 120, rows: 382 });
    assert.equal(await pref(), 382);
    assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), false, 'let go, it stays up');

    for (const name of ['library', 'search', 'next']) {
      await tab(name);
      assert.deepEqual(await look(), tall, `${name}, as high`);
    }

    out.shotTall = await ctx.shot('tall');

    // a press that moves nothing is nothing; far up, the window's top; far down, a row
    await drag(0);
    assert.equal(await pref(), 382);
    await drag(-2000);
    const most = (out.most = await look());

    assert.ok(most.top >= 8 && most.top <= 9, JSON.stringify(most));
    assert.deepEqual([most.foot, most.remote, await pref()], [own.foot, own.remote, most.rows]);
    await drag(2000);
    assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), false, 'let go under it, it stays up');
    const least = (out.least = await look());

    assert.deepEqual(least, { ...own, top: own.top + 262 - 128, rows: 128 });
    await tab('search');

    assert.ok((await ctx.evaluate(`${find('#mlist')}.clientHeight`)) >= 42, 'a row, under the search box too');

    out.shotLeast = await ctx.shot('least');

    // a long list: its end comes into sight by the drag alone
    await tab('library');
    await shows('Albums');
    await press('Albums', 'button.minto');
    await shows('The Long Logbook');
    await press('The Long Logbook', 'button.minto');
    await shows('Day 50');

    await ctx.evaluate(
      `(list => { list.scrollTop = list.scrollHeight - list.clientHeight - 300; })(${find('#mlist')})`,
    );

    await ctx.settle();
    assert.equal(await ctx.evaluate(`!!${row('Day 60')}`), false, 'not yet');
    await drag(-100);
    await shows('Day 60');

    // kept; a low window takes it from the rows, and gives it back
    await ctx.reload();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, again' });
    await opened();
    assert.equal((await look()).rows, 228);
    await drag(-150);
    const size = await ctx.evaluate('({ width: innerWidth, height: innerHeight })');

    await ctx.send('Emulation.setDeviceMetricsOverride', { ...size, height: 420, deviceScaleFactor: 1, mobile: false });
    await ctx.waitFor('innerHeight === 420', { what: 'a low window' });
    await ctx.settle();
    out.low = await look();
    assert.ok(out.low.top >= 7 && out.low.rows < 378 && out.low.remote === own.remote, JSON.stringify(out.low));
    assert.equal(await pref(), 378, 'what you dragged is kept');
    await ctx.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
    await ctx.waitFor(`innerHeight === ${size.height}`, { what: 'the window as it was' });
    await ctx.settle();
    assert.equal((await look()).rows, 378);

    // the keys: a row a press, said
    await ctx.evaluate(`${find('#musicp .msize')}.focus()`);

    const key = code =>
      ctx.evaluate(
        `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(code)}, bubbles: true, cancelable: true }))`,
      );

    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowUp');
    assert.equal((await look()).rows, 336);

    assert.deepEqual(
      await ctx.evaluate(`(el => [document.activeElement === el, el.ariaValueNow])(${find('#musicp .msize')})`),
      [true, '336'],
    );

    // twice: its own again
    await drag(0);
    await drag(0, 2);
    assert.deepEqual([await look(), await pref()], [own, null]);

    // over the player under the list, where the card has less of the remote
    await click('#sbMusic'); // no × since 2026-12-11: its segment again

    await ctx.evaluate(
      `(el => { el.value = 'list'; el.dispatchEvent(new Event('change', { bubbles: true })); })(${find('#musicPlace')})`,
    );

    await ctx.waitFor(`!!${find('#mstrip .msopen')}`, { what: 'the player under the list' });
    await click('#mstrip .msopen');
    await ctx.waitFor(`!${find('#musicp .mlow')}.hidden`, { what: 'the card over it' });
    await ctx.settle();
    const over = await look();

    await drag(-90);
    out.over = await look();
    assert.deepEqual(out.over, { ...over, top: over.top - 90, rows: 352 });
    out.shotOver = await ctx.shot('over');
  } finally {
    await spotify.close();
  }

  return out;
}
