// YouTube Music in a browser's board on Linux (2026-12-06), its player on a fake session bus (scripts/fakes/fakebusctl.mjs).
// What this checks: picked in Settings › Music, the rows that are Spotify's alone (the app's ID, the sign-in and its
// callback's mark, how to make an app) are gone, and a row of its own says there is no player and opens the page in the
// browser; a browser playing on the bus is found — the row, the segment, the card, its cover a file a browser left in the
// temp folder —; the card has no Up next, no devices and, for Chromium, no volume, and Reduce is not offered for a question;
// play · pause and next reach the player; under the chat list, no volume, no Next and no queue asked; its desktop app has a volume, and then the card does too; nothing playing, the
// card says how to have it; back to Spotify, its rows are back.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir, waitFor } from '../../lib/testserver.mjs';
import { fakeBus } from '../fakes/fakebusctl.mjs';

export const meta = { server: true, fixture: 'auto', env: { MUSIC_POLL_MS: '300' } };

const CHROMIUM = 'org.mpris.MediaPlayer2.chromium.instance42';
const APP = 'org.mpris.MediaPlayer2.YoutubeMusic';
const SPOTIFYS = ['#musicIdRow', '#musicSignRow', '#musicListen', '#musicHow'];

export default async function (ctx) {
  const out = {};
  const bus = fakeBus(ctx.server.env);
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const text = sel => ctx.evaluate(`${find(sel)}?.textContent ?? null`);
  const seen = sel => ctx.evaluate(`!!${find(sel)}?.offsetParent`);

  const pick = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

  // the cover: a picture drawn here, left as Chromium leaves one — a file with no extension in the temp folder
  const cover = join(tmpDir('peix-cover-'), '.org.chromium.Chromium.a1b2c3');

  const png = await ctx.evaluate(
    `(() => { const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#1c7c7d'; g.fillRect(0, 0, 160, 160); g.fillStyle = '#ffd166'; g.beginPath(); g.arc(80, 80, 42, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; })()`,
  );

  writeFileSync(cover, Buffer.from(png, 'base64'));
  const artUrl = pathToFileURL(cover).href;

  const tracks = [
    { title: 'Low Tide', artist: 'The Sardines', album: 'Harbour', lengthMs: 187_000, artUrl },
    { title: 'Kelp Forest', artist: 'The Sardines', album: 'Harbour', lengthMs: 201_000, artUrl },
  ];

  // picked: Spotify's rows gone, its own in their place
  await click('#sbMusic');
  await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: 'Settings › Music' });
  await pick('#musicSrc', 'youtube');
  await ctx.waitFor(`!${find('#musicYtRow')}.hidden`, { what: 'its row' });

  for (const sel of SPOTIFYS) ctx.assert.equal(await seen(sel), false, `${sel}: Spotify's alone`);

  await ctx.waitFor(`/^Play YouTube Music in a browser/.test(${find('#musicYtSay')}.textContent)`, {
    what: 'how to have a player',
  });

  ctx.assert.equal(await text('#musicYtWord'), 'No player yet');
  await ctx.settle();
  out.shotNone = await ctx.shot('settings-none');

  // its page, in the browser: not a tab of the board's
  await ctx.evaluate('window.open = url => { window.__opened = url; }');
  await click('#musicYtOpen');
  ctx.assert.equal(await ctx.evaluate('window.__opened'), 'https://music.youtube.com/');

  // the card with no player: how to have one, and no buttons that could press nothing
  await ctx.evaluate(`${find('#settings')}.close()`);
  await click('#sbMusic');
  await ctx.waitFor(`!${find('#musicp')}.hidden && !!${find('#musicp [data-m="home"]')}`, { what: 'the card' });
  ctx.assert.match(await text('#musicp .mnone p'), /^Play YouTube Music in a browser or its app/);
  ctx.assert.equal(await seen('#musicp .mctl'), false);
  await ctx.settle();
  out.shotCardNone = await ctx.shot('card-none');

  // a browser plays: the segment, the card
  bus.set(CHROMIUM, { Identity: 'Chromium', tracks, positionMs: 42_000, deaf: true });
  await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, on the bar' });
  await ctx.waitFor(`${find('#musicp .mcover img')}?.src.startsWith('blob:')`, { what: 'its cover, off the disk' });

  ctx.assert.equal(await text('#musicp .mhd b'), 'YouTube Music');
  ctx.assert.equal(await text('#musicp .mon'), 'on Chromium');

  for (const sel of ['.mlow', '.mheart', '[data-m="devices"]', '[data-m="volume"]']) {
    ctx.assert.equal(await seen(`#musicp ${sel}`), false, `${sel}: not its to do`);
  }

  await ctx.settle();
  out.shotCard = await ctx.shot('card');

  // the remote reaches the player
  await click('#musicp [data-m="toggle"]');
  await waitFor(() => bus.player(CHROMIUM).PlaybackStatus === 'Paused', { what: 'paused' });
  await ctx.waitFor(`!!${find('#sbMusic .meq.still')}`, { what: 'the bars still' });
  await ctx.key('KeyQ');
  await waitFor(() => bus.player(CHROMIUM).PlaybackStatus === 'Playing', { what: '⌥⌘Q again: playing' });
  await click('#musicp [data-m="next"]');
  await ctx.waitFor(`${find('#musicp .mtt')}?.textContent === 'Kelp Forest'`, { what: 'the next track' });

  await ctx.evaluate(
    `(() => { const el = ${find('#musicp [data-m="seek"]')}; el.value = '90000'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );

  await waitFor(() => bus.player(CHROMIUM).positionMs === 90_000, { what: 'moved along' });

  // under the chat list: the same player, without what its source has nothing for, and nothing asked of it
  await ctx.evaluate(`document.body.click()`);
  await pick('#musicPlace', 'list');
  await ctx.waitFor(`${find('#mstrip .mst b')}?.textContent === 'Kelp Forest'`, { what: 'under the list' });
  for (const sel of ['.mvol', '.msnext']) ctx.assert.equal(await seen(`#mstrip ${sel}`), false, `${sel}: not there`);
  ctx.assert.equal(await ctx.evaluate(`${find('#mstrip [data-m="seek"]')}.disabled`), false);
  await ctx.settle();
  out.shotStrip = await ctx.shot('strip');

  ctx.assert.equal(
    await ctx.evaluate(
      `performance.getEntriesByType('resource').filter(one => one.name.includes('/api/music/queue')).length`,
    ),
    0,
    'no queue asked of a source that has none to say',
  );

  await pick('#musicPlace', 'right');

  // a question: no Reduce for a player that has no volume to give
  await ctx.cmd('Comma');
  await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: 'the settings again' });
  ctx.assert.equal(await text('#musicYtWord'), 'Playing in Chromium');
  ctx.assert.equal(await ctx.evaluate(`${find('#musicAsk option[value="lower"]')}.disabled`), true);
  await pick('#musicAsk', 'pause');
  await ctx.waitFor(`!${find('#musicResumeRow')}.classList.contains('off')`, { what: 'Full pause' });
  await ctx.settle();
  out.shotSettings = await ctx.shot('settings-playing');

  // its desktop app has a volume: the card too, and Reduce with it
  bus.drop(CHROMIUM);
  bus.set(APP, { Identity: 'YouTube Music', tracks, Volume: 0.8 });
  await ctx.waitFor(`${find('#musicYtWord')}.textContent === 'Playing in YouTube Music'`, { what: 'its app' });
  ctx.assert.equal(await ctx.evaluate(`${find('#musicAsk option[value="lower"]')}.disabled`), false);
  await ctx.evaluate(`${find('#settings')}.close()`);
  await click('#sbMusic');
  await ctx.waitFor(`${find('#musicp [data-m="volume"]')}?.value === '80'`, { what: 'the volume' });
  ctx.assert.equal(await seen('#musicp [data-m="volume"]'), true);

  await ctx.evaluate(
    `(() => { const el = ${find('#musicp [data-m="volume"]')}; el.value = '30'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );

  await waitFor(() => bus.player(APP).Volume === 0.3, { what: 'turned down' });
  await ctx.settle();
  out.shotApp = await ctx.shot('card-app');
  await ctx.evaluate(`document.body.click()`);

  // Spotify again: its rows back
  await ctx.cmd('Comma');
  await pick('#musicSrc', 'spotify');
  await ctx.waitFor(`${find('#musicYtRow')}.hidden && !${find('#musicIdRow')}.hidden`, { what: "Spotify's rows" });
  for (const sel of SPOTIFYS) ctx.assert.equal(await seen(sel), true, sel);
  return out;
}
