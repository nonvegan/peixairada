// Your desk at the office (2026-12-10). Eden is the fake (scripts/fakes/fakeeden.mjs): HQ with ten desks on its 2nd
// floor and four on its 3rd (BIG_HQ), each on its floor's plan, Spot 14 someone's for good; your bookings of Spot 3 and
// Spot 2 before; and on the next office day everyone in but at Spots 2, 12 and 13. What this checks: nothing on the bar
// before a session; Settings › Eden, its switch first, takes one pasted and says who Eden says you are; the bar then
// says the next office day has no desk, in amber; its card opens over it on today, then that day on the map: the 2nd
// floor's plan, a face at each desk taken (a picture, else initials), Spot 2 — yours, free — picked; larger and back;
// the pointer on a face names who sits there; the 3rd floor's tab, Spot 13 picked there and booked, as Eden is asked,
// your face on it then; Spot 12 picked beside it, Keep, then Switch — the same booking moved, never cancelled; and
// cancelled — Cancel asked twice, the date on it and on Book; ← → walk the days; Settings ›
// Eden logged in (a green mark, Sign out in red); your floor picked there and what the bar shows, each part by its
// kind, then from a right-click on it; the card then on your floor, nothing of yours free there, and on another the day
// your desk is there; an office with no map is its desks as chips, one booked, then switched for the other; a click elsewhere puts the card away; the reminder's
// switch lands in the setup.
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';

const HARBOUR = {
  id: 'loc-harbour',
  name: 'Harbour',
  desks: [
    { id: 'desk-hb-1', title: 'Desk A', floor: 'Ground' },
    { id: 'desk-hb-2', title: 'Desk B', floor: 'Ground' },
  ],
};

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

