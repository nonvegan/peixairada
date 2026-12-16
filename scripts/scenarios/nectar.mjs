// Nectar's shoutouts (2026-12-10). Nectar is the fake (scripts/fakes/fakenectar.mjs): you with 50 points to give, Ada
// Lopes and Rui Santos at work, a shoutout Rui sent you an hour and a half ago. GitHub is the fakes: ana wrote acme/app#1
// and rui approved it; on GitHub ana's profile says Ada Lopes, rui's Rui Santos, eva's nothing (she pushed to #2). Claude
// is the fake reader, its draft for Ada. What this checks: nothing on the bar before a token; Settings › Nectar takes one
// pasted and says who Nectar says you are; the bar then says 50; its card opens over it on Give, the people on your PRs
// under it matched to Nectar by their GitHub names — ana and rui with a Tip, eva Find…; Tip on Ada brings her in and
// Claude's draft into the why, what Nectar will read under it; +10 and #Craft picked, the cost said; Send, Nectar given
// exactly that, the bar 40, the card saying so with Undo; Undo, the bar 50 again; Received lists Rui's; a new one from
// Rui comes as an alert, the bar green with it; a face in the people row, right-clicked, offers a shoutout to them; esc
// puts the card away. Since 2026-12-11: the values' chips denser; Settings › Nectar's style of Claude's writing, your own
// words in it; Improve rewrites the why in that style, Undo puts yours back.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../../lib/testserver.mjs';
import { makeFixture } from '../fixture.mjs';
import { startFakeGitHub } from '../fakes/fakegithub.mjs';
import { startFakeNectar } from '../fakes/fakenectar.mjs';

const dir = tmpDir('peix-nectar-');
const prsFile = join(dir, 'prs.json');
const readerFile = join(dir, 'reader.json');

