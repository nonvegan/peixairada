// The board as the speaker (2026-12-06, the SDK version), against a fake Spotify and a stand-in for its Web Playback SDK
// (scripts/fakes/fakespotify.mjs). What this checks: Settings › Music › Play on, *This board*, makes the player's frame
// — on the music origin, cross-origin to the board — whose SDK connects with a token the server gave it, and the device
// it makes is where Spotify moves the music (the frame let play first, `activateElement`); what plays here reaches the
// segment and the card (*on this board*) from the SDK's own events; the card's play · pause and next go to the frame's
// player, not Spotify's Web API; no access token is ever in the board's page — its markup, its state, its storage; Play
// on set back to your devices lets the frame go. Refused by Spotify, the frame is made again by itself, with another
// token; refused for good, the row says what to check and Try again starts over.
import { createServer } from 'node:http';
import { waitFor } from '../../lib/testserver.mjs';
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();

const port = await new Promise(resolve => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const free = /** @type {import('node:net').AddressInfo} */ (probe.address()).port;

    probe.close(() => resolve(free));
  });
});

export const meta = {
  server: true,
  fixture: 'auto',
  env: {
    SPOTIFY_API: spotify.url,
    SPOTIFY_ACCOUNTS: spotify.url,
    SPOTIFY_REDIRECT_PORT: String(port),
    SPOTIFY_SDK_URL: `${spotify.url}/sdk.js`,
    MUSIC_POLL_MS: '400',
  },
};

