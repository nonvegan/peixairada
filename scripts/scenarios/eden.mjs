// Your desk at the office (2026-12-10). Eden is the fake (scripts/fakes/fakeeden.mjs): HQ with ten desks on its 2nd
// floor and four on its 3rd (BIG_HQ), each on its floor's plan, Spot 14 someone's for good; your bookings of Spot 3 and
// Spot 2 before; and on the next office day everyone in but at Spots 2, 12 and 13. What this checks: nothing on the bar
// before a session; Settings › Eden, its switch first, takes one pasted and says who Eden says you are; the bar then
// says the next office day has no desk, in amber; its card opens over it on today, then that day on the map: the 2nd
// floor's plan, a face at each desk taken (a picture, else initials), Spot 2 — yours, free — picked; larger and back;
// the pointer on a face names who sits there; the 3rd floor's tab, Spot 13 picked there and booked, as Eden is asked,
// your face on it then, and cancelled; Settings › Eden logged in (a green mark, Sign out in red); your floor picked
// there and the bar's words chosen, one by one; the card then on your floor, nothing of yours free there, and on
// another the day your desk is there; an office with no map is its desks as chips; a click elsewhere puts the card
// away; the reminder's switch lands in the setup.
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';

const HARBOUR = { id: 'loc-harbour', name: 'Harbour', desks: [{ id: 'desk-hb-1', title: 'Desk A', floor: 'Ground' }] };

