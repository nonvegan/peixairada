// Your desk at the office, at its edges (2026-12-16). Eden is the fake (scripts/fakes/fakeeden.mjs): HQ with a desk of
// its 3rd floor on no plan, and Harbour with no plan at all. What this checks: a desk the map leaves out is listed under
// it, picked and booked from there, and is yours in words after; your own seat wears your face; Harbour's card has Not
// going on a day with no usual desk to offer; a desk order changed elsewhere while the keys are in Settings › Eden is
// drawn again by a press on the old one, which does nothing else; Book for me switched off elsewhere stays off when
// something else is set here; every day watched, the panel still has each Stop and the log within it.
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';

const HQ = {
  ...BIG_HQ,
  desks: BIG_HQ.desks.map(desk => (desk.id === 'desk-hq-13' ? { ...desk, x: null, y: null } : desk)),
};

const HARBOUR = {
  id: 'loc-harbour',
  name: 'Harbour',
  desks: [{ id: 'desk-hb-1', title: 'Desk A', floor: 'Ground' }],
};

const eden = await startFakeEden({
  offices: [HQ, HARBOUR],
  past: [
    { desk: 'Spot 3', date: '2026-11-02' },
    { desk: 'Spot 2', date: '2026-11-05' },
  ],
});

export const meta = { server: true, env: { EDEN_API: eden.url }, prefs: { edenUntil: '11:00' } };

