// YouTube Music's tab in the Mac app (2026-12-06), with the app's bridge faked, and then the shell's own script run on a
// stand-in for YouTube Music's page. What this checks: in the app *Open YouTube Music* is a tab of the pane beside the chat,
// a note for its mark; it is in the next chat's strip too, one tab and not two, and does not hold that chat's column split;
// what the shell says it plays (`window.peixMusic`) is the server's, so the segment and the card show it with a volume and
// a place to seek to; a press goes back to the shell as a `music` message; a page reloaded asks the tab what it plays;
// Google's sign-in stays in the tab while any other link out goes to the browser; its × takes it out of every strip and
// tells the shell to let its view go, as picking another source does. Then `musicScript`, read out of mac/Sources/Music.swift
// as it stands and run in a world of its own, as WebKit would: what plays, play · pause · seek · volume on the page's video,
// next and back on its buttons, and nothing at all on another host's page in that view. The Swift round it is not run here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { waitFor } from '../../lib/testserver.mjs';

export const meta = { server: true, fixture: 'auto', env: { MUSIC_POLL_MS: '300' }, prefs: { pagesOut: true } };

const TAB = 'music:https://music.youtube.com/';

const SAID = {
  title: 'Low Tide',
  artist: 'The Sardines',
  album: 'Harbour',
  art: '',
  playing: true,
  ms: 42_000,
  durationMs: 187_000,
  volume: 70,
};

