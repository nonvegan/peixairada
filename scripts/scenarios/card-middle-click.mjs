// A middle click on a card ticks it (2026-12-27), by the browser's own input, the middle button: on a card that is not
// open, wherever on it, the open chat stays; on the open one the next opens, as by its ✓. A press on one card let go on
// another ticks neither, and a left click still only opens. A watching chat asks once more on its ✓, and the second
// goes; one at work or asking says why it stays; a done one stays done. The press is kept from the browser (Windows'
// autoscroll), and the keys stay in the box they were in.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFixture, replyLines, toolLines } from '../fixture.mjs';

export const meta = { server: true, fixture: 'auto' };

export default async function (ctx) {
  const { assert } = ctx;
  const cwd = join(tmpdir(), 'peix-middle-click', 'middle-repo');
  const now = Date.now();
  const at = ms => new Date(now - ms);
  const sleeps = Array.from({ length: 3 }, () => spawn('sleep', ['300'], { stdio: 'ignore' }));
  const live = index => ({ pid: sleeps[index].pid, startedAt: now - 3600_000 });

  try {
    const [first, second, third, watching, working, asks] = makeFixture(ctx.fixture.dir, [
      { cwd, title: 'First', prompt: 'one', reply: 'done one', at: at(600_000) },
      { cwd, title: 'Second', prompt: 'two', reply: 'done two', at: at(700_000) },
      { cwd, title: 'Third', prompt: 'three', reply: 'done three', at: at(800_000) },
      {
        cwd,
        title: 'Watching CI',
        prompt: 'watch the CI',
        reply: 'watching',
        at: at(900_000),
        live: live(0),
        lines: id => [
          ...toolLines({
            id,
            cwd,
            name: 'Monitor',
            input: { command: 'gh pr checks', description: 'the CI', timeout_ms: 3600_000 },
            result: 'Monitor started (task monmid01, expires in 60m unless the source ends first).',
            at: at(890_000),
          }),
          ...replyLines({ id, cwd, text: 'Watching it.', at: at(880_000) }),
        ],
      },
      {
        cwd,
        title: 'At work',
        prompt: 'refactor the parser',
        reply: 'on it',
        at: at(300_000),
        live: live(1),
        lines: id => toolLines({ id, cwd, name: 'Bash', input: { command: 'npm test' }, at: at(30_000) }),
      },
      {
        cwd,
        title: 'Asks',
        prompt: 'go',
        reply: 'one question',
        at: at(60_000),
        live: { ...live(2), status: 'waiting', waitingFor: 'permission prompt' },
      },
    ]).chats;

    const cardOf = chat => `#slist > .card[data-id="${chat.id}"]`;

    await ctx.waitFor(
      `document.querySelector('${cardOf(asks)}.asking') && document.querySelector('${cardOf(first)}') && window.peix.session('${working.id}')?.status === 'working'`,
      { what: 'the six chats, one asking, one at work' },
    );

    await ctx.evaluate(
      `window.__mid = []; addEventListener('mousedown', e => { if (e.button === 1) window.__mid.push(e.defaultPrevented); }); 0`,
    );

    const middleOf = async selector => {
      const point = await ctx.evaluate(
        `(el => { if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })(document.querySelector(${JSON.stringify(selector)}))`,
      );

      assert.ok(point, `${selector} is on the board`);
      return point;
    };

    // pressed at the middle of `from`, let go at the middle of `to`
    const press = async (from, { to = from, button = 'middle' } = {}) => {
      await ctx.settle();
      const start = await middleOf(from);
      const end = to === from ? start : await middleOf(to);

      const mouse = (type, point, buttons) =>
        ctx.send('Input.dispatchMouseEvent', { type, ...point, button, buttons, clickCount: 1 });

      await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...start });
      await mouse('mousePressed', start, button === 'middle' ? 4 : 1);
      if (to !== from) await mouse('mouseMoved', end, 4);
      await mouse('mouseReleased', end, 0);
    };

    const isDone = chat => ctx.evaluate(`!!window.peix.session('${chat.id}').done`);
    const current = () => ctx.evaluate(`window.peix.state().current`);
    const said = () => ctx.evaluate(`document.querySelector('.note')?.textContent || ''`);

    // a left click opens, and ticks nothing
    await press(cardOf(second), { button: 'left' });
    await ctx.waitFor(`window.peix.state().current === '${second.id}'`, { what: 'Second open by a left click' });
    assert.equal(await isDone(second), false, 'a left click ticks nothing');

    // pressed on one card, let go on another: neither
    await press(cardOf(first), { to: cardOf(third) });
    await ctx.sleep(400);
    assert.deepEqual([await isDone(first), await isDone(third)], [false, false], 'a press let go on another card');

    // a card that is not open, on its title: done, the open chat and the keys where they were
    await ctx.evaluate(
      `(box => { box.id = 'keysHere'; document.body.append(box); box.focus(); })(document.createElement('input'))`,
    );

    await press(`${cardOf(first)} .title`);
    await ctx.waitFor(`window.peix.session('${first.id}').done`, { what: 'First done' });
    assert.equal(await current(), second.id, 'the open chat stays');
    assert.equal(await ctx.evaluate(`document.activeElement.id`), 'keysHere', 'the keys stay in their box');
    await ctx.evaluate(`document.querySelector('#keysHere').remove()`);

    await ctx.waitFor(`document.querySelector('.gundo[data-undo="${first.id}"]')`, {
      what: 'Done · Undo in its place',
    });

    await ctx.shot('ticked');

    // the open one: done, and the next opens
    await press(cardOf(second));
    await ctx.waitFor(`window.peix.session('${second.id}').done`, { what: 'Second done' });
    await ctx.waitFor(`window.peix.state().current === '${third.id}'`, { what: 'Third, the card below, open' });

    // a watching chat: its ✓ asks once more, the second ticks
    await press(cardOf(watching));
    await ctx.waitFor(`document.querySelector('${cardOf(watching)} .act.armed')`, { what: 'its ✓ asking once more' });
    assert.equal(await isDone(watching), false, 'the first only asks');
    await press(cardOf(watching));
    await ctx.waitFor(`window.peix.session('${watching.id}').done`, { what: 'the watching chat done' });

    // at work, or asking: it stays, and says why
    await press(cardOf(working));
    assert.match(await said(), /at work/);
    await press(cardOf(asks));
    assert.match(await said(), /asking you/);
    await ctx.shot('asking-stays');
    await ctx.sleep(400);
    assert.deepEqual([await isDone(working), await isDone(asks)], [false, false], 'neither is ticked');

    // a done one stays done
    await ctx.evaluate(
      `document.querySelector('${cardOf(first)}') || document.querySelector('#slist > .lane[data-lane="done"]')?.click()`,
    );

    await ctx.waitFor(`document.querySelector('${cardOf(first)}.done')`, { what: "First's card in Done" });
    await press(cardOf(first));
    await ctx.sleep(400);
    assert.equal(await isDone(first), true, 'a middle click brings nothing back');

    const held = await ctx.evaluate(`window.__mid`);

    assert.ok(held.length === 8 && held.every(Boolean), `every middle press is kept from the browser: ${held}`);
    return { held: held.length };
  } finally {
    for (const sleep of sleeps) sleep.kill();
  }
}