const ago = min => new Date(Date.now() - min * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');

const face = (login, fill) => ({
  login,
  __typename: 'User',
  avatarUrl: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${fill}"/></svg>`,
  )}`,
});

const [ana, rui, eva, me] = [
  face('ana', '#4fb8a8'),
  face('rui', '#ae81ff'),
  face('eva', '#d9a82a'),
  face('me', '#888'),
];

const pr = (title, author, extra = {}) => ({
  state: 'OPEN',
  title,
  createdAt: ago(300),
  headRefOid: title,
  author,
  reviews: { nodes: [] },
  comments: { nodes: [] },
  pushes: { nodes: [] },
  asks: { nodes: [] },
  reviewRequests: { nodes: [] },
  ...extra,
});

writeFileSync(
  prsFile,
  JSON.stringify({
    'acme/app#1': pr('Ledger rounding', ana, {
      reviews: { nodes: [{ author: rui, state: 'APPROVED', submittedAt: ago(30) }] },
    }),
    'acme/app#2': pr('Retry with jitter', me, {
      pushes: { nodes: [{ __typename: 'HeadRefForcePushedEvent', createdAt: ago(50), actor: eva }] },
    }),
  }),
);

writeFileSync(
  readerFile,
  JSON.stringify({ reads: { 'Ada Lopes': { why: 'Thanks for the careful ledger rounding on app#1' } } }),
);

const nectar = await startFakeNectar({
  people: [
    { username: 'adalopes', full_name: 'Ada Lopes' },
    { username: 'ruisantos', full_name: 'Rui Santos' },
  ],
  received: [{ from: 'ruisantos', points: 5, value: 'Kindness', text: 'for pairing on the flaky test', ago: 90 }],
});

const gh = await startFakeGitHub({
  users: ['me', 'ana', 'rui', 'eva'],
  names: { ana: 'Ada Lopes', rui: 'Rui Santos' },
});

export const meta = {
  server: true,
  fixture: 'auto',
  prefs: { peopleCompact: false },
  env: {
    NECTAR_API: nectar.url,
    GITHUB_API: gh.url,
    GH_BIN: fileURLToPath(new URL('../fakes/fakegh.mjs', import.meta.url)),
    FAKEGH_PRS: prsFile,
    FAKEGH_VIEWER: 'me',
    FAKEREADER_FILE: readerFile,
  },
};

export default async function (ctx) {
  const out = {};
  const cwd = join(tmpdir(), 'peix-nectar', 'nectar-repo');

  const click = async selector => {
    const at = await ctx.evaluate(
      `(r => r && ({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }))(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`,
    );

    if (!at) throw new Error(`nothing to click at ${selector}`);

    await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });

    for (const type of ['mousePressed', 'mouseReleased']) {
      if (type === 'mouseReleased') await ctx.sleep(80);
      await ctx.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', buttons: 1, clickCount: 1 });
    }
  };

  const card = () =>
    ctx
      .evaluate(
        `JSON.stringify({
          open: !document.querySelector('#nectarp').hidden,
          line: [...document.querySelectorAll('#nectarp .nxleft > *')].map(el => el.textContent).join(' · '),
          to: [...document.querySelectorAll('#nectarp .nxto')].map(chip => chip.firstChild.nextSibling.textContent),
          helped: [...document.querySelectorAll('#nectarp .nxp')].map(row => row.querySelector('.nxwho b').textContent + ': ' + (row.querySelector('button')?.textContent || row.querySelector('.nxwait')?.textContent)),
          why: document.querySelector('#nxWhy')?.value ?? null,
          gets: document.querySelector('#nectarp .nxgets code')?.textContent || '',
          cost: document.querySelector('#nectarp .nxcost')?.textContent || '',
          send: document.querySelector('#nectarp [data-nx="send"]')?.textContent.trim() || '',
          sendOff: !!document.querySelector('#nectarp [data-nx="send"]')?.disabled,
          not: document.querySelector('#nectarp .nxnot')?.textContent || '',
          values: [...document.querySelectorAll('#nectarp [data-val][aria-pressed="true"]')].map(b => b.dataset.val),
          sent: document.querySelector('#nectarp .nxsent')?.textContent || '',
        })`,
      )
      .then(JSON.parse);

  const bar = () =>
    ctx.evaluate(
      `(b => b && ({ words: b.querySelector('span').textContent, cls: [...b.classList].filter(c => ['got', 'lacks', 'quiet'].includes(c)).join(' '), dot: !!b.querySelector('.ndot') }))(document.querySelector('#sbNectar'))`,
    );

  makeFixture(ctx.fixture.dir, [
    {
      cwd,
      title: 'On one',
      prompt: 'look at https://github.com/acme/app/pull/1',
      reply: 'looked',
      at: new Date(Date.now() - 60_000),
    },
    {
      cwd,
      title: 'On two',
      prompt: 'look at https://github.com/acme/app/pull/2',
      reply: 'looked',
      at: new Date(Date.now() - 120_000),
    },
  ]);

  try {
    await ctx.waitFor(`!!document.querySelector('#sbRight .clock')`, { what: 'the bar' });
    ctx.assert.equal(await bar(), null, 'no token, nothing on the bar');

    // Settings › Nectar: the token pasted, then who you are
    await ctx.cmd('Comma');
    await ctx.waitFor(`document.querySelector('#settings').open`, { what: 'the settings' });
    await ctx.evaluate(`document.querySelector('#settings .stabs [data-tab="nectar"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#nectarToken')`, { what: 'the Nectar pane' });
    await ctx.fill('#nectarToken', nectar.token);
    await ctx.evaluate(`document.querySelector('#nectarSet [data-nxs="save"]').click()`);

    await ctx.waitFor(`/as Me Myself/.test(document.querySelector('#nectarTokenRow')?.textContent || '')`, {
      what: 'who Nectar says you are',
    });

    out.signedIn = await ctx.evaluate(`({
      words: [...document.querySelectorAll('#nectarTokenRow .sl > *')].map(el => el.textContent),
      box: !!document.querySelector('#nectarToken'),
      groups: [...document.querySelectorAll('#nectarSet .sgh')].map(el => el.textContent),
    })`);

    ctx.assert.deepEqual(out.signedIn, {
      words: ['Signed in', 'as Me Myself · @me'],
      box: false,
      groups: ['A shoutout', 'Claude’s writing', 'Tell me', 'People'],
    });

    // Claude's writing (2026-12-11): warm at first; your own, a box for your words, kept as you say them
    ctx.assert.deepEqual(
      await ctx.evaluate(
        `[...document.querySelectorAll('#nectarStyle option')].map(o => (o.selected ? '*' : '') + o.textContent)`,
      ),
      ['*Warm', 'Short', 'Formal', 'Playful', 'Your own…'],
    );

    ctx.assert.equal(await ctx.evaluate(`!!document.querySelector('#nectarStyleOwn')`), false);

    await ctx.evaluate(
      `(s => { s.value = 'own'; s.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#nectarStyle'))`,
    );

    await ctx.waitFor(`!!document.querySelector('#nectarStyleOwn')`, { what: 'the box for your words' });

    await ctx.evaluate(
      `(box => { box.value = 'like a ship captain'; box.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#nectarStyleOwn'))`,
    );

    await ctx.waitFor(`/keeping what you said/.test(document.querySelector('#nectarStyleOwnRow')?.textContent || '')`, {
      what: 'your words kept',
    });

    // Drafts name the PR: on at first, a switch of its own beside the style, kept in the setup
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nectarNamePrs').checked`), true);
    await ctx.evaluate(`document.querySelector('#nectarNamePrs').click()`);

    for (
      let attempt = 0;
      attempt < 50 && (await ctx.server.api('api/config')).body.nectar?.namePrs !== false;
      attempt++
    ) {
      await ctx.sleep(100);
    }

    ctx.assert.equal((await ctx.server.api('api/config')).body.nectar?.namePrs, false, 'the PR switch saved');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nectarNamePrs').checked`), false);

    await ctx.shot('settings');
    await ctx.evaluate(`document.querySelector('#nectarNamePrs').click()`);
    await ctx.evaluate(`document.querySelector('#settings').close()`);

    // the bar: 50 to give
    await ctx.waitFor(`document.querySelector('#sbNectar span')?.textContent === '50'`, {
      what: 'the points on the bar',
    });

    // the people on your PRs come in as GitHub answers
    await ctx.waitFor(`document.querySelectorAll('#sbPeople button[data-login]').length === 3`, { what: 'the faces' });

    // the card: Give, the people on your PRs matched by their GitHub names
    await click('#sbNectar');
    await ctx.waitFor(`!document.querySelector('#nectarp').hidden`, { what: 'the card' });

    await ctx.waitFor(`![...document.querySelectorAll('#nectarp .nxp .nxwait')].length`, {
      what: 'everyone matched',
    });

    await ctx.settle();
    out.opened = await card();
    ctx.assert.match(out.opened.line, /^50 points to give · Nectar takes back what is left on 1 \w+ — in \d+ days?$/);

    ctx.assert.equal(
      Number(/in (\d+) day/.exec(out.opened.line)[1]),
      await ctx.evaluate(
        `(now => new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1)(new Date())`,
      ),
      'the days left, today one of them',
    );

    ctx.assert.deepEqual(out.opened.helped.sort(), ['Ada Lopes: Tip', 'Rui Santos: Tip', 'eva: Find…']);
    ctx.assert.equal(out.opened.sendOff, true, 'nobody to send to yet');
    ctx.assert.equal(out.opened.not, 'Pick who it is for', 'and it says so');
    await ctx.shot('card-open');

    // Tip on Ada: she comes in, Claude's draft with her
    await ctx.evaluate(`document.querySelector('#nectarp [data-nxtip="ana"]').click()`);
    await ctx.waitFor(`document.querySelector('#nxWhy')?.value.startsWith('Thanks')`, { what: 'the draft' });
    out.tipped = await card();
    ctx.assert.deepEqual(out.tipped.to, ['Ada Lopes']);
    ctx.assert.equal(out.tipped.why, 'Thanks for the careful ledger rounding on app#1');
    ctx.assert.equal(out.tipped.gets, '@adalopes +5 Thanks for the careful ledger rounding on app#1 #Ownership');

    // +10 and #Craft beside #Ownership — the values one or more, at the end (2026-12-11) —, then #Ownership off
    await ctx.evaluate(`document.querySelector('#nectarp [data-pts="10"]').click()`);
    await ctx.evaluate(`document.querySelector('#nectarp [data-val="Craft"]').click()`);
    out.two = await card();
    ctx.assert.deepEqual(out.two.values, ['Ownership', 'Craft']);
    ctx.assert.equal(out.two.gets, '@adalopes +10 Thanks for the careful ledger rounding on app#1 #Ownership #Craft');
    await ctx.evaluate(`document.querySelector('#nectarp [data-val="Ownership"]').click()`);
    out.picked = await card();
    ctx.assert.equal(out.picked.gets, '@adalopes +10 Thanks for the careful ledger rounding on app#1 #Craft');
    ctx.assert.equal(out.picked.cost, '40 left after');
    ctx.assert.equal(out.picked.send, 'Send 10 to Ada', 'what it sends, no ⏎');
    ctx.assert.equal(out.picked.sendOff, false);
    await ctx.shot('card-ready');

    // Send: what Nectar's web app sends
    await ctx.evaluate(`document.querySelector('#nectarp [data-nx="send"]').click()`);
    await ctx.waitFor(`!!document.querySelector('#nectarp .nxsent')`, { what: 'sent' });
    ctx.assert.equal(nectar.sent.length, 1);

    ctx.assert.equal(
      nectar.sent[0].command.command,
      '@adalopes +10 Thanks for the careful ledger rounding on app#1 #Craft',
    );

    out.sent = await card();
    ctx.assert.match(out.sent.sent, /^✓ Ada got 10 · #Craft — on Nectar nowUndo$/);
    ctx.assert.deepEqual(out.sent.to, [], 'a fresh one after');
    ctx.assert.deepEqual(await bar(), { words: '40', cls: '', dot: false });
    await ctx.shot('card-sent');

    // Undo: deleted on Nectar, the points back
    await ctx.evaluate(`document.querySelector('#nectarp [data-nx="undo"]').click()`);
    await ctx.waitFor(`!document.querySelector('#nectarp .nxsent')`, { what: 'undone' });
    ctx.assert.ok(!nectar.feed.some(item => item.command.includes('ledger rounding')));
    ctx.assert.deepEqual(await bar(), { words: '50', cls: '', dot: false });

    // @ in the why (2026-12-11): the people it could be; ⏎ picks — the why says the name, the shoutout goes to them
    await ctx.evaluate(`(box => {
      box.focus();
      box.value = 'thanks @ru';
      box.setSelectionRange(box.value.length, box.value.length);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    })(document.querySelector('#nxWhy'))`);

    await ctx.waitFor(`!!document.querySelector('#nxMention [data-ment]')`, { what: 'the names for @ru' });

    out.mention = await ctx.evaluate(
      `[...document.querySelectorAll('#nxMention [data-ment] b')].map(b => b.textContent)`,
    );

    ctx.assert.deepEqual(out.mention, ['Rui Santos']);
    await ctx.shot('card-mention');

    for (const type of ['keyDown', 'keyUp']) {
      await ctx.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }

    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'thanks Rui '`, { what: 'the name in the why' });
    out.mentioned = await card();
    ctx.assert.deepEqual(out.mentioned.to, ['Rui Santos']);
    ctx.assert.equal(nectar.sent.length, 1, 'picking sends nothing');

    // # in the why (2026-12-11): the company's values it could be, typed key by key; one picked is the shoutout's and
    // leaves the why — ⏎ on the list, or the value typed whole and a space
    const keys = async text => {
      for (const ch of text) await ctx.send('Input.insertText', { text: ch });
    };

    await ctx.evaluate(
      `(box => { box.focus(); box.setSelectionRange(box.value.length, box.value.length); })(document.querySelector('#nxWhy'))`,
    );

    await keys('#cra');
    await ctx.waitFor(`!!document.querySelector('#nxMention [data-ment]')`, { what: 'the values for #cra' });

    out.hash = await ctx.evaluate(`[...document.querySelectorAll('#nxMention [data-ment] b')].map(b => b.textContent)`);

    ctx.assert.deepEqual(out.hash, ['Craft']);
    await ctx.shot('card-hash');

    for (const type of ['keyDown', 'keyUp']) {
      await ctx.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }

    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'thanks Rui '`, { what: '#cra out of the why' });
    await keys('#kindness ');
    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'thanks Rui '`, { what: '#kindness out of the why' });
    out.hashed = await card();
    ctx.assert.deepEqual(out.hashed.values, ['Ownership', 'Craft', 'Kindness']);
    ctx.assert.equal(out.hashed.gets, '@ruisantos +5 thanks Rui #Ownership #Craft #Kindness');
    await ctx.evaluate(`document.querySelector('#nectarp [data-val="Craft"]').click()`);
    await ctx.evaluate(`document.querySelector('#nectarp [data-val="Kindness"]').click()`);

    // the points typed key by key, from empty: as typed, never backwards (2026-12-11: 25 read 52)
    await ctx.evaluate(`(box => { box.focus(); box.select(); })(document.querySelector('#nxPts'))`);
    await keys('25');
    out.typedPoints = await card();
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nxPts').value`), '25');
    ctx.assert.equal(out.typedPoints.send, 'Send 25 to Rui');

    // the values denser (2026-12-11): chips of the card's one height, closer, one row
    out.dense = await ctx.evaluate(`(chips => ({
      height: Math.round(chips[0].getBoundingClientRect().height),
      rows: new Set(chips.map(chip => Math.round(chip.getBoundingClientRect().top))).size,
      many: document.querySelector('#nectarp .nxmany')?.textContent ?? null,
    }))([...document.querySelectorAll('#nectarp [data-val]')])`);

    ctx.assert.deepEqual(out.dense, { height: 22, rows: 1, many: null });

    // one form (2026-12-11): everything beside the labels starts on one line, every chip, box and small button one height
    out.form = await ctx.evaluate(`(() => {
      const all = sel => [...document.querySelectorAll(sel)].map(el => el.getBoundingClientRect());
      return {
        lefts: new Set(all('#nectarp :is(.nxrow > .nxchips, .nxrow > textarea, .nxwhyb, .nxgo, .nxhelped)').map(r => Math.round(r.left))).size,
        heights: [...new Set(all('#nectarp :is(.nxpick, .nxpts, .nxto, .nxwhyb .btn)').map(r => Math.round(r.height)))],
      };
    })()`);

    ctx.assert.deepEqual(out.form, { lefts: 1, heights: [22] });

    // Improve: the why rewritten by Claude in your style, yours to change; Undo puts yours back (2026-12-11)
    writeFileSync(
      readerFile,
      JSON.stringify({ reads: { 'like a ship captain': { why: 'Steady hands on deck, Rui: thanks for it' } } }),
    );

    await ctx.fill('#nxWhy', 'thanks Rui for the steady fix');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nectarp [data-nx="improve"]').disabled`), false);
    // Leaving typed points normalizes the field between mouse down and mouse up.
    await ctx.evaluate(`(box => { box.focus(); box.select(); })(document.querySelector('#nxPts'))`);
    await keys('025');
    await click('#nectarp [data-nx="improve"]');

    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'Steady hands on deck, Rui: thanks for it'`, {
      what: 'the why improved',
    });

    out.improved = await ctx.evaluate(`({
      said: document.querySelector('#nectarp .nxsaid')?.textContent,
      buttons: [...document.querySelectorAll('#nectarp .nxwhyb .btn')].map(b => b.textContent),
      gets: document.querySelector('#nectarp .nxgets code').textContent,
    })`);

    ctx.assert.deepEqual(out.improved, {
      said: 'rewritten by Claude · your own',
      buttons: ['Draft again', 'Undo', 'Again'],
      gets: '@ruisantos +25 Steady hands on deck, Rui: thanks for it #Ownership',
    });

    await ctx.shot('card-improved');
    await ctx.evaluate(`document.querySelector('#nectarp [data-nx="unimprove"]').click()`);
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nxWhy').value`), 'thanks Rui for the steady fix');

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#nectarp .nxwhyb .btn')].map(b => b.textContent)`),
      ['Draft again', 'Improve'],
    );

    // A manual draft replaces existing words, and Undo restores them.
    writeFileSync(readerFile, JSON.stringify({ reads: { 'Rui Santos': { why: 'Thanks for the quick fix' } } }));
    await click('#nectarp [data-nx="draft"]');

    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'Thanks for the quick fix'`, {
      what: 'manual draft over typed text',
    });

    writeFileSync(readerFile, JSON.stringify({ reads: { 'Rui Santos': { why: 'Thanks for fixing it today' } } }));
    await click('#nectarp [data-nx="draft"]');

    await ctx.waitFor(`document.querySelector('#nxWhy').value === 'Thanks for fixing it today'`, {
      what: 'a fresh draft',
    });

    await click('#nectarp [data-nx="unimprove"]');
    ctx.assert.equal(await ctx.evaluate(`document.querySelector('#nxWhy').value`), 'thanks Rui for the steady fix');

    // tidied: Rui out, the why empty
    await ctx.evaluate(`document.querySelector('#nectarp [data-drop]').click()`);
    await ctx.fill('#nxWhy', '');

    // Received: Rui's
    await ctx.evaluate(`document.querySelector('#nectarp [data-nxtab="got"]').click()`);

    out.got = await ctx.evaluate(
      `[...document.querySelectorAll('#nectarp .nxg')].map(row => row.querySelector('p').textContent.replace(/\\d\\d:\\d\\d$/, '') + ' — ' + row.querySelector('.nxtext').textContent)`,
    );

    ctx.assert.deepEqual(out.got, ['Rui Santos +5 #Kindness — for pairing on the flaky test']);
    await ctx.shot('card-received');

    // a new one from Rui: an alert, the bar green
    await ctx.evaluate(`document.querySelector('#nectarp [data-nxtab="give"]').click()`);
    nectar.give('ruisantos', '@me +3 #Craft thanks for the rollback');
    await ctx.evaluate(`document.querySelector('#nectarp [data-nx="look"]').click()`);
    await ctx.waitFor(`document.querySelector('#sbNectar')?.classList.contains('got')`, { what: 'the bar green' });
    out.shout = await bar();
    ctx.assert.deepEqual(out.shout, { words: '+3 Rui', cls: 'got', dot: false });
    await ctx.shot('bar-shout');

    // esc puts the card away
    for (const type of ['keyDown', 'keyUp']) {
      await ctx.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }

    await ctx.waitFor(`document.querySelector('#nectarp').hidden`, { what: 'the card shut' });

    // a face right-clicked: a shoutout to them, with no draft where Claude's are off
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nectarSet: { drafts: false } }),
    });

    await ctx.waitFor(`document.querySelector('#nectarDrafts')?.checked === false`, { what: 'drafts off' });
    writeFileSync(readerFile, JSON.stringify({ reads: { 'Ada Lopes': { why: 'Not asked for' } } }));

    await ctx.evaluate(`(b => {
      const r = b.getBoundingClientRect();
      b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
    })(document.querySelector('#sbPeople button[data-login="ana"]'))`);

    await ctx.waitFor(`!!document.querySelector('#ctxm:not([hidden]) button, #ctxm[open] button')`, {
      what: 'the menu',
    });

    out.menu = await ctx.evaluate(`[...document.querySelectorAll('#ctxm button')].map(b => b.textContent.trim())`);
    ctx.assert.ok(out.menu[0].startsWith('Shout out Ada Lopes…'), out.menu[0]);
    await ctx.shot('face-menu');
    await ctx.evaluate(`document.querySelector('#ctxm button').click()`);
    await ctx.waitFor(`!document.querySelector('#nectarp').hidden`, { what: 'the card, from the menu' });
    ctx.assert.deepEqual((await card()).to, ['Ada Lopes']);
    await ctx.sleep(700);

    ctx.assert.deepEqual(
      [(await card()).why, await ctx.evaluate(`!!document.querySelector('#nectarp .nxerr')`)],
      ['', false],
    );

    return out;
  } finally {
    await nectar.close();
    await gh.close();
  }
}
