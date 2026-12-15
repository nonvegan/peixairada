// A new zsh by the mouse alone (2026-11-28): in a browser on Windows ⌘ is the Win key, whose combinations are Windows'
// own, so ⌥⌘T, ⌘T and ⌘D never reach the board. What this keeps honest, with no key pressed: the ··· menu's *new zsh*
// starts one beside the chat, the first splitting the column, a second joining it; the strip's + (its own since 2026-12-10, strip-plus.mjs) then puts another
// on a tab in *its* half, even with the keys in the other one; and every click is a real one, at the button's pixels.
import { userInfo } from 'node:os';
import { basename } from 'node:path';

export const meta = { server: true, fake: true, fixture: 'auto' };

const LOGIN = basename(userInfo().shell || 'zsh'); // the login shell the server names a tab by: bash on CI's runner

const zshs = ctx => ctx.peix(`session('${ctx.fixture.chats[1].id}').shells`).then(list => (list || []).length);

export default async function (ctx) {
  const chat = ctx.fixture.chats[1];

  await ctx.openChat(chat.id);
  await ctx.settle();

  const mid = sel =>
    ctx
      .evaluate(
        `JSON.stringify((el => el && (r => ({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height }))(el.getBoundingClientRect()))(document.querySelector('${sel}')))`,
      )
      .then(JSON.parse);

  const click = async sel => {
    const point = await mid(sel);

    ctx.assert.ok(point && point.w > 0, `${sel} is on the page to click`);

    const hit = await ctx.evaluate(`!!document.elementFromPoint(${point.x}, ${point.y})?.closest('${sel}')`);

    ctx.assert.ok(hit, `nothing lies over ${sel}`);

    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await ctx.send('Input.dispatchMouseEvent', {
        type,
        x: point.x,
        y: point.y,
        ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
      });
    }
  };

  const halves = () => ctx.peix('state().halves').then(keys => keys.map(key => key && key.split(':')[0]));

  // the chat alone: no strip, so no + — the menu's row is the way in
  ctx.assert.equal(
    await ctx.evaluate(`!!document.querySelector('#ptabs .pnew')`),
    false,
    'the chat alone has no strip',
  );

  await click('#moreBtn');
  await ctx.waitFor(`document.querySelector('#hmenu').open`, { what: 'the ··· menu' });
  await ctx.settle();

  ctx.assert.match(
    await ctx.evaluate(`document.querySelector('#shellNewBtn')?.textContent || ''`),
    new RegExp(`new ${LOGIN}\\s*⌘T`),
    'the menu has its row',
  );

  await ctx.shot('menu');
  await click('#shellNewBtn');
  await ctx.waitFor(`!document.querySelector('#hmenu').open`, { what: 'the menu closed' });

  await ctx.waitFor(
    `window.peix.state().split === true && (window.peix.state().halves[1] || '').startsWith('shell:')`,
    {
      what: 'the first zsh, beside the chat',
    },
  );

  ctx.assert.deepEqual(await halves(), ['chat', 'shell'], 'the first splits the column, the zsh on the right');
  ctx.assert.equal(await zshs(ctx), 1, 'one zsh');

  // a second from the menu joins it: the right half has two tabs now, so a strip — and the +
  await click('#moreBtn');
  await ctx.waitFor(`document.querySelector('#hmenu').open`, { what: 'the ··· menu again' });
  await click('#shellNewBtn');
  await ctx.waitFor(`window.peix.session('${chat.id}').shells?.length === 2`, { what: 'the second zsh' });
  await ctx.waitFor(`!!document.querySelector('#ptabsB .pnew')`, { what: "the right strip's +" });
  await ctx.settle();
  await ctx.shot('strip');

  // the keys back on the chat's half, then the right strip's +: the new zsh is a tab in the strip clicked
  await click('#grp > .gbody');
  await ctx.waitFor(`window.peix.state().focusG === 0`, { what: 'the keys in the left half' });
  await click('#ptabsB .pnew');
  await ctx.waitFor(`document.querySelector("#ctxm").open`, { what: 'the strip menu' });

  await ctx.evaluate(
    `[...document.querySelectorAll("#ctxm button")].find(b => b.querySelector(".cx")?.textContent.startsWith("Another ")).click()`,
  );

  await ctx.waitFor(`window.peix.session('${chat.id}').shells?.length === 3`, { what: "the +'s zsh" });

  await ctx.waitFor(
    `(() => { const s = window.peix.state(); return s.focusG === 1 && (s.halves[1] || '').startsWith('shell:'); })()`,
    { what: 'the third zsh in front on the right' },
  );

  await ctx.settle();

  const tabs = await ctx.evaluate(
    `JSON.stringify([...document.querySelectorAll('#ptabsB .ptab[data-tab]')].map(tab => tab.textContent.trim()))`,
  );

  ctx.assert.deepEqual(
    JSON.parse(tabs),
    [LOGIN, `${LOGIN} 2`, `${LOGIN} 3`],
    'all three in the right strip, the newest last',
  );

  ctx.assert.equal(await ctx.peix('state().halves[0]'), 'chat', 'the chat keeps the left half');
  await ctx.shot('three');

  return { tabs: JSON.parse(tabs) };
}
