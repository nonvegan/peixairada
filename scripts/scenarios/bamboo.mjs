// Your days off (2026-12-15): BambooHR on the bar, its card, its settings, and the desk's card knowing a day off. Both
// services are fakes (scripts/fakes/fakebamboo.mjs, fakeeden.mjs). What this checks: the session pasted in Settings ›
// BambooHR, one refused said so; the bar and the card's answer — how much is left, when you are next off; a request
// opened; Plan days off: two presses for a range, weekends and a holiday left out, a clash, a half day, more than there
// is, the keys; asking off at first, then on: sent, waiting, cancelled with a second press; approved, its desks on the
// desk's card — all let go but one kept; "I'm coming in"; the vacation cancelled, a desk found again.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';
import { startFakeBamboo } from '../fakes/fakebamboo.mjs';

const two = number => String(number).padStart(2, '0');
const keyOf = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** The Monday `weeks` after this week's, and the days from it. */
const monday = weeks => {
  const date = new Date();

  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + weeks * 7);
  return date;
};

const dayOf = (weeks, day) => {
  const date = monday(weeks);

  date.setDate(date.getDate() + day);
  return keyOf(date);
};

const [mon, tue, wed, thu, fri] = [0, 1, 2, 3, 4].map(day => dayOf(1, day)); // next week: where days are asked for
const later = [dayOf(2, 0), dayOf(2, 2)]; // off already, approved
// all of it this year, or the balance is another: next year's days are not taken off this one's (its own test)
const oneYear = later[1].slice(0, 4) === keyOf(new Date()).slice(0, 4);
const holiday = dayOf(1, 4);

const eden = await startFakeEden({
  offices: [BIG_HQ],
  past: [mon, tue, wed, thu].map(date => ({ desk: 'Spot 3', date })),
});

const bamboo = await startFakeBamboo({
  kinds: [
    { id: '78', name: 'Vacation', units: 'days', balance: 8, policy: 'manual' },
    { id: '79', name: 'Sick', units: 'hours', balance: 0, policy: 'discretionary' },
    {
      id: '80',
      name: 'Leave for a member of the family in need of care, with a doctor’s note, up to fifteen days a year',
      units: 'days',
      balance: 0,
      policy: 'discretionary',
    },
    { id: '81', name: 'Moving house', units: 'days', balance: 0, policy: 'discretionary' },
  ],
  requests: [{ start: later[0], end: later[1], status: 'approved' }],
  holidays: [
    { start: holiday, name: 'PT - Founders’ Day' },
    { start: holiday, name: 'Germany - Founders’ Day' },
    { start: thu, name: 'HUN - The day before Founders’ Day' }, // another country's: a working day here
  ],
  out: [
    { name: 'Ada Quill', start: mon, end: thu },
    { name: 'Ada Quill', start: holiday, end: holiday },
    ...Array.from({ length: 40 }, (_, at) => ({ name: `Colleague Number ${at + 1}`, start: mon, end: fri })),
  ],
});

export const meta = {
  server: true,
  env: { EDEN_API: eden.url, BAMBOO_API: bamboo.url },
  prefs: { edenUntil: '11:00' },
};