const eden = await startFakeEden({
  offices: [BIG_HQ, HARBOUR],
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

    await ctx.waitFor(`/as Me Myself/.test(document.querySelector('#edenSessionRow')?.textContent || '')`, {
      what: 'who Eden says you are',
    });

    // logged in: a green mark, who as under it, Sign out in red, the box gone
    out.session = await ctx.evaluate(`({
      words: [...document.querySelectorAll('#edenSessionRow .sl > *')].map(el => el.textContent),
      mark: !!document.querySelector('#edenSessionRow .edmark'),
      out: document.querySelector('#edenSessionRow .btn.danger')?.textContent,
      box: !!document.querySelector('#edenCookie'),
    })`);

    ctx.assert.deepEqual(out.session, {
      words: ['Logged in', 'as Me Myself'],
      mark: true,
      out: 'Sign out',
      box: false,
    });

    out.usual = await ctx.evaluate(`document.querySelector('#edenSet .edus').textContent`);
    ctx.assert.match(out.usual, /Spot 3 · 2nd Floor 3×.*Spot 2 · 2nd Floor 2×/, 'your usual desks, most booked first');

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#edenSet .srow')].slice(0, 2).map(row => row.id)`),
      ['edenOnRow', 'edenSessionRow'],
      'the switch first, then the session',
    );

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

    eden.taken[next] = ['desk-hq-1', ...[3, 4, 5, 6, 7, 8, 9, 10, 11].map(at => `desk-hq-${at}`)];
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

    // the card opens on today (the first office day from today); then the next one, on the map: the 2nd floor, where
    // Spot 2 is — yours, free, picked
    await click('#sbDesk');

    await ctx.waitFor(`!document.querySelector('#edenp').hidden && !!document.querySelector('#edenp .edmap')`, {
      what: 'the card, its map',
    });

    out.opened = await ctx.evaluate(`document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date`);
    ctx.assert.equal(out.opened, days[0], 'on today');
    await click(`#edenp .edday[data-date="${next}"]`);

    await ctx.waitFor(`document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date === '${next}'`, {
      what: 'the next office day',
    });

    // the plan and the faces come from the server after the card: drawn once they are in
    await ctx.waitFor(
      `!!document.querySelector('#edenp .edplan') && document.querySelectorAll('#edenp .seat.who img').length === 6`,
      { what: 'the plan and the faces' },
    );

    await ctx.settle();

    const map = `({
      sel: document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date,
      line: document.querySelector('#edenp .edline').textContent,
      floors: [...document.querySelectorAll('#edenp .edfloors > span button')].map(b => [b.textContent, b.getAttribute('aria-pressed')]),
      seats: document.querySelectorAll('#edenp .edmap .seat').length,
      who: document.querySelectorAll('#edenp .seat.who').length,
      faces: document.querySelectorAll('#edenp .seat.who img').length,
      initials: [...document.querySelectorAll('#edenp .seat.who b')].map(b => b.textContent),
      free: [...document.querySelectorAll('#edenp .seat.free')].map(b => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]),
      say: document.querySelector('#edenp .edsay').textContent,
      act: document.querySelector('#edenp .edseat .btn')?.textContent,
      wide: document.querySelector('#edenp').getBoundingClientRect().width,
      above: document.querySelector('#edenp').getBoundingClientRect().bottom <= document.querySelector('#sbar').getBoundingClientRect().top,
      mask: getComputedStyle(document.querySelector('#edenp .edplan')).maskImage.slice(0, 9),
      days: document.querySelectorAll('#edenp .edday').length,
    })`;

    out.card = await ctx.evaluate(map);

    ctx.assert.deepEqual(
      [out.card.sel, out.card.days, out.card.above, out.card.wide],
      [next, 5, true, 500],
      'over the bar, on the day clicked',
    );

    ctx.assert.deepEqual(out.card.floors, [
      ['2nd Floor1 free', 'true'],
      ['3rd Floor2 free', 'false'],
    ]);

    ctx.assert.deepEqual(
      [out.card.seats, out.card.who, out.card.faces, out.card.initials],
      [10, 9, 6, ['LM', 'RL', 'TH']],
      'a face at each desk taken: a picture, else initials',
    );

    ctx.assert.deepEqual(out.card.free, [['Spot 2 · free · one of yours', 'true']]);
    ctx.assert.deepEqual([out.card.say, out.card.act], ['Spot 2 · free · one of yours', 'Book Spot 2']);
    ctx.assert.equal(out.card.mask, 'url("blob', 'the plan, painted in the ink through its mask');

    await ctx.shot(
      '2-card',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    // larger, and back: kept in the prefs
    await click('#edenp [data-big]');
    await ctx.waitFor(`document.querySelector('#edenp').classList.contains('big')`, { what: 'the larger map' });
    await ctx.settle();

    out.big = await ctx.evaluate(`({
      card: document.querySelector('#edenp').getBoundingClientRect().width,
      want: Math.min(940, innerWidth - 16),
      face: document.querySelector('#edenp .seat.who').getBoundingClientRect().width,
      kept: window.peix.prefs().edenBig,
    })`);

    ctx.assert.deepEqual(
      [out.big.card, out.big.face, out.big.kept],
      [out.big.want, 28, true],
      'the card as wide as it may be',
    );

    await click('#edenp [data-big]');
    await ctx.waitFor(`!document.querySelector('#edenp').classList.contains('big')`, { what: 'the map as it was' });
    await ctx.settle();

    // the pointer on a face: who sits there; off the map, the desk picked again
    const hover = async selector => {
      const at = await ctx.evaluate(
        `(r => ({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
      );

      await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    };

    await hover('#edenp .seat[data-seat="desk-hq-3"]');
    out.hovered = await ctx.evaluate(`document.querySelector('#edenp .edsay').textContent`);
    ctx.assert.equal(out.hovered, 'Spot 3 · Kim Poe');
    await hover('#edenp .edhd');

    ctx.assert.equal(
      await ctx.evaluate(`document.querySelector('#edenp .edsay').textContent`),
      'Spot 2 · free · one of yours',
    );

    // the 3rd floor: Spot 13 picked, and booked
    await click('#edenp .edfloors > span button:nth-child(2)');
    await ctx.waitFor(`document.querySelectorAll('#edenp .edmap .seat').length === 4`, { what: 'the 3rd floor' });

    out.third = await ctx.evaluate(`({
      own: document.querySelector('#edenp .seat.own')?.getAttribute('aria-label'),
      say: document.querySelector('#edenp .edsay').textContent,
    })`);

    ctx.assert.deepEqual(out.third, { own: "Spot 14 · Kim Poe's, assigned", say: 'Spot 2 · free · 2nd Floor' });

    await click('#edenp .seat[data-seat="desk-hq-13"]');

    await ctx.waitFor(`document.querySelector('#edenp .edseat .btn')?.textContent === 'Book Spot 13'`, {
      what: 'Spot 13 picked',
    });

    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#edenp .edsay').textContent`), 'Spot 13 · free');
    await click('#edenp .edseat .btn.go');

    await ctx.waitFor(`document.querySelector('#edenp .seat.me')?.dataset.seat === 'desk-hq-13'`, {
      what: 'Spot 13 booked: your face on it',
    });

    ctx.assert.deepEqual(
      [
        eden.made.length,
        eden.made[0].op,
        eden.made[0].input.location_id,
        eden.made[0].input.title,
        eden.made[0].input.start_at_parts,
      ],
      [1, 'book', 'desk-hq-13', 'Spot 13', { date: next, time: '00:00' }],
      'booked as Eden’s client books a day ahead',
    );

    await ctx.waitFor(`!!document.querySelector('#edenp .seat.me img')`, { what: 'your picture' });
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#edenp .edsay').textContent`), 'Spot 13 · yours');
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
    await click('#edenp .edfloors > span button:nth-child(1)');
    await ctx.settle();

    await ctx.shot(
      '4-dark',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    await click('#edenp .edcancel');

    await ctx.waitFor(`!document.querySelector('#edenp .seat.me') && !!document.querySelector('#edenp .btn.go')`, {
      what: 'the booking cancelled',
    });

    ctx.assert.equal(eden.made.at(-1).op, 'cancel');

    // your floor, and the bar's words: Settings › Eden
    await click('#sbRight .clock');
    await ctx.waitFor(`document.querySelector('#edenp').hidden`, { what: 'the card put away' });

    const bookNext = await ctx.evaluate(
      `fetch('/api/eden', { method: 'POST', headers: { 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ act: 'book', date: '${next}', desk: 'desk-hq-2' }) }).then(r => r.status)`,
    );

    ctx.assert.equal(bookNext, 200, 'Spot 2 yours on the next office day');

    await ctx.waitFor(`document.querySelector('#sbDesk')?.textContent === 'Tomorrow: Spot 2'`, {
      what: 'the bar on it',
    });

    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);

    const choose = (id, value) =>
      ctx.evaluate(
        `(field => { if (field.type === 'checkbox') field.checked = ${JSON.stringify(value)}; else field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#${id}'))`,
      );

    const bar = () =>
      ctx.evaluate(`({
        words: document.querySelector('#sbDesk span')?.textContent ?? null,
        amber: document.querySelector('#sbDesk').classList.contains('lacks'),
        now: document.querySelector('#edenSet .sgf .edbarnow')?.textContent ?? null,
      })`);

    out.floors = await ctx.evaluate(`[...document.querySelectorAll('#edenFloor option')].map(o => o.textContent)`);
    ctx.assert.deepEqual(out.floors, ['Your usual desk’s', '2nd Floor', '3rd Floor']);
    await choose('edenFloor', '3rd Floor');

    await ctx.waitFor(
      `fetch('/api/config', { headers: { 'x-peix-key': window.PEIX_KEY } }).then(r => r.json()).then(c => c.eden?.floor === '3rd Floor')`,
      { what: 'your floor in the setup' },
    );

    out.bar = [await bar()];
    await choose('eb-edenFloorOn', true);
    out.bar.push(await bar());
    await choose('eb-edenDay', 'never');
    out.bar.push(await bar());
    await choose('eb-edenWarn', false);
    out.bar.push(await bar());
    await choose('eb-edenShow', 'icon');
    out.bar.push(await bar());

    ctx.assert.deepEqual(out.bar, [
      { words: 'Tomorrow: Spot 2', amber: true, now: 'Tomorrow: Spot 2' }, // the day after it has none: a dot
      { words: 'Tomorrow: Spot 2 · 2nd Floor', amber: true, now: 'Tomorrow: Spot 2 · 2nd Floor' },
      { words: 'Spot 2 · 2nd Floor', amber: true, now: 'Spot 2 · 2nd Floor' },
      { words: 'Spot 2 · 2nd Floor', amber: false, now: 'Spot 2 · 2nd Floor' },
      { words: null, amber: false, now: null },
    ]);

    ctx.assert.deepEqual(
      await ctx.evaluate(
        `[document.querySelector('#eb-edenDay').disabled, document.querySelector('#edenSet .sgrp:last-child .sgf')?.textContent]`,
      ),
      [true, 'As it reads now: the icon alone.'],
      'the icon alone: the words’ choices off',
    );

    await ctx.shot(
      '5-bar-settings',
      await ctx.evaluate(
        `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(document.querySelector('#settings').getBoundingClientRect())`,
      ),
    );

    await choose('eb-edenShow', 'today');
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // the card on today: your floor, none of yours free there — nothing picked
    await click('#sbDesk');
    await ctx.waitFor(`!!document.querySelector('#edenp .edmap')`, { what: 'the card again' });

    const floorShown = () =>
      ctx.evaluate(`({
        floor: document.querySelector('#edenp .edfloors [aria-pressed="true"]')?.firstChild.textContent,
        say: document.querySelector('#edenp .edsay').textContent,
        book: !!document.querySelector('#edenp .btn.go'),
      })`);

    out.onFloor = [await floorShown()];
    await click(`#edenp .edday[data-date="${next}"]`);
    await ctx.waitFor(`!!document.querySelector('#edenp .seat.me')`, { what: 'the next day: your desk' });
    out.onFloor.push(await floorShown());

    ctx.assert.deepEqual(out.onFloor, [
      { floor: '3rd Floor', say: 'Pick a free desk', book: false },
      { floor: '2nd Floor', say: 'Spot 2 · yours', book: false }, // your desk elsewhere that day: its floor
    ]);

    await click('#edenp .edcancel');
    await ctx.waitFor(`!document.querySelector('#edenp .seat.me')`, { what: 'Spot 2 let go' });

    // an office with no map: its desks free, as chips; another office, no floor of yours
    await ctx.evaluate(
      `(s => { s.value = 'Harbour'; s.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#edenp [data-office]'))`,
    );

    await ctx.waitFor(`!document.querySelector('#edenp .edmap') && !!document.querySelector('#edenp .edchip')`, {
      what: 'Harbour, chips',
    });

    ctx.assert.deepEqual(
      [
        await ctx.evaluate(`document.querySelector('#edenp').getBoundingClientRect().width`),
        await ctx.evaluate(`[...document.querySelectorAll('#edenp .edchip')].map(c => c.textContent)`),
      ],
      [340, ['Desk A']],
    );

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

    ctx.assert.deepEqual(out.config, { office: 'Harbour', remind: '17:00' });
    ctx.assert.deepEqual(ctx.exceptions, [], 'no exceptions');
  } finally {
    await eden.close();
  }

  return out;
}
