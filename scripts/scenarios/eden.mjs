// Your desk at the office (2026-12-10). Eden is the fake (scripts/fakes/fakeeden.mjs): HQ with four desks on two floors,
// your bookings of Spot 3 and Spot 2 before, and Spot 3 taken by someone else on the next office day. What this checks:
// nothing on the bar before a session; Settings › Eden takes one pasted and says who Eden says you are; the bar then
// says the next office day has no desk, in amber; its card opens over it on that day, offers Spot 2 (yours, free), books
// it with a click and cancels it with another, as Eden is asked; a click elsewhere puts the card away; the reminder's
// switch lands in the setup.
import { startFakeEden } from '../fakes/fakeeden.mjs';

const eden = await startFakeEden({
  past: [
    { desk: 'Spot 3', date: '2026-11-02' },
    { desk: 'Spot 3', date: '2026-11-03' },
    { desk: 'Spot 3', date: '2026-11-04' },
    { desk: 'Spot 2', date: '2026-11-05' },
    { desk: 'Spot 2', date: '2026-11-06' },
  ],
});

export const meta = { server: true, env: { EDEN_API: eden.url } };

export default async function (ctx) {
  const out = {};

  const click = async selector => {
    const at = await ctx.evaluate(
      `(r => r && ({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }))(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`,
    );

    if (!at) throw new Error(`nothing to click at ${selector}`);

    for (const type of ['mousePressed', 'mouseReleased']) {
      await ctx.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', buttons: 1, clickCount: 1 });
    }
  };

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });

    ctx.assert.equal(
      await ctx.evaluate(`!!document.querySelector('#sbDesk')`),
      false,
      'no session, nothing on the bar',
    );

    // Settings › Eden: the session pasted, then who you are
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#edenCookie')`, { what: 'the Eden pane' });
    await ctx.fill('#edenCookie', `_eden_session_production=${eden.cookie}`);
    await ctx.evaluate(`document.querySelector('#edenSet [data-eden="save"]').click()`);

    await ctx.waitFor(`/Signed in as Me Myself/.test(document.querySelector('#edenSessionRow')?.textContent || '')`, {
      what: 'who Eden says you are',
    });

    out.usual = await ctx.evaluate(`document.querySelector('#edenSet .edus').textContent`);
    ctx.assert.match(out.usual, /Spot 3 3×.*Spot 2 2×/, 'your usual desks, most booked first');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#edenCookie').value`), '', 'the box empties');

    await ctx.shot(
      '1-settings',
      await ctx.evaluate(
        `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(document.querySelector('#settings').getBoundingClientRect())`,
      ),
    );

    // the next office day after today: Spot 3 taken there by someone else
    const days = await ctx.evaluate(
      `fetch('/api/eden', { headers: { 'x-peix-key': window.PEIX_KEY } }).then(r => r.json()).then(e => e.days.map(d => d.date))`,
    );

    const now = new Date(); // this process keeps the page's zone
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const next = days.find(date => date > today);

    eden.taken[next] = ['desk-hq-3'];
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    await ctx.evaluate(
      `fetch('/api/eden', { method: 'POST', headers: { 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ act: 'look' }) })`,
    );

    await ctx.waitFor(`/no desk · 3 left/.test(document.querySelector('#sbDesk')?.textContent || '')`, {
      what: 'the bar saying the next office day has no desk',
    });

    out.seg = await ctx.evaluate(
      `(s => ({ text: s.textContent, lacks: s.classList.contains('lacks'), color: getComputedStyle(s).color, amber: getComputedStyle(document.documentElement).getPropertyValue('--working-ink').trim() }))(document.querySelector('#sbDesk'))`,
    );

    ctx.assert.ok(out.seg.lacks, 'amber');

    // the card, on that day: Spot 2 offered — yours, free — and booked with a click
    await click('#sbDesk');

    await ctx.waitFor(`!document.querySelector('#edenp').hidden && !!document.querySelector('#edenp .eddays')`, {
      what: 'the card',
    });

    await ctx.settle();

    out.card = await ctx.evaluate(`({
      sel: document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date,
      line: document.querySelector('#edenp .edline').textContent,
      pick: document.querySelector('#edenp .edpick')?.textContent,
      chips: [...document.querySelectorAll('#edenp .edchip')].map(c => c.textContent),
      above: document.querySelector('#edenp').getBoundingClientRect().bottom <= document.querySelector('#sbar').getBoundingClientRect().top,
      days: document.querySelectorAll('#edenp .edday').length,
    })`);

    ctx.assert.deepEqual(
      [out.card.sel, out.card.days, out.card.above],
      [next, 5, true],
      'over the bar, on the day that wants a desk',
    );

    ctx.assert.match(out.card.pick, /^Book Spot 2one of yours, free · 2nd Floor$/);
    ctx.assert.deepEqual(out.card.chips, ['Spot 1', 'Spot 2', 'Spot 4']);

    await ctx.shot(
      '2-card',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    await click('#edenp .edpick .btn');

    await ctx.waitFor(`document.querySelector('#edenp .edmine b')?.textContent === 'Spot 2'`, {
      what: 'Spot 2 booked',
    });

    ctx.assert.deepEqual(
      [eden.made.length, eden.made[0].op, eden.made[0].input.title, eden.made[0].input.start_at_parts],
      [1, 'book', 'Spot 2 ', { date: next, time: '00:00' }],
      'booked as Eden’s client books a day ahead',
    );

    await ctx.settle();

    await ctx.shot(
      '3-booked',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    out.segBooked = await ctx.evaluate(`document.querySelector('#sbDesk')?.textContent || ''`);

    // the board's own dark, as the app has it
    await ctx.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await ctx.waitFor(`document.documentElement.dataset.theme === 'dark'`, { what: 'the dark theme' });
    await ctx.settle();

    await ctx.shot(
      '4-dark',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    await click('#edenp .edcancel');
    await ctx.waitFor(`!!document.querySelector('#edenp .edpick')`, { what: 'the booking cancelled' });
    ctx.assert.equal(eden.made.at(-1).op, 'cancel');

    // a click elsewhere puts it away
    await click('#sbRight .clock');
    await ctx.waitFor(`document.querySelector('#edenp').hidden`, { what: 'the card put away' });

    // the reminder's switch, into the setup
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings again' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);
    await ctx.evaluate(`document.querySelector('#edenRemindOn').click()`);

    await ctx.waitFor(
      `window.peix && document.querySelector('#edenRemind') && !document.querySelector('#edenRemind').disabled`,
      {
        what: 'the reminder on',
      },
    );

    out.config = await ctx.evaluate(
      `fetch('/api/config', { headers: { 'x-peix-key': window.PEIX_KEY } }).then(r => r.json()).then(c => c.eden)`,
    );

    ctx.assert.deepEqual(out.config, { remind: '17:00' });
    ctx.assert.deepEqual(ctx.exceptions, [], 'no exceptions');
  } finally {
    await eden.close();
  }

  return out;
}
