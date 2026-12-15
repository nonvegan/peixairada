// Your desk through a restart (2026-12-10): the card open on a day you picked, its map and faces drawn, the server
// restarted under it — the card keeps its days, that day, its map and faces, and the bar its words, while the new
// server's first look at Eden (slowed) is still out; the look then comes in. Then a page loaded fresh off that new
// server, before its look: the bar says what it said, at once.
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';

const eden = await startFakeEden({
  offices: [BIG_HQ],
  past: [
    { desk: 'Spot 2', date: '2026-11-05' },
    { desk: 'Spot 2', date: '2026-11-06' },
  ],
});

export const meta = { server: true, env: { EDEN_API: eden.url } };

const SUMMARY = `fetch('/api/eden', { headers: { 'x-peix-key': window.PEIX_KEY } }).then(r => r.json())`;

// what the card and the bar show
const LOOK = `(() => {
  const card = document.querySelector('#edenp');
  return {
    bar: document.querySelector('#sbDesk')?.textContent.trim() ?? null,
    open: !!card && !card.hidden,
    days: card.querySelectorAll('.edday').length,
    day: card.querySelector('.edday[aria-pressed="true"]')?.dataset.date ?? null,
    seats: card.querySelectorAll('.edmap .seat').length,
    faces: card.querySelectorAll('.edmap .seat img').length,
  };
})()`;

export default async function (ctx) {
  const out = { through: [] };

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#edenCookie')`, { what: 'the Eden pane' });
    await ctx.fill('#edenCookie', `_eden_session_production=${eden.cookie}`);
    await ctx.evaluate(`document.querySelector('#edenSet [data-eden="save"]').click()`);
    await ctx.waitFor(`${SUMMARY}.then(e => e.at > 0 && !e.busy)`, { what: 'the first look' });
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // others on four desks every day: faces on the map
    const days = await ctx.evaluate(`${SUMMARY}.then(e => e.days.map(d => d.date))`);

    for (const date of days) eden.taken[date] = ['desk-hq-1', 'desk-hq-3', 'desk-hq-4', 'desk-hq-12'];

    await ctx.evaluate(
      `fetch('/api/eden', { method: 'POST', headers: { 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ act: 'look' }) })`,
    );

    await ctx.waitFor(`${SUMMARY}.then(e => e.days.every(d => Object.keys(d.taken || {}).length === 4))`, {
      what: 'the desks taken',
    });

    // the card on the second day, its map and faces in
    await ctx.evaluate(`document.querySelector('#sbDesk').click()`);
    await ctx.waitFor(`!!document.querySelector('#edenp .edmap')`, { what: 'the card' });
    await ctx.evaluate(`document.querySelectorAll('#edenp .edday')[1].click()`);
    await ctx.waitFor(`document.querySelectorAll('#edenp .edmap .seat img').length === 2`, { what: 'the faces' });
    out.before = await ctx.evaluate(LOOK);

    ctx.assert.deepEqual(
      { ...out.before, bar: undefined },
      { bar: undefined, open: true, days: days.length, day: days[1], seats: 10, faces: 2 },
    );

    // restarted, Eden slow to answer: the card as it was, all the way till the new server's look is in
    eden.slow(400);
    const asked = eden.calls.AvailableDesksQuery;
    const start = Date.now();

    await ctx.server.restart();

    while (
      eden.calls.AvailableDesksQuery < asked + days.length ||
      (await ctx.evaluate(`${SUMMARY}.then(e => e.busy)`))
    ) {
      out.through.push(await ctx.evaluate(LOOK));
      if (Date.now() - start > 20_000) throw new Error('the look after the restart never came in');
      await ctx.sleep(120);
    }

    out.through.push(await ctx.evaluate(LOOK));
    ctx.assert.ok(out.through.length > 5, 'watched through the look');

    ctx.assert.deepEqual(
      out.through.filter(look => JSON.stringify(look) !== JSON.stringify(out.before)),
      [],
      'the card and the bar unmoved through the restart',
    );

    // a page loaded fresh off a new server, before its first look: the bar's words at once
    await ctx.server.restart();
    await ctx.reload();
    out.fresh = await ctx.evaluate(`document.querySelector('#sbDesk')?.textContent.trim() ?? null`);
    ctx.assert.equal(out.fresh, out.before.bar, 'the bar from the look kept');
    ctx.assert.ok(await ctx.evaluate(`${SUMMARY}.then(e => e.busy || e.at > 0)`));
  } finally {
    eden.slow(0);
    await eden.close();
  }

  return out;
}
