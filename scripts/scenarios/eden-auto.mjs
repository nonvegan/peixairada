// Book for me and Keep trying (2026-12-15). Eden is the fake (scripts/fakes/fakeeden.mjs): BIG_HQ, your bookings of
// Spot 3 and Spot 2 before, and on the next office day every desk of 2nd Floor taken. What this checks: Settings › Eden
// lists your usual desks as Book for me's order; a desk added from the office's, moved up; Keep trying and Book for me
// turned on, into the setup; every open day booked but the full one, watched; the card says so — "auto" under a
// booked day, "watching" under the full one, its strip and the board's log; Spot 1 freed, booked, and a better one
// watched for; What the board did, its own panel off the card's foot: what it watches, what it did, Undo letting a
// booking go; Not going on a day with no desk, and on one the board booked.
import { BIG_HQ, startFakeEden } from '../fakes/fakeeden.mjs';

const eden = await startFakeEden({
  offices: [BIG_HQ],
  past: [
    { desk: 'Spot 3', date: '2026-11-02' },
    { desk: 'Spot 3', date: '2026-11-03' },
    { desk: 'Spot 3', date: '2026-11-04' },
    { desk: 'Spot 2', date: '2026-11-05' },
    { desk: 'Spot 2', date: '2026-11-06' },
  ],
});

// the scenario's noon is past 11:00: the card on the next office day
export const meta = { server: true, env: { EDEN_API: eden.url }, prefs: { edenUntil: '11:00' } };