// the scenario's noon is past 11:00: the bar and the card on the next office day, as on an evening (2026-12-11)
export const meta = { server: true, env: { EDEN_API: eden.url }, prefs: { edenUntil: '11:00' } };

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

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#edenSet .srow')].slice(0, 3).map(row => row.id)`),
      ['edenOnRow', 'edenSessionRow', 'edenOfficeRow'],
      'the switch first, then the session, then the office (2026-12-11: what the bar shows after it)',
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

    const dateOf = date =>
      new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

    const now = new Date(); // this process keeps the page's zone
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const next = days.find(date => date > today);

    const ahead = Math.round(
      (new Date(`${next}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000,
    );

    // the bar names it as the page does (edenDayName): a Friday's next office day is Mon, not Tomorrow
    const nextName =
      ahead === 1 ? 'Tomorrow' : new Date(`${next}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' });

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

    // the card opens on the day the bar is on — past 11:00, the next office day (2026-12-11) —, on the map: the 2nd
    // floor, where Spot 2 is — yours, free, picked
    await click('#sbDesk');

    await ctx.waitFor(`!document.querySelector('#edenp').hidden && !!document.querySelector('#edenp .edmap')`, {
      what: 'the card, its map',
    });

    out.opened = await ctx.evaluate(`document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date`);
    ctx.assert.equal(out.opened, next, 'on the day the bar is on');
    const at = days.indexOf(next);

    // → and ← walk the days
    const arrow = async key => {
      await ctx.evaluate(`document.querySelector('#edenp .edday[aria-pressed="true"]').focus()`);

      for (const type of ['keyDown', 'keyUp']) {
        await ctx.send('Input.dispatchKeyEvent', {
          type,
          key,
          code: key,
          windowsVirtualKeyCode: key === 'ArrowLeft' ? 37 : 39,
        });
      }

      return ctx.evaluate(`document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date`);
    };

    ctx.assert.deepEqual(
      [await arrow('ArrowRight'), await arrow('ArrowLeft')],
      [days[at + 1], next],
      'the arrows walk the days',
    );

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
      act: document.querySelector('#edenp .edseat .btn.go')?.textContent,
      going: document.querySelector('#edenp .edseat [data-off]')?.textContent,
      wide: document.querySelector('#edenp').getBoundingClientRect().width,
      above: document.querySelector('#edenp').getBoundingClientRect().bottom <= document.querySelector('#sbar').getBoundingClientRect().top,
      mask: getComputedStyle(document.querySelector('#edenp .edplan')).maskImage.slice(0, 9),
      days: document.querySelectorAll('#edenp .edday').length,
      dayNumber: document.querySelector('#edenp .edday[aria-pressed="true"] i b')?.textContent,
    })`;

    out.card = await ctx.evaluate(map);

    // every office day through Eden's window (the fake's 15 days): five to a view, the rest a scroll away
    ctx.assert.ok(days.length > 8, `the days through the window: ${days.length}`);

    out.strip = await ctx.evaluate(`(strip => ({
      shown: [...strip.children].filter(b => b.getBoundingClientRect().right <= strip.getBoundingClientRect().right + 1).length,
      more: strip.classList.contains('more'),
      scrolls: strip.scrollWidth > strip.clientWidth,
    }))(document.querySelector('#edenp .eddays'))`);

    ctx.assert.deepEqual(out.strip, { shown: 5, more: true, scrolls: true });

    ctx.assert.deepEqual(
      [out.card.sel, out.card.days, out.card.above, out.card.wide],
      [next, days.length, true, 500],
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

    ctx.assert.deepEqual(
      [out.card.say, out.card.act, out.card.going, out.card.dayNumber],
      ['Spot 2 · free · one of yours', `Book Spot 2 · ${dateOf(next)}`, 'Not going', dateOf(next).replace(/^\S+ /, '')],
      'the day booked on its button, Not going beside it, its date on its own',
    );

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

    await ctx.waitFor(
      `document.querySelector('#edenp .edseat .btn.go')?.textContent === 'Book Spot 13 · ${dateOf(next)}'`,
      {
        what: 'Spot 13 picked',
      },
    );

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

    // a desk of yours that day, and another picked: Keep or Switch, your seat pressed puts it back
    await click('#edenp .seat[data-seat="desk-hq-12"]');

    await ctx.waitFor(`!!document.querySelector('#edenp [data-move]')`, { what: 'Spot 12 picked beside yours' });

    out.picked = await ctx.evaluate(`({
      acts: [...document.querySelectorAll('#edenp .edseat .btn')].map(b => b.textContent),
      say: document.querySelector('#edenp .edsay').textContent,
      me: document.querySelector('#edenp .seat.me').getAttribute('aria-pressed'),
    })`);

    ctx.assert.deepEqual(out.picked, {
      acts: ['Not going', 'Keep', `Switch to Spot 12 · ${dateOf(next)}`], // one line
      say: 'Spot 12 · free',
      me: 'false',
    });

    await click('#edenp [data-keep]');
    await ctx.waitFor(`!!document.querySelector('#edenp .edcancel')`, { what: 'Spot 13 kept' });
    await click('#edenp .seat[data-seat="desk-hq-12"]');
    await ctx.waitFor(`!!document.querySelector('#edenp [data-move]')`, { what: 'Spot 12 picked again' });
    await ctx.settle();

    await ctx.shot(
      '3-switch',
      await ctx.evaluate(
        `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 46 }))(document.querySelector('#edenp').getBoundingClientRect())`,
      ),
    );

    const booking = eden.bookings.find(row => row.deskId === 'desk-hq-13' && !row.cancelled)?.id;

    await click('#edenp [data-move]');

    await ctx.waitFor(`document.querySelector('#edenp .seat.me')?.dataset.seat === 'desk-hq-12'`, {
      what: 'switched to Spot 12',
    });

    ctx.assert.deepEqual(
      eden.made.slice(1),
      [{ op: 'edit', input: { reservation_id: booking, location_id: 'desk-hq-12', title: 'Spot 12' } }],
      'the same booking moved: nothing cancelled, nothing booked again',
    );

    ctx.assert.deepEqual(
      await ctx.evaluate(
        `[document.querySelector('#edenp .edsay').textContent, document.querySelector('#edenp .seat[data-seat="desk-hq-13"]')?.classList.contains('free')]`,
      ),
      ['Spot 12 · yours', true],
      'yours now, Spot 13 free again',
    );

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

    // Cancel asks once more: the first press only says what it would let go
    ctx.assert.equal(
      await ctx.evaluate(`document.querySelector('#edenp .edcancel').textContent`),
      `Cancel · ${dateOf(next)}`,
    );

    await click('#edenp .edcancel');

    await ctx.waitFor(`document.querySelector('#edenp .edcancel')?.textContent === 'Let Spot 12 go?'`, {
      what: 'asked',
    });

    ctx.assert.equal(eden.made.at(-1).op, 'edit', 'nothing let go yet');
    await click('#edenp .edcancel');

    await ctx.waitFor(`!document.querySelector('#edenp .seat.me') && !!document.querySelector('#edenp .btn.go')`, {
      what: 'the booking cancelled',
    });

    ctx.assert.equal(eden.made.at(-1).op, 'cancel');

    // your floor, and the bar's words: Settings › Eden
    await click('#sbRight .clock');
    await ctx.waitFor(`document.querySelector('#edenp').hidden`, { what: 'the card put away' });

    const bookNext = await ctx.evaluate(
      `(async () => {
        const headers = { 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' };
        const said = await (await fetch('/api/eden', { headers })).json();
        const body = { who: said.who, away: said.auto.who, act: 'book', date: '${next}', desk: 'desk-hq-2' };

        return (await fetch('/api/eden', { method: 'POST', headers, body: JSON.stringify(body) })).status;
      })()`,
    );

    ctx.assert.equal(bookNext, 200, 'Spot 2 yours on the next office day');

    await ctx.waitFor(`document.querySelector('#sbDesk')?.textContent === '${nextName}: 2'`, {
      what: 'the bar on it',
    });

    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);

    const choose = (id, value) =>
      ctx.evaluate(
        `(field => { field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#${id}'))`,
      );

    // what the bar shows: each part by its kind — a choice of two, a pair of ticks, switches — and how it reads now
    const pressOn = selector => ctx.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

    const bar = () =>
      ctx.evaluate(`({
        words: document.querySelector('#sbDesk span')?.textContent ?? null,
        amber: document.querySelector('#sbDesk').classList.contains('lacks'),
      })`);

    out.controls = await ctx.evaluate(`({
      pairs: [...document.querySelectorAll('#edenSet .sseg[role="radiogroup"]:has([data-part])')].map(group => [...group.querySelectorAll('[role="radio"]')].map(radio => radio.textContent + (radio.getAttribute('aria-checked') === 'true' ? ' ●' : ''))),
      ticks: [...document.querySelectorAll('#edenSet .schecks label')].map(label => label.textContent.trim() + (label.querySelector('input').checked ? ' ✓' : '')),
      switches: ['#eb-edenLack', '#eb-edenLeft'].map(id => document.querySelector(id).checked),
    })`);

    ctx.assert.deepEqual(out.controls, {
      pairs: [['Your desk ●', 'The icon alone']],
      ticks: ['Its day ✓', 'Its floor'],
      switches: [true, true],
    });

    // which day (2026-12-11): today's, a desk or not, till the hour — 23:00 is today's still, amber with no desk
    if (days.includes(today)) {
      await choose('edenUntil', '23:00');

      await ctx.waitFor(`/^Today: no desk/.test(document.querySelector('#sbDesk')?.textContent || '')`, {
        what: 'the bar on today, till 23:00',
      });

      ctx.assert.ok(await ctx.evaluate(`document.querySelector('#sbDesk').classList.contains('lacks')`), 'amber');
      await choose('edenUntil', '11:00');

      await ctx.waitFor(`document.querySelector('#sbDesk')?.textContent === '${nextName}: 2'`, {
        what: 'the next office day again, past 11:00',
      });
    }

    out.floors = await ctx.evaluate(`[...document.querySelectorAll('#edenFloor option')].map(o => o.textContent)`);
    ctx.assert.deepEqual(out.floors, ['Your usual desk’s', '2nd Floor', '3rd Floor']);
    await choose('edenFloor', '3rd Floor');

    await ctx.waitFor(
      `fetch('/api/config', { headers: { 'x-peix-key': window.PEIX_KEY } }).then(r => r.json()).then(c => c.eden?.floor === '3rd Floor')`,
      { what: 'your floor in the setup' },
    );

    out.bar = [await bar()];

    for (const selector of [
      '#edenSet .schecks input[data-part="floor"]',
      '#edenSet .schecks input[data-part="day"]',
      '#eb-edenLack',
      '#edenSet [data-part="desk"][data-on="false"]',
      '#eb-edenLack',
    ]) {
      await pressOn(selector);
      out.bar.push(await bar());
    }

    ctx.assert.deepEqual(out.bar, [
      { words: `${nextName}: 2`, amber: true }, // the day after it has none: a dot
      { words: `${nextName}: 2 · 2F`, amber: true },
      { words: '2 · 2F', amber: true },
      { words: '2 · 2F', amber: false },
      { words: null, amber: false }, // the icon alone
      { words: null, amber: true }, // amber while a day has none
    ]);

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#edenSet .schecks input')].map(el => el.disabled)`),
      [true, true],
      'the icon alone: what with it, off',
    );

    ctx.assert.deepEqual(
      await ctx.evaluate(`window.peix.prefs().edenParts`),
      ['floor', 'lack', 'left'],
      'kept in the prefs',
    );

    await ctx.shot(
      '5-bar-settings',
      await ctx.evaluate(
        `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(document.querySelector('#settings').getBoundingClientRect())`,
      ),
    );

    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // from a right-click on it: the same parts, ticked as they are; one clicked
    await ctx.evaluate(
      `(el => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 })); })(document.querySelector('#sbDesk'))`,
    );

    out.menu = await ctx.evaluate(
      `[...document.querySelectorAll('#ctxm button')].map(b => [b.textContent, b.getAttribute('aria-checked')])`,
    );

    ctx.assert.deepEqual(out.menu, [
      ['Your desk', 'false'],
      ['The icon alone', 'true'],
      ['Its day', 'false'],
      ['Its floor', 'true'],
      ['Amber for a day without one', 'true'],
      ['How many are left', 'true'],
      ['Today’s till 11:00…', null],
      ['Eden settings…', null],
    ]);

    await ctx.evaluate(
      `[...document.querySelectorAll('#ctxm button')].find(b => b.textContent === 'Your desk').click()`,
    );

    await ctx.waitFor(`document.querySelector('#sbDesk span')?.textContent === '2 · 2F'`, {
      what: 'the desk back',
    });

    // the card on a day without your desk: your floor, none of yours free there — nothing picked
    await click('#sbDesk');
    await ctx.waitFor(`!!document.querySelector('#edenp .edmap')`, { what: 'the card again' });

    const floorShown = () =>
      ctx.evaluate(`({
        floor: document.querySelector('#edenp .edfloors [aria-pressed="true"]')?.firstChild.textContent,
        say: document.querySelector('#edenp .edsay').textContent,
        book: !!document.querySelector('#edenp .btn.go'),
      })`);

    // it opens on the next office day, yours there: another day first, nothing of yours
    const other = days.find(date => date !== next);

    await click(`#edenp .edday[data-date="${other}"]`);

    await ctx.waitFor(`!!document.querySelector('#edenp .edday[data-date="${other}"][aria-pressed="true"]')`, {
      what: 'another day',
    });

    await ctx.settle();
    out.onFloor = [await floorShown()];
    await click(`#edenp .edday[data-date="${next}"]`);
    await ctx.waitFor(`!!document.querySelector('#edenp .seat.me')`, { what: 'the next day: your desk' });
    out.onFloor.push(await floorShown());

    ctx.assert.deepEqual(out.onFloor, [
      { floor: '3rd Floor', say: 'Pick a free desk', book: false },
      { floor: '2nd Floor', say: 'Spot 2 · yours', book: false }, // your desk elsewhere that day: its floor
    ]);

    await click('#edenp .edcancel');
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
      [340, ['Desk A', 'Desk B']],
    );

    // booked from its chips, then switched for the other one free
    await click('#edenp .edchip[data-book="desk-hb-1"]');

    await ctx.waitFor(`document.querySelector('#edenp .edmine b')?.textContent === 'Desk A'`, {
      what: 'Desk A booked',
    });

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#edenp .edchip[data-move]')].map(c => c.textContent)`),
      ['Desk B'],
      'the desks free to switch to',
    );

    await click('#edenp .edchip[data-move="desk-hb-2"]');

    await ctx.waitFor(`document.querySelector('#edenp .edmine b')?.textContent === 'Desk B'`, {
      what: 'Desk B, switched',
    });

    ctx.assert.equal(eden.made.at(-1).op, 'edit');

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