export default async function (ctx) {
  const out = {};
  const key = `{ 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }`;

  const ask = (method, path, body) =>
    ctx.evaluate(
      `fetch('${path}', { method: '${method}', headers: ${key}${body ? `, body: ${JSON.stringify(JSON.stringify(body))}` : ''} }).then(r => r.json())`,
    );

  const press = selector => ctx.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const text = selector => ctx.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);

  const box = selector =>
    ctx.evaluate(
      `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 16 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
    );

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });
    await ask('PUT', '/api/eden/session', { cookie: eden.cookie });
    await ctx.waitFor(`!!document.querySelector('#sbDesk')`, { what: 'the desk on the bar' });

    // a desk on no plan: under the map, picked and booked from there
    await press('#sbDesk');
    await ctx.waitFor(`!!document.querySelector('#edenp .edunmapped .edchip')`, { what: 'the desks not on the map' });
    await press('#edenp .edunmapped [data-seat="desk-hq-13"]');

    ctx.assert.deepEqual(
      [
        await text('#edenp .edunmapped'),
        await text('#edenp .edsay'),
        await ctx.evaluate(`document.querySelector('#edenp .edunmapped .edchip').getAttribute('aria-pressed')`),
      ],
      ['Not on the mapSpot 13', 'Spot 13 · free · 3rd Floor', 'true'],
    );

    await ctx.settle();
    await ctx.shot('1-not-on-the-map', await box('#edenp'));
    await press('#edenp .edseat [data-book="desk-hq-13"]');
    await ctx.waitFor(`!!document.querySelector('#edenp .edcancel')`, { what: 'booked' });
    ctx.assert.equal(await text('#edenp .edsay'), 'Spot 13 · yours · 3rd Floor');

    // switched to one on the map: your face on it
    await press('#edenp .seat[data-seat="desk-hq-2"]');
    await press('#edenp [data-move]');
    await ctx.waitFor(`!!document.querySelector('#edenp .seat.me img')`, { what: 'your face on Spot 2' });
    ctx.assert.equal(eden.bookings.find(row => row.date > '2026-12' && !row.cancelled)?.deskId, 'desk-hq-2');
    const { days } = await ask('GET', '/api/eden');

    // Harbour: no plan, no usual desk there, and full — still yours to say you are not going
    for (const day of days) eden.taken[day.date] = ['desk-hb-1'];
    await ask('PUT', '/api/config', { edenSet: { office: 'Harbour' } });

    await ctx.waitFor(`/Nothing free that day/.test(document.querySelector('#edenp .edsel')?.textContent || '')`, {
      what: 'Harbour, full',
    });

    ctx.assert.equal(await text('#edenp .edpick [data-off="on"]'), 'Not going');
    await ctx.settle();
    await ctx.shot('2-full-no-map', await box('#edenp'));
    await ask('PUT', '/api/config', { edenSet: { office: null } });
    await ctx.waitFor(`!!document.querySelector('#edenp .edmap')`, { what: 'HQ again' });
    await press('#sbDesk');

    // the settings: the order changed elsewhere while the keys are in them
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);
    await ctx.waitFor(`document.querySelectorAll('#edenSet .edrank').length === 2`, { what: 'your usual desks' });
    await ctx.evaluate(`document.querySelector('#edenAutoOn').focus()`);
    await ask('PUT', '/api/config', { edenSet: { auto: { desks: ['desk-hq-7', 'desk-hq-8', 'desk-hq-9'] } } });

    await ctx.waitFor(
      `fetch('/api/eden', { headers: ${key} }).then(r => r.json()).then(e => e.auto.desks.length === 3)`,
      {
        what: 'another order',
      },
    );

    const ranks = `[...document.querySelectorAll('#edenSet .edrank > span')].map(el => el.textContent.split(' · ')[0])`;

    ctx.assert.equal((await ctx.evaluate(ranks)).length, 2, 'not drawn under the keys');
    await press('#edenSet [data-desk-del="desk-hq-3"]');

    await ctx.waitFor(`${ranks}.join() === 'Spot 7,Spot 8,Spot 9'`, { what: 'the order as it is now' });

    ctx.assert.deepEqual((await ask('GET', '/api/config')).eden.auto.desks, ['desk-hq-7', 'desk-hq-8', 'desk-hq-9']);

    // Book for me switched off elsewhere, then your reminder set here
    const whose = await ask('GET', '/api/eden');

    await ask('PUT', '/api/config', { edenSet: { auto: { on: true } }, who: whose.who, away: whose.auto.who });
    await ctx.waitFor(`document.querySelector('#edenAutoOn').checked`, { what: 'Book for me on' });
    await ask('PUT', '/api/config', { edenSet: { auto: { on: null } } });
    await press('#edenRemindOn');

    out.config = await ctx.waitFor(
      `fetch('/api/config', { headers: ${key} }).then(r => r.json()).then(c => c.eden.remind && c.eden)`,
      { what: 'the reminder set' },
    );

    ctx.assert.equal(out.config.auto.on, undefined, 'still off');
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // every day watched: the panel holds them all, and the log under them
    for (const { date } of days) eden.taken[date] = HQ.desks.map(desk => desk.id);
    const { who, auto, office, days: now } = await ask('GET', '/api/eden');

    for (const { date, mine } of now) {
      const what = mine ? { kind: 'better', id: mine.id, seat: mine.seat } : { kind: 'desk' };

      await ask('POST', '/api/eden', { who, away: auto.who, act: 'watch', date, on: true, office: office.id, ...what });
    }

    await press('#sbDesk');
    await ctx.waitFor(`!!document.querySelector('#edenp [data-edlog="open"]')`, { what: 'the card' });
    await press('#edenp [data-edlog="open"]');

    await ctx.waitFor(`document.querySelectorAll('#edenLog [data-watchoff]').length > 8`, { what: 'the days watched' });
    await ctx.settle();

    out.panel = await ctx.evaluate(`(() => {
      const dlg = document.querySelector('#edenDlg').getBoundingClientRect();
      const now = document.querySelector('#edenLog .ednow');

      now.scrollTop = now.scrollHeight;
      const last = [...now.querySelectorAll('[data-watchoff]')].at(-1).getBoundingClientRect();
      const under = [...document.querySelector('#edenLog').children].at(-1).getBoundingClientRect();

      return { last: last.bottom <= dlg.bottom, scrolls: now.scrollHeight > now.clientHeight, under: under.bottom <= dlg.bottom };
    })()`);

    ctx.assert.deepEqual(out.panel, { last: true, scrolls: true, under: true });
    await ctx.shot('3-many-watched', await box('#edenDlg'));
    ctx.assert.deepEqual(ctx.exceptions, [], 'no exceptions');
  } finally {
    await eden.close();
  }

  return out;
}