export default async function (ctx) {
  const out = {};
  const key = `{ 'x-peix-key': window.PEIX_KEY, 'content-type': 'application/json' }`;
  const said = () => ctx.evaluate(`fetch('/api/eden', { headers: ${key} }).then(r => r.json())`);

  const box = selector =>
    ctx.evaluate(
      `(r => ({ x: r.left - 8, y: r.top - 8, width: r.width + 16, height: r.height + 16 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
    );

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });

    await ctx.evaluate(
      `fetch('/api/eden/session', { method: 'PUT', headers: ${key}, body: JSON.stringify({ cookie: ${JSON.stringify(eden.cookie)} }) })`,
    );

    await ctx.waitFor(`!!document.querySelector('#sbDesk')`, { what: 'the desk on the bar' });
    const { days } = await said();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const next = days.map(day => day.date).find(date => date > today);

    eden.taken[next] = Array.from({ length: 10 }, (_, at) => `desk-hq-${at + 1}`); // 2nd Floor full

    await ctx.evaluate(
      `fetch('/api/eden', { method: 'POST', headers: ${key}, body: JSON.stringify({ act: 'look' }) }).then(r => r.status)`,
    );

    // Settings › Eden › Book for me: your usual desks, then yours
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="eden"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#edenAutoOn')`, { what: 'Book for me' });

    const ranks = `[...document.querySelectorAll('#edenSet .edrank > span')].map(el => el.textContent)`;

    ctx.assert.deepEqual(await ctx.evaluate(ranks), ['Spot 3 · 2nd Floor', 'Spot 2 · 2nd Floor'], 'your usual ones');

    await ctx.evaluate(
      `(field => { field.value = 'desk-hq-1'; field.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#edenAutoAdd'))`,
    );

    await ctx.waitFor(`${ranks}.length === 3`, { what: 'Spot 1 added' });
    await ctx.evaluate(`document.querySelector('#edenSet [data-desk-up="desk-hq-1"]').click()`);
    await ctx.waitFor(`${ranks}[1] === 'Spot 1 · 2nd Floor'`, { what: 'Spot 1 moved up' });
    await ctx.evaluate(`document.querySelector('#edenAutoWatch').click()`);

    await ctx.waitFor(`fetch('/api/config', { headers: ${key} }).then(r => r.json()).then(c => c.eden?.auto?.watch)`, {
      what: 'Keep trying on',
    });

    await ctx.evaluate(`document.querySelector('#edenAutoOn').click()`);

    out.config = await ctx.waitFor(
      `fetch('/api/config', { headers: ${key} }).then(r => r.json()).then(c => c.eden?.auto?.on && c.eden.auto)`,
      { what: 'Book for me on, in the setup' },
    );

    ctx.assert.deepEqual(out.config, { on: true, desks: ['desk-hq-3', 'desk-hq-1', 'desk-hq-2'], watch: true });
    await ctx.settle();
    await ctx.shot('1-settings', await box('#edenAutoOn'));

    await ctx.shot(
      '1-book-for-me',
      await ctx.evaluate(
        `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(document.querySelector('#edenAutoOn').closest('.sgrp').getBoundingClientRect())`,
      ),
    );

    // every open day booked, the full one watched: the weekdays after today whose 00:00 is within the fake's 360 hours
    const open = [];

    for (let ahead = 1; ahead < 20; ahead++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
      const two = number => String(number).padStart(2, '0');

      if ([0, 6].includes(day.getDay()) || day.getTime() - Date.now() > 360 * 3_600_000) continue;
      open.push(`${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`);
    }

    const want = open.filter(date => date !== next);

    ctx.assert.ok(want.length >= 8, JSON.stringify(want));

    await ctx.waitFor(
      `fetch('/api/eden', { headers: ${key} }).then(r => r.json()).then(e => e.auto.watching['${next}'] === 'desk' && Object.keys(e.auto.booked).sort().join() === '${want.join()}')`,
      { what: 'the days booked, the full one watched', timeout: 30_000 },
    );

    ctx.assert.ok(
      eden.made.filter(entry => entry.op === 'book').every(entry => entry.input.location_id === 'desk-hq-3'),
      'your first desk, everywhere it is free',
    );

    await ctx.evaluate(`document.querySelector('#settings').close()`);
    await ctx.evaluate(`document.querySelector('#sbDesk').click()`);

    await ctx.waitFor(`!document.querySelector('#edenp').hidden && !!document.querySelector('#edenp .edauto')`, {
      what: 'the card',
    });

    const card = `({
      sel: document.querySelector('#edenp .edday[aria-pressed="true"]')?.dataset.date,
      marks: [...document.querySelectorAll('#edenp .edday')].map(b => b.querySelector('.edby')?.textContent || ''),
      strip: document.querySelector('#edenp .edauto')?.textContent,
      log: !!document.querySelector('#edenp .clog'),
    })`;

    out.watching = await ctx.evaluate(card);
    ctx.assert.equal(out.watching.sel, next);
    ctx.assert.equal(out.watching.marks[days.findIndex(day => day.date === next)], 'watching');
    ctx.assert.equal(out.watching.marks.filter(mark => mark === 'auto').length, want.length, 'each of them said');

    ctx.assert.match(out.watching.strip, /^Watching for a desk — the first of Spot 3, Spot 1, Spot 2 to free upStop$/);

    ctx.assert.equal(out.watching.log, false, 'what the board did: not on the card');
    await ctx.settle();
    await ctx.shot('2-watching', await box('#edenp'));

    // Spot 1 freed: booked, a better one watched for
    eden.taken[next] = eden.taken[next].filter(id => id !== 'desk-hq-1');

    await ctx.waitFor(
      `/Watching for a better desk/.test(document.querySelector('#edenp .edauto')?.textContent || '')`,
      {
        what: 'Spot 1 booked, a better one watched for',
      },
    );

    await ctx.settle();
    await ctx.shot('3-better', await box('#edenp'));

    // What the board did: its own panel, from the card's foot — the card put away under it
    await ctx.evaluate(`document.querySelector('#edenp [data-edlog="open"]').click()`);

    await ctx.waitFor(`document.querySelector('#edenDlg').open && !!document.querySelector('#edenLog .clog')`, {
      what: 'the panel',
    });

    const panel = `({
      card: !document.querySelector('#edenp').hidden,
      now: [...document.querySelectorAll('#edenLog .ednow li')].map(li => li.textContent),
      log: [...document.querySelectorAll('#edenLog .clog li > span')].map(el => el.textContent),
      undo: document.querySelectorAll('#edenLog [data-undo]').length,
    })`;

    out.panel = await ctx.evaluate(panel);
    ctx.assert.equal(out.panel.card, false);

    ctx.assert.ok(
      out.panel.now.some(line => /^watchingA better desk for /.test(line)),
      JSON.stringify(out.panel.now),
    );

    ctx.assert.match(out.panel.log[0], /^Booked Spot 1 for .* — it freed up$/);

    ctx.assert.ok(
      out.panel.log.some(line => /^None of yours free for /.test(line)),
      'the full day, said',
    );

    ctx.assert.equal(out.panel.undo, want.length + 1, 'each booking of the board’s can be undone');
    await ctx.settle();
    await ctx.shot('3-panel', await box('#edenDlg'));

    // Undo, from the panel
    const cancels = eden.made.filter(entry => entry.op === 'cancel').length;

    await ctx.evaluate(`document.querySelector('#edenLog [data-undo]').click()`);

    await ctx.waitFor(`/^Undone/.test(document.querySelector('#edenLog .clog li > span')?.textContent || '')`, {
      what: 'undone',
    });

    ctx.assert.equal(eden.made.filter(entry => entry.op === 'cancel').length, cancels + 1);
    await ctx.evaluate(`document.querySelector('#edenLog [data-edlog="close"]').click()`);
    await ctx.waitFor(`!document.querySelector('#edenDlg').open`, { what: 'the panel closed' });
    await ctx.evaluate(`document.querySelector('#sbDesk').click()`);
    await ctx.waitFor(`!document.querySelector('#edenp').hidden`, { what: 'the card again' });

    // Not going: on a day with no desk, at once; on one the board booked, asked once more — then let go
    const plain = await ctx.evaluate(
      `[...document.querySelectorAll('#edenp .edday')].find(b => b.querySelector('span').textContent === 'no desk')?.dataset.date`,
    );

    await ctx.evaluate(`document.querySelector('#edenp .edday[data-date="${plain}"]').click()`);
    await ctx.evaluate(`document.querySelector('#edenp [data-off="on"]').click()`);

    await ctx.waitFor(
      `document.querySelector('#edenp .edday[data-date="${plain}"] span').textContent === 'not going' && !!document.querySelector('#edenp [data-off="off"]')`,
      { what: 'not going, said on the day' },
    );

    const booked = await ctx.evaluate(
      `[...document.querySelectorAll('#edenp .edday')].find(b => b.querySelector('.edby')?.textContent === 'auto')?.dataset.date`,
    );

    await ctx.evaluate(`document.querySelector('#edenp .edday[data-date="${booked}"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#edenp [data-notgoing]')`, { what: 'Not going on a booked day' });
    await ctx.evaluate(`document.querySelector('#edenp [data-notgoing]').click()`);

    await ctx.waitFor(
      `/^Let Spot \\d+ go\\?$/.test(document.querySelector('#edenp [data-notgoing]')?.textContent || '')`,
      {
        what: 'asked once more',
      },
    );

    await ctx.settle();
    await ctx.shot('4-not-going', await box('#edenp'));
    await ctx.evaluate(`document.querySelector('#edenp [data-notgoing]').click()`);

    await ctx.waitFor(
      `document.querySelector('#edenp .edday[data-date="${booked}"] span').textContent === 'not going'`,
      { what: 'let go, not going' },
    );

    ctx.assert.equal(eden.made.at(-1).op, 'cancel');
    ctx.assert.deepEqual(ctx.exceptions, [], 'no exceptions');
  } finally {
    await eden.close();
  }

  return out;
}