export default async function (ctx) {
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);

  const pick = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

  try {
    // set up and signed in, as a browser would go through Spotify's page
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    const login = await ctx.server.post('api/music/login', {});
    const page = await fetch(login.body.url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays, on the bar' });

    // Play on: this board
    await ctx.cmd('Comma');
    await ctx.waitFor(`${find('#settings')}.open`, { what: 'the settings' });
    await click('#stMusic');

    await ctx.waitFor(`!${find('#spMusic')}.hidden && !${find('#musicHereRow')}.classList.contains('off')`, {
      what: 'Play on, open to a signed-in board',
    });

    await pick('#musicHere', 'board');
    await ctx.waitFor(`!!${find('#mframe')}`, { what: 'the player’s frame' });

    out.frame = await ctx.evaluate(
      `(() => { const frame = ${find('#mframe')}; const at = new URL(frame.src); return { origin: at.origin, path: at.pathname, allow: frame.allow, crossOrigin: frame.contentDocument === null }; })()`,
    );

    ctx.assert.equal(out.frame.origin, `http://127.0.0.1:${port}`, 'the music origin');
    ctx.assert.equal(out.frame.path, '/player');
    ctx.assert.equal(out.frame.crossOrigin, true, 'the board cannot reach into it, nor it into the board');
    await waitFor(() => spotify.sdkDevice, { what: 'the SDK connected, with a token the server gave the frame' });

    await waitFor(() => spotify.devices.find(device => device.id === spotify.sdkDevice)?.is_active, {
      what: 'Spotify moved the music to this board',
    });

    ctx.assert.equal(spotify.devices.find(device => device.id === spotify.sdkDevice).name, 'peixAIrada');
    ctx.assert.ok(spotify.activated >= 1, 'the frame was let play (activateElement) before the move');

    await ctx.waitFor(`${find('#musicHereSay')}.textContent.startsWith('Playing here')`, {
      what: 'Settings says it plays here',
    });

    out.hereSay = await ctx.evaluate(`${find('#musicHereSay')}.textContent`);
    await ctx.settle();
    out.shotSettings = await ctx.shot('settings');
    await ctx.evaluate(`${find('#settings')}.close()`);

    // the card: on this board
    await click('#sbMusic');

    await ctx.waitFor(`!${find('#musicp')}.hidden && ${find('#musicp .mon')}?.textContent === 'on this board'`, {
      what: 'the card, on this board',
    });

    await ctx.settle();
    out.shotCard = await ctx.shot('card');

    // its presses go to the frame's player, not the Web API
    const webPauses = spotify.calls['PUT /v1/me/player/pause'] || 0;
    const webNexts = spotify.calls['POST /v1/me/player/next'] || 0;

    await click('#musicp [data-m="toggle"]');
    await waitFor(() => spotify.player.is_playing === false, { what: 'paused by the frame' });
    await ctx.waitFor(`!!${find('#sbMusic .meq.still')}`, { what: 'the bars still, from the SDK’s word' });
    await click('#musicp [data-m="toggle"]');
    await ctx.waitFor(`!!${find('#sbMusic .meq:not(.still)')}`, { what: 'playing again' });
    await click('#musicp [data-m="next"]');
    await ctx.waitFor(`${find('#musicp .mtt')}?.textContent === 'Sardine Season'`, { what: 'the next track' });
    ctx.assert.equal(spotify.calls['PUT /v1/me/player/pause'] || 0, webPauses, 'no pause through the Web API');
    ctx.assert.equal(spotify.calls['POST /v1/me/player/next'] || 0, webNexts, 'no next through the Web API');

    // a song picked on the card, down the queue, plays here too: the Web API's, and the frame's player follows
    await ctx.waitFor(`document.querySelectorAll('#mlist .mrow').length === 12`, { what: 'Up next' });
    ctx.assert.equal(await ctx.evaluate(`!!${find('#musicp .mar .mlk')}`), true, 'the artist is a link here too');

    await ctx.evaluate(
      `[...document.querySelectorAll('#mlist .mgo')].find(el => el.querySelector('.qt').textContent === 'Tidepool').click()`,
    );

    await ctx.waitFor(`${find('#musicp .mtt')}?.textContent === 'Tidepool'`, { what: 'the song picked' });
    ctx.assert.equal(spotify.devices.find(device => device.is_active).id, spotify.sdkDevice, 'still on this board');

    // Spotify's script in the frame speaks for itself: what it says is drawn as the letters it is, of no shape or not
    const tag = '<img src=x class=evil onerror="window.evil=1">';

    spotify.sdkSays = {
      peixPlayer: 1,
      type: 'state',
      now: {
        paused: false,
        position: '1"',
        track: {
          id: { odd: 1 },
          uri: 'javascript:window.evil=1',
          title: `Cod ${tag}`,
          artist: `Hake ${tag}`,
          artists: 'no list',
          album: { odd: 1 },
          albumUri: `" class="evil`,
          durationMs: '9" class="evil" onfocus="window.evil=1',
        },
      },
    };

    await ctx.waitFor(
      `${find('#musicp .mtt')}?.textContent.startsWith('Cod <img') && ${find('#musicp .mar')}.textContent.startsWith('Hake <img') && ${find('#musicp [data-m="seek"]')}.max === '0'`,
      { what: 'the SDK’s own words, as letters' },
    );

    ctx.assert.deepEqual(
      await ctx.evaluate(`[document.querySelectorAll('.evil, [onfocus], [onerror]').length, window.evil ?? null]`),
      [0, null],
      'and nothing more than letters',
    );

    spotify.sdkSays = null;
    await ctx.waitFor(`${find('#musicp .mtt')}?.textContent === 'Tidepool'`, { what: 'the song again' });

    // no access token anywhere in the board's page
    const seen = await ctx.evaluate(`(() => {
      let state = '';

      try {
        state = JSON.stringify(peix.state()) + JSON.stringify(peix.prefs());
      } catch {}

      return document.documentElement.outerHTML + JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + state;
    })()`);

    ctx.assert.ok(spotify.accessTokens.length > 0);

    ctx.assert.ok(
      !spotify.accessTokens.some(token => seen.includes(token)),
      'no access token in the board page’s markup, state or storage',
    );

    // back to your devices: the frame goes
    await ctx.evaluate(`document.body.click()`);
    await ctx.cmd('Comma');
    await ctx.waitFor(`${find('#settings')}.open && !${find('#spMusic')}.hidden`, { what: 'the settings, on Music' });
    await pick('#musicHere', 'devices');
    await ctx.waitFor(`!${find('#mframe')}`, { what: 'the frame let go' });
    out.devicesSay = await ctx.evaluate(`${find('#musicHereSay')}.textContent`);

    // refused once: made again by itself, with another token
    const say = `${find('#musicHereSay')}.textContent`;

    spotify.sdkTokens.length = 0;
    spotify.refuseSdk = 1;
    await pick('#musicHere', 'board');
    await ctx.waitFor(`${say}.includes('trying again')`, { what: 'the refusal, tried again' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicHereAgain')}.hidden`), true, 'nothing to press meanwhile');
    await ctx.waitFor(`${say}.startsWith('Playing here')`, { what: 'playing here after a refusal' });
    ctx.assert.equal(spotify.sdkTokens.length, 2);
    ctx.assert.notEqual(spotify.sdkTokens[0], spotify.sdkTokens[1], 'a token anew');

    // refused for good: three tries, then what to check and a button, which starts over
    await pick('#musicHere', 'devices');
    await ctx.waitFor(`!${find('#mframe')}`, { what: 'the frame let go again' });
    spotify.sdkTokens.length = 0;
    spotify.refuseSdk = 3;
    await pick('#musicHere', 'board');

    await ctx.waitFor(`${say}.includes('Web Playback SDK is ticked') && !${find('#musicHereAgain')}.hidden`, {
      what: 'the refusal said, and Try again',
      timeout: 15_000,
    });

    ctx.assert.equal(spotify.sdkTokens.length, 3, 'three tries');
    await ctx.settle();
    out.shotRefused = await ctx.shot('refused');
    await click('#musicHereAgain');
    await ctx.waitFor(`${say}.startsWith('Playing here')`, { what: 'playing here, tried again by hand' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicHereAgain')}.hidden`), true, 'the button gone');
    await pick('#musicHere', 'devices');
    await ctx.waitFor(`!${find('#mframe')}`, { what: 'the frame let go at the end' });
    return out;
  } finally {
    await spotify.close();
  }
}
