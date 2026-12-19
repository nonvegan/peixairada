// Built-in glyphs and Built-in icons (2026-12-15; Settings › Terminal): a prompt's shapes, and its icons, with no patched
// font, a switch each. What this keeps honest: the icons' font is here before a drawer draws one, so each icon is its own
// drawing and not the one box a font without them draws; Powerline's triangle and a full block fill their cell to its
// edges on the GPU; as text the icons are there too; each switch turns its own off and not the other's, in the drawer
// already open, its grid as it was, and in the preview under Font, which is drawn in the drawer's cells; and both
// outlive a reload.
export const meta = {
  server: true,
  fake: true,
  fixture: 'auto',
  gl: true,
  prefs: { settingsPane: 'term', termGpu: true, gpuOn: 1 },
};

// a branch, a folder, GitHub's mark, Material Design's first (past U+FFFF, two units), then one no font has
const ICONS = ['', '', '', '\u{f0001}'];
const NONE = '';
const FACE = `[...document.fonts].find(face => face.family.replace(/"/g, '') === 'Peix Icons')`;

export default async function (ctx) {
  const chat = ctx.fixture.chats[1];
  const flip = id => ctx.evaluate(`document.querySelector('#${id}').click()`);

  const options = () =>
    ctx.evaluate(`(({ customGlyphs, fontFamily }) => ({ customGlyphs, fontFamily }))(window.peix.xt(1).options)`);

  /** A line of glyphs, two cells each, on a cleared screen; then each one's pixels off the canvas: how much of its own
   *  cell is ink, and a sum of where, over the two. */
  const draw = glyphs =>
    ctx.evaluate(`new Promise(done => {
      const xt = window.peix.xt(1);
      const glyphs = ${JSON.stringify(glyphs)};
      xt.write('\\x1b[2J\\x1b[H\\x1b[?25l' + glyphs.map(glyph => glyph + ' ').join(''), () => {
        const heard = xt.onRender(() => {
          heard.dispose();
          const gl = document.querySelector('#termBodyB .xterm-screen canvas:not(.xterm-link-layer)');
          const copy = new OffscreenCanvas(gl.width, gl.height).getContext('2d');
          copy.drawImage(gl, 0, 0);
          const wide = gl.width / xt.cols, high = gl.height / xt.rows;
          const [red, green, blue] = copy.getImageData(gl.width - 1, gl.height - 1, 1, 1).data;
          done(glyphs.map((glyph, index) => {
            const left = Math.round(index * 2 * wide), width = Math.round(wide), height = Math.round(high);
            const { data } = copy.getImageData(left, 0, width * 2, height);
            let ink = 0, where = 0;
            for (let at = 0; at < data.length; at += 4) {
              if (Math.abs(data[at] - red) + Math.abs(data[at + 1] - green) + Math.abs(data[at + 2] - blue) < 90) continue;
              if ((at / 4) % (width * 2) < width) ink++;
              where = (where * 31 + at) % 1000000007;
            }
            return { ink: ink / (width * height), where };
          }));
        });
        xt.refresh(0, xt.rows - 1);
      });
    })`);

  await ctx.openChat(chat.id);
  await ctx.key('KeyT'); // ⌥⌘T: a zsh beside the chat
  await ctx.waitFor(`window.peix.grid(1).cols`, { what: 'a zsh beside the chat' });
  await ctx.settle();
  ctx.assert.equal((await ctx.peix('gpus()'))[1], true, 'on the GPU');

  // on at first
  const switches = () =>
    ctx.evaluate(`['termGlyphs', 'termIcons'].map(id => document.querySelector('#' + id).checked)`);

  ctx.assert.deepEqual(await switches(), [true, true], 'both on at first');
  ctx.assert.equal(await ctx.evaluate(`${FACE}.status`), 'loaded', 'the icons here before the drawer draws');
  const on = await options();

  ctx.assert.equal(on.customGlyphs, true);
  ctx.assert.match(on.fontFamily, /^ui-monospace, .*, "Peix Icons"$/, 'last in the stack');
  const cells = () => ctx.peix('grid(1)').then(({ cols, rows }) => ({ cols, rows }));
  const grid = await cells();
  const drawn = await draw([...ICONS, NONE]);

  ctx.log(JSON.stringify(drawn));
  ctx.assert.equal(new Set(drawn.map(glyph => glyph.where)).size, drawn.length, 'each icon its own drawing, not a box');
  for (const glyph of drawn.slice(0, ICONS.length)) ctx.assert.ok(glyph.ink > 0.05, `ink in its cell: ${glyph.ink}`);

  const [block, triangle] = await draw(['█', '']);

  ctx.assert.ok(block.ink > 0.99, `a block fills its cell: ${block.ink}`);
  ctx.assert.ok(triangle.ink > 0.4 && triangle.ink < 0.65, `a triangle half of it: ${triangle.ink}`);

  // a prompt as one sees it, for the eye
  await ctx.evaluate(
    `new Promise(done => window.peix.xt(1).write('\\x1b[2J\\x1b[H\\x1b[44;30m \\uf07b ~/widgets \\x1b[42;34m\\ue0b0\\x1b[30m \\ue0a0 main \\x1b[0;32m\\ue0b0\\x1b[0m\\r\\n\\x1b[34m\\ue0b6\\x1b[44;37m \\ue718 22.13 \\x1b[0;34m\\ue0b4\\x1b[0m \\uf408 \\uf418 \\ue7a8 \\uf121 \\u{f02a2} \\ue0c0\\r\\n╭──┬──╮ ▁▂▃▄▅▆▇█ ░▒▓\\r\\n╰──┴──╯ ╔═╦═╗', done))`,
  );

  await ctx.settle();
  await ctx.shot('gpu');

  // the preview under Font (an xterm of its own since 2026-12-17): the drawer's stack, its glyphs, its renderer, its cell
  const preview = () =>
    ctx.evaluate(
      `(({ xt, gpu }) => ({ icons: xt.options.fontFamily.includes('Peix Icons'), glyphs: xt.options.customGlyphs, gpu: !!gpu }))(window.peix.preview())`,
    );

  const cellOf = of => `JSON.stringify(${of}._core._renderService.dimensions.device.cell)`;

  await ctx.evaluate(`document.querySelector('#rail [data-code="Comma"]').click()`);
  await ctx.waitFor(`!!window.peix.preview()?.gpu`, { what: 'the preview, on the GPU' });
  ctx.assert.deepEqual(await preview(), { icons: true, glyphs: true, gpu: true }, 'the preview with both');

  ctx.assert.equal(
    await ctx.evaluate(cellOf('window.peix.preview().xt')),
    await ctx.evaluate(cellOf('window.peix.xt(1)')),
    "the preview's cell the drawer's",
  );

  await ctx.shot('preview');

  // as text: the same stack, the same icons
  await flip('termGpu');
  await ctx.settle();
  await ctx.shot('text');

  ctx.assert.equal((await ctx.peix('gpus()'))[1], false, 'as text');
  ctx.assert.equal((await options()).fontFamily, on.fontFamily, 'in the same stack');
  ctx.assert.deepEqual(await preview(), { icons: true, glyphs: true, gpu: false }, 'the preview as text too');

  await flip('termGpu');
  await ctx.settle();

  // the icons off: the shapes still xterm's, as Windows Terminal has it; the stack without the board's font
  const where = glyphs => glyphs.map(glyph => glyph.where);

  await flip('termIcons');
  await ctx.waitFor(`!window.peix.xt(1).options.fontFamily.includes('Peix Icons')`, { what: 'the stack without them' });
  ctx.assert.equal((await options()).customGlyphs, true, 'the shapes left on');
  await ctx.settle();
  ctx.assert.deepEqual(await cells(), grid, 'the same cells');
  await ctx.shot('glyphs-only');
  ctx.assert.deepEqual(await preview(), { icons: false, glyphs: true, gpu: true }, 'the preview without the icons');
  ctx.assert.deepEqual(where(await draw(['█', '\ue0b0'])), where([block, triangle]), 'the shapes as before');

  // the shapes off too, then the icons on alone
  await flip('termGlyphs');
  ctx.assert.equal((await options()).customGlyphs, false, 'xterm draws none itself');
  ctx.assert.deepEqual(await preview(), { icons: false, glyphs: false, gpu: true }, 'the preview with neither');
  await flip('termIcons');
  await ctx.waitFor(`window.peix.xt(1).options.fontFamily.includes('Peix Icons')`, { what: 'the stack with them' });
  ctx.assert.equal((await options()).customGlyphs, false, 'the shapes left off');
  ctx.assert.deepEqual(where(await draw(ICONS)), where(drawn.slice(0, ICONS.length)), 'the icons as before');
  ctx.assert.deepEqual(await cells(), grid, 'the same cells');

  // both off, over a reload: the icons' file not asked for
  await flip('termIcons');
  await ctx.reload();
  ctx.assert.deepEqual(await switches(), [false, false], 'off outlives a reload');
  ctx.assert.equal(await ctx.evaluate(`${FACE}.status`), 'unloaded', 'and its file is not asked for');
  await ctx.openChat(chat.id);
  await ctx.waitFor(`window.peix.xt(1)?.options.customGlyphs === false`, { what: 'the zsh again, without' });

  // on again
  await flip('termGlyphs');
  await flip('termIcons');
  await ctx.waitFor(`window.peix.xt(1).options.fontFamily.includes('Peix Icons')`, { what: 'both again' });
  ctx.assert.deepEqual(where(await draw(ICONS)), where(drawn.slice(0, ICONS.length)), 'drawn as before');

  return { grid, drawn, block, triangle };
}