export default async function (ctx) {
  const [one, two] = ctx.fixture.chats;
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);

  const posts = type =>
    ctx.evaluate(`JSON.stringify(window.__posts.filter(m => m.type === '${type}'))`).then(JSON.parse);

  const pane = async () => (await posts('pane')).at(-1);

  const told = async () =>
    (await posts('music')).map(({ do: what, value }) => (value == null ? what : `${what} ${value}`));

  const say = said => ctx.evaluate(`window.peixMusic(${JSON.stringify(JSON.stringify(said))})`);
  const tabsIn = () => ctx.evaluate(`[...document.querySelectorAll('.ptab[data-tab]')].map(el => el.dataset.tab)`);
  const split = () => ctx.evaluate(`!!${find('main.split')}`);

  await ctx.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__posts = []; window.webkit = { messageHandlers: { hub: { postMessage: m => window.__posts.push(m) } } };`,
  });

  await ctx.reload();

  await ctx.server.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music: { source: 'youtube' } }),
  });

  await ctx.waitFor(`window.peix.state().music?.source === 'youtube' || !!${find('#sbMusic')}`, { what: 'the source' });

  // opened from the card: a tab beside the chat, the pane told its page
  await ctx.openChat(one.id);
  await click('#sbMusic');
  await ctx.waitFor(`!!${find('#musicp [data-m="home"]')}`, { what: 'the card, with nothing playing' });
  ctx.assert.match(await ctx.evaluate(`${find('#musicp .mnone p')}.textContent`), /in a tab here/);
  await click('#musicp [data-m="home"]');
  await ctx.waitFor(`window.peix.state().tab === '${TAB}'`, { what: 'its tab, in front' });
  ctx.assert.equal(await split(), true, 'beside the chat');

  const shown = await waitFor(async () => ((await pane())?.panes.length ? pane() : null), { what: 'the pane, up' });

  ctx.assert.deepEqual(shown.keys, [TAB]);
  ctx.assert.equal(shown.panes[0].key, TAB);
  ctx.assert.ok(shown.panes[0].width > 200 && shown.panes[0].height > 200, 'in a half of the column');

  ctx.assert.equal(
    await ctx.evaluate(`!!${find(`#ptabsB .ptab[data-tab="${TAB}"] .x`)}`),
    true,
    'its strip, and its ×',
  );

  // what it plays, said by the shell: the segment, the card
  await say(SAID);
  await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, on the bar' });
  await click('#sbMusic');
  await ctx.waitFor(`${find('#musicp [data-m="volume"]')}?.value === '70'`, { what: 'the card, with its volume' });
  ctx.assert.equal(await ctx.evaluate(`${find('#musicp .mon')}.textContent`), 'on the board’s tab');
  ctx.assert.equal(await ctx.evaluate(`${find('#musicp [data-m="seek"]')}.disabled`), false);
  ctx.assert.deepEqual((await pane()).panes, [], 'the page down under the card, as under a dialog');
  await ctx.settle();
  out.shotCard = await ctx.shot('card');

  // the remote: to the server, and back to the shell
  await click('#musicp [data-m="toggle"]');
  await waitFor(async () => (await told()).includes('pause'), { what: 'pause, to the shell' });
  await say({ ...SAID, playing: false });
  await ctx.waitFor(`!!${find('#sbMusic .meq.still')}`, { what: 'paused, the bars still' });
  await click('#musicp [data-m="next"]');

  await ctx.evaluate(
    `(() => { const el = ${find('#musicp [data-m="volume"]')}; el.value = '25'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );

  await waitFor(async () => (await told()).includes('volume 25'), { what: 'the volume, to the shell' });
  ctx.assert.ok((await told()).includes('next'));
  await ctx.evaluate('document.body.click()');
  await ctx.settle();
  out.shotTab = await ctx.shot('tab');

  // the next chat: in its strip, one tab, and its column whole
  await ctx.openChat(two.id);
  await ctx.waitFor(`!!${find(`.ptab[data-tab="${TAB}"]`)}`, { what: "the next chat's strip has it" });
  ctx.assert.equal(await split(), false, 'a chat it was not put beside is not split for it');
  ctx.assert.deepEqual(await tabsIn(), ['chat', TAB]);
  ctx.assert.equal(await ctx.evaluate(`!!${find(`.ptab[data-tab="${TAB}"] .mnote`)}`), true, 'a note its mark');
  ctx.assert.deepEqual((await pane()).keys, [TAB], 'kept: the shell may not let it go');
  await ctx.settle();
  out.shotNext = await ctx.shot('next-chat');

  // opened again, from the launcher's own: the tab it is, no second
  await ctx.cmd('Comma');
  await ctx.evaluate(`${find('#musicYtOpen')}.click()`);
  await ctx.waitFor(`window.peix.state().tab === '${TAB}'`, { what: 'the tab it is' });
  ctx.assert.deepEqual(await tabsIn(), ['chat', TAB]);

  // Google's sign-in is the tab's; any other link out, the browser's as Links says
  const goesOut = url => ctx.evaluate(`window.peixLinkOut(${JSON.stringify(url)})`);

  ctx.assert.equal(await goesOut('https://accounts.google.com/ServiceLogin?x=1'), false);
  ctx.assert.equal(await goesOut('https://accounts.google.com.evil.test/'), true);
  ctx.assert.equal(await goesOut('https://example.com/'), true);

  // the page reloaded: the tab is kept, and asked what it plays
  await ctx.reload();
  await ctx.waitFor(`window.__posts.some(m => m.type === 'music' && m.do === 'say')`, { what: 'the tab asked' });
  await say(SAID);
  await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, after a reload' });

  // its ×: out of every strip, the shell told, the server with no tab
  await ctx.openChat(two.id);
  await ctx.waitFor(`!!${find(`.ptab[data-tab="${TAB}"] .x`)}`, { what: 'its ×' });
  await click(`.ptab[data-tab="${TAB}"] .x`);
  await waitFor(async () => (await told()).includes('close'), { what: 'the shell told to let it go' });
  ctx.assert.deepEqual((await pane()).keys, []);
  await waitFor(async () => (await ctx.server.api('api/music')).body.track === null, { what: 'nothing plays' });
  await say(SAID);
  await ctx.sleep(300);
  ctx.assert.equal((await ctx.server.api('api/music')).body.track, null, 'a word from a tab closed is none');
  await ctx.openChat(one.id);
  await ctx.waitFor(`!${find(`.ptab[data-tab="${TAB}"]`)}`, { what: 'gone from the first chat too' });
  ctx.assert.equal(await split(), false, 'and the split it made');

  // another source picked closes it
  await click('#sbMusic');
  await click('#musicp [data-m="home"]');
  await ctx.waitFor(`window.peix.state().tab === '${TAB}'`, { what: 'open again' });
  const closes = (await told()).filter(what => what === 'close').length;

  await ctx.server.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music: { source: 'youtube', off: true } }),
  });

  await waitFor(async () => (await told()).filter(what => what === 'close').length === closes + 1, {
    what: 'music off: the tab closed',
  });

  out.script = await theScript(ctx);
  return out;
}

