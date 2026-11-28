// OSC 52 in a drawer sets the clipboard (2026-11-28): Claude Code copies what its mouse selected with a tool of its own
// machine's and writes the same text as OSC 52, saying "copied to clipboard" whichever took; xterm drops the escape
// without a handler, so a browser off that machine (WSL with interop off) copied nothing. Driven on the zsh tab, where
// the escape is one printf away. Headless Chrome has no clipboard, so writeText is stubbed and what it is handed is
// checked; then the API refusing, said by a note; a query (`?`) never answered, a clear setting nothing.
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

  return { clip, screen: (await ctx.screen(1)).slice(-3) };
}
