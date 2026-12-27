// OSC 52 in a drawer sets the clipboard (2026-11-28): Claude Code copies what its mouse selected with a tool of its own
// machine's and writes the same text as OSC 52, saying "copied to clipboard" whichever took; xterm drops the escape
// without a handler, so a browser off that machine (WSL with interop off) copied nothing. Driven on the zsh tab, where
// the escape is one printf away. Headless Chrome has no clipboard, so writeText is stubbed and what it is handed is
// checked; then the API refusing, said by a note; a query (`?`) never answered, a clear setting nothing. And off a Mac
// Ctrl+C over a selection of the terminal's own copies it, sending nothing, and is ^C again with nothing selected.
export const meta = { server: true, fake: true, fixture: 'auto' };

const TEXT = 'peix copied — olá ✓';
const BASE64 = Buffer.from(TEXT, 'utf8').toString('base64');

export default async function (ctx) {
  const chat = ctx.fixture.chats[1];

  await ctx.openChat(chat.id);
  await ctx.key('KeyT'); // ⌥⌘T: a zsh in the chat's folder, in the right half

  await ctx.waitFor(`/^shell:/.test(window.peix.state().tab) && window.peix.term().ws === 1`, {
    what: 'the zsh tab, attached',
  });

  const type = text => ctx.type(text, 1);

  await ctx.evaluate(
    `window.__clip = []; navigator.clipboard.writeText = t => { window.__clip.push(t); return Promise.resolve(); }`,
  );

  // the escape as output only (printf's octal), the text never on the line typed: base64 there, decoded by the page
  await type(`printf '\\033]52;c;%s\\007' ${BASE64}`);
  await ctx.waitFor(`window.__clip.length === 1`, { what: 'the OSC 52 handed to the clipboard' });

  const clip = await ctx.evaluate(`JSON.stringify(window.__clip)`).then(JSON.parse);

  ctx.assert.deepEqual(clip, [TEXT], 'the text decoded as UTF-8, whole');

  // a query and a clear: nothing written, nothing typed back into the shell
  await type(`printf '\\033]52;c;?\\007\\033]52;c;\\007peix%s\\n' done`);

  await ctx.waitFor(`window.peix.screen(1).some(r => /^peixdone/.test(r.trim()))`, {
    what: 'the shell past the query',
  });

  ctx.assert.equal(await ctx.evaluate(`window.__clip.length`), 1, 'a query or a clear sets no clipboard');

  // the API refusing (no gesture left, a page not secure): said by the drawer, never copied by the old copy command
  await ctx.evaluate(`window.__copies = 0;
    navigator.clipboard.writeText = () => Promise.reject(new Error('no gesture'));
    document.execCommand = () => (window.__copies++, true);`);

  await type(`printf '\\033]52;c;%s\\007' ${Buffer.from('refused', 'utf8').toString('base64')}`);

  await ctx.waitFor(`/^Not copied/.test(document.querySelector('.note.err')?.textContent || '')`, {
    what: 'the refusal said',
  });

  ctx.assert.equal(await ctx.evaluate(`window.__copies`), 0, 'no execCommand');

  // a word double-clicked, then Ctrl+C twice: the first copies, the second is the shell's
  await ctx.evaluate(`window.__clip.length = 0; window.__sent = [];
    navigator.clipboard.writeText = t => { window.__clip.push(t); return Promise.resolve(); };
    (() => { const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m.t === 'in') window.__sent.push(m.d); } catch { /* not JSON: no keystroke */ } return send.call(this, d); }; })()`);

  await type(`clear; printf 'peixword and more\\n'`);

  await ctx.waitFor(`/^peixword/.test(window.peix.screen(1)[0] || '')`, { what: 'the word on the first row' });

  const box = await ctx
    .evaluate(
      `(() => { const r = document.querySelector('#termBodyB .xterm-screen').getBoundingClientRect(); return JSON.stringify({ left: r.left, top: r.top }); })()`,
    )
    .then(JSON.parse);

  for (const clickCount of [1, 2]) {
    for (const kind of ['mousePressed', 'mouseReleased']) {
      await ctx.send('Input.dispatchMouseEvent', {
        type: kind,
        x: box.left + 20,
        y: box.top + 6,
        button: 'left',
        clickCount,
      });
    }
  }

  const ctrlC = () =>
    ctx.evaluate(
      `document.querySelector('#termBodyB textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', keyCode: 67, ctrlKey: true, bubbles: true, cancelable: true }))`,
    );

  await ctx.evaluate(`window.__sent.length = 0`);
  await ctrlC();
  await ctx.waitFor(`window.__clip.length === 1`, { what: 'the selection copied' });
  ctx.assert.equal(await ctx.evaluate(`window.__clip[0]`), 'peixword', 'the word selected');
  ctx.assert.equal(await ctx.evaluate(`window.__sent.join('')`), '', 'no interrupt sent');
  await ctrlC();
  await ctx.waitFor(`window.__sent.join('') === '\\x03'`, { what: '^C, with nothing selected' });

  return { clip, screen: (await ctx.screen(1)).slice(-3) };
}