/** The script the shell puts in the tab, on a page at YouTube Music's address with its player bar and a video. */
async function theScript(ctx) {
  const swift = readFileSync(fileURLToPath(new URL('../../mac/Sources/Music.swift', import.meta.url)), 'utf8');
  const script = /static let musicScript = """\n([\s\S]*?)\n\s*"""/.exec(swift)?.[1];

  ctx.assert.ok(script, 'musicScript, in Music.swift');
  ctx.assert.ok(!script.includes('\\'), 'as Swift reads it: no escape in it');

  // a minute of near silence, for the video to play
  const wav = Buffer.alloc(44 + 8000 * 60, 128);

  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(8000 * 60, 40);

  const page = `<!doctype html><title>YouTube Music</title><video id="v"></video><ytmusic-player-bar>
    <button class="previous-button style-scope ytmusic-player-bar" onclick="pressed.push('prev')"></button>
    <button class="next-button style-scope ytmusic-player-bar" onclick="pressed.push('next')"></button></ytmusic-player-bar>
    <script>window.pressed = [];
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob('${wav.toString('base64')}'), c => c.charCodeAt(0))], { type: 'audio/wav' }));
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Low Tide', artist: 'The Sardines', album: 'Harbour',
      artwork: [{ src: 'https://lh3.example/60', sizes: '60x60' }, { src: 'https://lh3.example/544', sizes: '544x544' }] });</script>`;

  ctx.on('Fetch.requestPaused', ({ requestId, request }) => {
    ctx.log(`answered here: ${request.url}`);

    ctx.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }],
      body: Buffer.from(page).toString('base64'),
    });
  });

  await ctx.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }); // nothing goes out

  /** The page at an address, the script run in a world of its own with the shell's handler in it. */
  const open = async url => {
    await ctx.send('Page.navigate', { url });
    await ctx.waitFor(`document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`, { what: url });
    const frameId = (await ctx.send('Page.getFrameTree')).result.frameTree.frame.id;
    const world = await ctx.send('Page.createIsolatedWorld', { frameId, worldName: 'peixMusic' });

    const run = async expression => {
      const { result: answer } = await ctx.send('Runtime.evaluate', {
        contextId: world.result.executionContextId,
        expression,
        userGesture: true,
        awaitPromise: true,
        returnByValue: true,
      });

      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description);
      return answer.result.value;
    };

    await run(
      `window.said = []; window.webkit = { messageHandlers: { peixMusic: { postMessage: body => said.push(JSON.parse(body)) } } }; 0`,
    );

    await run(`${script}\n0`);
    return run;
  };

  const run = await open('https://music.youtube.com/');
  const last = () => run('said.at(-1)');
  const first = await last();

  ctx.assert.deepEqual(
    { title: first.title, artist: first.artist, album: first.album, art: first.art, playing: first.playing },
    { title: 'Low Tide', artist: 'The Sardines', album: 'Harbour', art: 'https://lh3.example/544', playing: false },
    "the page's own media session, its biggest cover",
  );

  ctx.assert.equal(await ctx.evaluate('typeof window.peixMusicDo'), 'undefined', 'the page itself cannot reach it');
  await run(`peixMusicDo('play', 0)`);
  await waitFor(async () => (await last()).playing, { what: 'playing' });
  await waitFor(async () => (await last()).durationMs === 60_000, { what: 'its length' });
  await run(`peixMusicDo('seek', 30000)`);
  const at = await waitFor(async () => ((await last()).ms >= 30_000 ? last() : null), { what: 'moved along' });

  ctx.assert.ok(at.ms < 40_000, String(at.ms));
  await run(`peixMusicDo('volume', 25)`);
  await waitFor(async () => (await last()).volume === 25, { what: 'turned down' });
  await run(`peixMusicDo('pause', 0)`);
  await waitFor(async () => !(await last()).playing, { what: 'paused' });
  await ctx.sleep(600); // a command's own word, a moment after it
  const count = await run('said.length');

  await ctx.sleep(2300);
  ctx.assert.equal(await run('said.length'), count, 'paused, with nothing new: nothing said');
  await run(`peixMusicDo('next', 0); peixMusicDo('prev', 0)`);
  ctx.assert.deepEqual(await ctx.evaluate('window.pressed'), ['next', 'prev'], "the page's own buttons");
  const other = await open('https://accounts.google.com/');

  ctx.assert.equal(await other('said.length'), 0, 'another host in the same view: nothing said');
  return { said: count, at: at.ms };
}