export default async function (ctx) {
  const out = {};
  const key = `{ 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }`;

  const text = selector =>
    ctx.evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText.trim() ?? null`);

  const click = selector => ctx.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

  const card = (words, what) =>
    ctx.waitFor(`document.querySelector('#bamboop').innerText.includes(${JSON.stringify(words)})`, {
      what: what || words,
    });

  const desk = (words, what) =>
    ctx.waitFor(`document.querySelector('#edenp').innerText.includes(${JSON.stringify(words)})`, {
      what: what || words,
    });

  const esc = () =>
    ctx.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`,
    );

  const day = date => `#bamboop [data-day="${date}"]`;

  /** The calendar on a date's month: it opens on this one, and next week may be in the next. */
  const turnTo = async date => {
    const ahead = `document.querySelector(${JSON.stringify(day(date))})`;

    for (let month = 0; month < 3 && !(await ctx.evaluate(`!!${ahead}`)); month++) {
      await click('#bamboop [data-month="1"]');
    }
  };

  const shot = async (name, selector) => {
    await ctx.settle();

    await ctx.shot(
      name,
      await ctx.evaluate(
        `(r => ({ x: Math.max(0, r.left - 10), y: Math.max(0, r.top - 10), width: r.width + 20, height: r.height + 46 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
      ),
    );
  };

  const look = path =>
    ctx.evaluate(
      `fetch('/api/${path}', { method: 'POST', headers: ${key}, body: JSON.stringify({ act: 'look' }) }).then(r => r.status)`,
    );

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });

    await ctx.evaluate(
      `fetch('/api/eden/session', { method: 'PUT', headers: ${key}, body: JSON.stringify({ cookie: ${JSON.stringify(eden.cookie)} }) })`,
    );

    await ctx.waitFor(`!!document.querySelector('#sbDesk')`, { what: 'the desk on the bar' });

    // Settings › BambooHR: a session refused, then one that works
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await click('#settings .stabs [data-tab="bamboo"]');
    await ctx.waitFor(`!!document.querySelector('#bambooCookie')`, { what: 'the session box' });
    await shot('1-settings-empty', '#spBamboo');

    const paste = value =>
      ctx.evaluate(
        `(() => { document.querySelector('#bambooCompany').value = 'acme'; document.querySelector('#bambooCookie').value = ${JSON.stringify(value)}; document.querySelector('[data-bamboo="save"]').click(); })()`,
      );

    await paste('b'.repeat(40));

    await ctx.waitFor(`/signed the board out/.test(document.querySelector('#bambooSet').innerText)`, {
      what: 'refused',
    });

    ctx.assert.equal(await text('#sbBamboo'), 'BambooHR: sign in');
    await paste(bamboo.cookie);
    await ctx.waitFor(`/as Max/.test(document.querySelector('#bambooSessionRow').innerText)`, { what: 'connected' });
    // one kind counts down: the others, with nothing to show, are no choice
    ctx.assert.equal(await ctx.evaluate(`!!document.querySelector('#bambooKind')`), false);
    ctx.assert.match(await text('#bambooSessionRow'), /Connected\s+as Max · acme\.bamboohr\.com/);
    await shot('2-settings', '#settings');
    await ctx.evaluate(`document.querySelector('#bambooAskRow').scrollIntoView({ block: 'end' })`);
    await shot('2-settings-end', '#settings');

    // letting desks go by itself is asked about before it is kept
    await click('#bambooSet [data-desks="go"]');
    await ctx.waitFor(`!!document.querySelector('#bambooGoRow')`, { what: 'sure?' });

    ctx.assert.equal(
      await ctx.evaluate(`fetch('/api/bamboo', { headers: ${key} }).then(r => r.json()).then(said => said.desks)`),
      'ask',
    );

    await shot('2-settings-go', '#settings');
    await click('#bambooSet [data-go="no"]');
    await ctx.waitFor(`!document.querySelector('#bambooGoRow')`, { what: 'asking still' });
    ctx.assert.equal(await text('#bambooSet [data-desks][aria-checked="true"]'), 'Ask me');

    // said yes to: kept, for whom the page shows; and taken back
    const rule = `fetch('/api/config', { headers: ${key} }).then(r => r.json()).then(said => said.bamboo?.desks || 'ask')`;

    // the question up, the keys in it, and BambooHR is another employee's by then: asked from the start
    await click('#bambooSet [data-desks="go"]');
    await ctx.waitFor(`!!document.querySelector('#bambooGoRow')`, { what: 'sure, of one' });
    bamboo.id = '8';
    await look('bamboo');
    await ctx.waitFor(`!document.querySelector('#bambooGoRow')`, { what: 'not of the other' });

    // Eden's side says whose before BambooHR's own does: not to be said yes to while the two differ
    bamboo.id = '7';
    const types = bamboo.hold('/meta/time_off/types');
    const looking = look('bamboo');
    const go = `document.querySelector('#bambooSet [data-desks="go"]')`;

    // recorded, not looked for: the server's clock says it again within the second here
    await ctx.evaluate(`(box => {
      window.goWasOff = false;
      new MutationObserver(() => (window.goWasOff ||= !!${go}?.disabled)).observe(box, { childList: true, subtree: true });
    })(document.querySelector('#bambooSet'))`);

    await types.reached;
    await look('eden');
    await ctx.waitFor('window.goWasOff', { what: 'not while they differ' });
    types.go();
    await looking;
    await ctx.waitFor(`!${go}.disabled`, { what: 'the same one on both' });
    await click('#bambooSet [data-desks="go"]');
    await ctx.waitFor(`!!document.querySelector('#bambooGoRow')`, { what: 'sure, again?' });
    await click('#bambooSet [data-go="yes"]');
    await ctx.waitFor(`${rule}.then(desks => desks === 'go')`, { what: 'let go by itself' });
    await ctx.waitFor(`!document.querySelector('#bambooGoRow')`, { what: 'the question gone' });
    ctx.assert.equal(await text('#bambooSet [data-desks][aria-checked="true"]'), 'Let them go');

    // another employee, and the setup could not be written: it says `go` still, and is not theirs till they say so
    const setupFile = join(ctx.server.dir, 'config.json');
    const was = readFileSync(setupFile, 'utf8');

    writeFileSync(setupFile, '{ oops');
    bamboo.id = '8';
    await look('bamboo');

    await ctx.waitFor(`document.querySelector('#bambooSet [data-desks="ask"]').ariaChecked === 'true'`, {
      what: 'asks',
    });

    writeFileSync(setupFile, was);
    await ctx.waitFor(`${rule}.then(desks => desks === 'go')`, { what: 'the setup says go still' });
    await click('#bambooSet [data-desks="go"]');
    await ctx.waitFor(`!!document.querySelector('#bambooGoRow')`, { what: 'asked first' });
    await click('#bambooSet [data-go="yes"]');

    // theirs now, the setup the same as before: the row says so
    await ctx.waitFor(`document.querySelector('#bambooSet [data-desks="go"]').ariaChecked === 'true'`, {
      what: 'let go for this one',
    });

    await ctx.waitFor(`document.activeElement?.dataset.desks === 'go'`, { what: 'the keys on it' });

    // someone else's requests for an answer: on still, and said to wait; theirs again, as it was
    const ruleSays = words =>
      ctx.waitFor(`document.querySelector('#bambooDesksRow').innerText.includes(${JSON.stringify(words)})`, {
        what: words,
      });

    const kinds = bamboo.hold('/meta/time_off/types');
    const mixed = look('bamboo');

    await kinds.reached;
    bamboo.id = '7';
    kinds.go();
    await mixed;
    await ruleSays('None is let go till BambooHR says who you are again');
    bamboo.id = '8';
    await look('bamboo');
    await ruleSays('Let go in Eden as soon as a day off is approved');
    bamboo.id = '7';
    await look('bamboo');
    await click('#bambooSet [data-desks="ask"]');
    await ctx.waitFor(`${rule}.then(desks => desks === 'ask')`, { what: 'asked about again' });
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // the bar, the card
    await ctx.waitFor(`/days/.test(document.querySelector('#sbBamboo').innerText)`, {
      what: 'what is left on the bar',
    });

    out.bar = await text('#sbBamboo');
    if (oneYear) ctx.assert.match(out.bar, /^5 days (left|· off in \d+)$/, 'eight, less the three booked ahead');
    await click('#sbBamboo');
    if (oneYear) await card('5 days left');
    await card('Next off');
    await click('#bamboop [data-row]');
    await card('Vacation');
    await shot('3-card', '#bamboop');

    // picking: a range, the holiday and nothing else left out
    await click('#bamboop [data-plan="on"]');
    await card('Pick the first day');
    await turnTo(mon);
    await click(day(mon));
    await card('Pick the last day');
    await card('Half day');
    await click(day(holiday));
    await card('4 days');
    await card('weekends and holidays left out');
    if (oneYear) await card('You’d have 1 day left');
    await card('4 booked. You’ll decide if it’s approved.');
    await card('41 people'); // out twice is one person
    ctx.assert.equal(await text('#bamboop .btn.go'), 'Open BambooHR', 'asking is off at first');
    await shot('4-plan', '#bamboop');

    // more than there is: told before anything is asked
    if (oneYear) {
      bamboo.kinds[0].balance = 5;
      await look('bamboo');
      await card('You’re asking for 4 days. Your balance is 2 days.');
      ctx.assert.equal(await ctx.evaluate(`document.querySelectorAll('#bamboop .bmpick dd.warn').length`), 1);
      await shot('4-plan-over', '#bamboop');
      bamboo.kinds[0].balance = 8;
      await look('bamboo');
      await card('You’d have 1 day left');
    }

    // the keys, and esc
    await click(day(mon));

    await ctx.evaluate(
      `document.querySelector(${JSON.stringify(day(mon))}).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`,
    );

    ctx.assert.equal(await ctx.evaluate(`document.activeElement.dataset.day`), tue, 'the keys walk the days');
    await esc();
    await card('Pick the first day');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#bamboop').hidden`), false, 'esc: the days first');

    // asking on
    await ctx.evaluate(
      `fetch('/api/config', { method: 'PUT', headers: ${key}, body: JSON.stringify({ bamboo: { ask: true } }) })`,
    );

    await click(day(mon));
    await click(day(wed));

    await ctx.waitFor(`document.querySelector('#bamboop .btn.go')?.innerText === 'Ask for 3 days of Vacation'`, {
      what: 'Ask',
    });

    await ctx.evaluate(
      `(box => { box.focus(); box.value = 'Family'; box.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('#bambooNote'))`,
    );

    await look('bamboo'); // a look while you type leaves the note and the keys

    ctx.assert.deepEqual(
      await ctx.evaluate(`[document.querySelector('#bambooNote').value, document.activeElement.id]`),
      ['Family', 'bambooNote'],
    );

    await shot('5-ask', '#bamboop');

    // cleared, the note goes with the days it was for
    await click('#bamboop [data-clear]');
    await click(day(mon));
    await click(day(wed));
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#bambooNote').value`), '');

    await ctx.evaluate(
      `(box => { box.value = 'Family'; box.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('#bambooNote'))`,
    );

    // a kind of leave whose name is a sentence: cut where it is shown, the card no wider
    const kind = id =>
      ctx.evaluate(
        `(box => { box.value = '${id}'; box.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#bamboop [data-askkind]'))`,
      );

    await kind('80');
    await card('No fixed allowance');
    await card('Ask for 3 days of Leave for a member…');

    ctx.assert.deepEqual(
      await ctx.evaluate(
        `(box => [box.offsetWidth, box.scrollWidth - box.clientWidth])(document.querySelector('#bamboop'))`,
      ),
      [460, 0],
    );

    await shot('5-ask-long', '#bamboop');
    await kind('78');
    await click('#bamboop [data-ask]');
    await card('Requested');
    await card('Awaiting approval');
    ctx.assert.equal(bamboo.sent.length, 1);
    ctx.assert.deepEqual([bamboo.sent[0].startDate, bamboo.sent[0].employeeNote], [mon, 'Family']);
    await shot('6-asked', '#bamboop');

    // a clash, then cancelled with a second press, then asked again
    await click('#bamboop [data-plan="on"]');
    await turnTo(tue);
    await click(day(tue));
    await click(day(thu));
    await card('Already asked for on');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#bamboop [data-ask]').disabled`), true);
    await shot('7-clash', '#bamboop');
    await click('#bamboop [data-plan="off"]');
    await click('#bamboop .bmrow.requested');
    await click('#bamboop [data-cancel]');
    await card('Cancel your request for');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.textContent`), 'Keep request');
    await shot('8-cancel', '#bamboop');
    await click('#bamboop [data-cancel]');
    await card('cancelled.');
    ctx.assert.equal(bamboo.list.at(-1).status, 'canceled');
    const id = bamboo.add({ start: mon, end: wed });

    await look('bamboo');
    await card('Awaiting approval');
    await esc();

    // the desk's card: waiting, the desk stays; approved, it asks
    const strip = date => `#edenp .edday[data-date="${date}"]`;

    await click('#sbDesk');
    await ctx.waitFor(`!!document.querySelector(${JSON.stringify(strip(mon))})`, { what: 'the days' });
    ctx.assert.match(await text(strip(mon)), /Spot 3\s+off, asked/);
    await click(strip(mon));
    await desk('Waiting for approval');
    await shot('9-desk-asked', '#edenp');
    bamboo.decide(id, 'approved');
    await look('bamboo');
    await desk('3 desks booked while you’re off');
    await shot('10-desk-off', '#edenp');

    // pressed once, and the days off become another employee's before the second press, the same desks on them
    await click('#edenp .edaway [data-free]');
    await desk('You may not get them back.');
    bamboo.id = '8';
    await look('bamboo');

    await ctx.waitFor(`!document.querySelector('#edenp .edaway [data-free].sure')`, {
      what: 'the first press undone, and not by its six seconds',
      timeout: 2500,
    });

    await desk('3 desks booked while you’re off');
    bamboo.id = '7';
    await look('bamboo');
    await desk('3 desks booked while you’re off');
    ctx.assert.equal(eden.made.length, 0);
    await click(`#edenp .edauto [data-away="keep"]`);
    await desk('2 desks booked while you’re off');
    await desk('Spot 3 is kept'); // off still: kept is not coming in
    await click(`#edenp .edauto [data-off="off"]`);
    await desk('Coming in');
    await click('#edenp .edaway [data-free]');
    await desk('You may not get them back.');

    // one of them booked anew in Eden before the second press: that is another desk to be asked about
    const row = eden.bookings.find(entry => entry.date === tue && !entry.cancelled);

    row.cancelled = true;
    eden.bookings.push({ ...row, id: 'res-anew', cancelled: false });
    await look('eden');

    await ctx.waitFor(`!document.querySelector('#edenp .edaway [data-free].sure')`, { what: 'asked from the start' });

    await click('#edenp .edaway [data-free]');
    await desk('You may not get them back.');
    await click('#edenp .edaway [data-free]');
    await ctx.waitFor(`!document.querySelector('#edenp .edaway')`, { what: 'both let go' });

    ctx.assert.deepEqual(
      eden.made.map(entry => entry.op),
      ['cancel', 'cancel'],
    );

    ctx.assert.match(await text(strip(tue)), /day off/);
    ctx.assert.match(await text(strip(fri)), /holiday/);
    await click(strip(tue));
    await desk('no desk is booked or watched');
    ctx.assert.equal(await text('#edenp [data-book]'), null, 'none is offered on a day off');
    await shot('11-desk-let-go', '#edenp');

    // the vacation cancelled: the desks let go are offered again, by a press
    bamboo.decide(id, 'canceled');
    await look('bamboo');
    await desk('You’re no longer off on');
    await desk('Free now: Spot 3 on');
    await shot('12-desk-back', '#edenp');
    await click('#edenp [data-away="again"]');
    await ctx.waitFor(`!document.querySelector('#edenp .edaway')`, { what: 'both booked again' });
    ctx.assert.match(await text(strip(tue)), /Spot 3/);
    await esc();

    // dark, and a balance BambooHR does not show
    bamboo.shut.add('calculator');
    await look('bamboo');
    await ctx.evaluate(`document.documentElement.dataset.theme = 'dark'`);
    await click('#sbBamboo');
    await card('Your balance isn’t available');
    await shot('13-no-balance', '#bamboop');
    bamboo.shut.clear();
    await look('bamboo');
    await click('#bamboop [data-plan="on"]');
    await turnTo(tue);
    await click(day(tue));

    await ctx.evaluate(
      `(half => { half.focus(); half.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })(document.querySelector('#bamboop [data-half="no"]'))`,
    );

    await card('half a day');
    ctx.assert.equal(await ctx.evaluate(`document.activeElement.dataset.half`), 'yes');
    await shot('14-dark', '#bamboop');
    return out;
  } finally {
    await eden.close();
    await bamboo.close();
  }
}
