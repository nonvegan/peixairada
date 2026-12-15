// The board's colour picker previews reach the running Dock icon. Reset restores the bundled artwork.
import { waitFor } from '../../lib/testserver.mjs';

export const meta = {};

export default async function (ctx) {
  await ctx.board();
  const icon = () => ctx.ask('dockIcon');
  const bundled = await icon();

  for (const [look, accent] of [
    ['dark', '#3794ff'],
    ['light', '#3794ff'],
    ['light', '#a42c82'],
  ]) {
    const before = await icon();

    await ctx.js(
      `document.querySelector('#lookPick [data-look="${look}"]').click(); window.peix.colors({accent:'${accent}'}); return true`,
    );

    await ctx.until(
      `document.documentElement.dataset.theme === '${look}' && document.documentElement.hasAttribute('data-logo-accent')`,
      'accent on the board',
    );

    await waitFor(async () => (await icon()) !== before, { what: `Dock icon for ${look} ${accent}` });
  }

  await ctx.js('window.peix.colors(null); return true');
  await ctx.until("!document.documentElement.hasAttribute('data-logo-accent')", 'accent cleared');
  await waitFor(async () => (await icon()) === bundled, { what: 'the bundled icon after reset' });
}
