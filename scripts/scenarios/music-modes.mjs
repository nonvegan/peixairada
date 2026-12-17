// Shuffle and repeat (2026-12-06, later still; js/music.js's musicBtns, musicMode), against the fake Spotify. What this
// checks: in the card, either side of back · play · next, off at first; shuffle turned, said by more than its colour, Up
// next the shuffled one; repeat going off → the whole list → this song → off, two quick presses two steps, the keys staying
// on it; a song on repeat said under the list, and no word of it in Up next; turned on another device, the board follows, the queue too;
// what Spotify does not let be turned greyed or stepped over, a refusal put back; on the bar and under the list a part of
// their own, pressed there with no card; the launcher's rows; under the list every part, for a set kept from before, once;
// on the bar the track's line, for a set kept without it, once.
import { waitFor } from '../../lib/testserver.mjs';
import { startFakeSpotify } from '../fakes/fakespotify.mjs';

const spotify = await startFakeSpotify();

export const meta = {
  server: true,
  fixture: 'auto',
  env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '400' },
  prefs: { musicListParts: ['cover', 'title', 'controls'] }, // as a browser kept them before every part was ticked there
};

export default async function (ctx) {
  const out = {};
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const label = (box, what) => ctx.evaluate(`${find(`${box} [data-m="${what}"]`)}?.getAttribute('aria-label') ?? null`);
  const pressed = box => ctx.evaluate(`${find(`${box} [data-m="shuffle"]`)}?.getAttribute('aria-pressed') ?? null`);
  const dot = sel => ctx.evaluate(`getComputedStyle(${find(sel)}, '::after').borderTopStyle`);

  const set = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

  const parts = list =>
    ctx.evaluate(
      `(() => { const boxes = [...document.querySelectorAll('#musicParts input')]; for (const box of boxes) box.checked = ${JSON.stringify(list)}.includes(box.dataset.part); boxes[0].dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );

  try {
    await ctx.server.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
    });

    const page = await fetch((await ctx.server.post('api/music/login', {})).body.url, { redirect: 'manual' });

    await (await fetch(page.headers.get('location'))).text();
    await ctx.waitFor(`${find('#sbMusic')}?.textContent.includes('Low Tide')`, { what: 'what plays' });

    ctx.assert.equal(
      await ctx.evaluate(`!!${find('#sbMusicCtl [data-m="shuffle"]')}`),
      false,
      'not on the bar unless ticked',
    );

    // the card: either side of back · play · next, both off
    await click('#sbMusic');
    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Sardine Season'`, { what: 'Up next' });

    ctx.assert.deepEqual(
      await ctx.evaluate(`[...document.querySelectorAll('#musicp .mctl > button')].map(el => el.dataset.m)`),
      ['shuffle', 'prev', 'toggle', 'next', 'repeat', 'devices'],
    );

    ctx.assert.deepEqual([await pressed('#musicp'), await label('#musicp', 'repeat')], ['false', 'Repeat: off']);
    ctx.assert.equal(await dot('#musicp [data-m="shuffle"]'), 'none');

    // shuffle: at once, and what is next with it
    const turning = spotify.hold('PUT /v1/me/player/shuffle');

    await click('#musicp [data-m="shuffle"]');
    await turning.reached;
    ctx.assert.equal(await pressed('#musicp'), 'true', 'shown before Spotify answers');
    turning.go();
    ctx.assert.equal(await dot('#musicp [data-m="shuffle"]'), 'solid', 'a dot, not its colour alone');
    await waitFor(() => spotify.player.shuffle_state === true, { what: 'shuffled at Spotify' });
    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Harbour Lights'`, { what: 'the shuffled queue' });

    // repeat: two quick presses are two steps, the keys stay on it
    await ctx.evaluate(
      `(() => { window.__said = []; new MutationObserver(() => { const now = ${find('#musicp [data-m="repeat"]')}?.getAttribute('aria-label'); if (now && now !== __said.at(-1)) __said.push(now); }).observe(${find('#musicp')}, { subtree: true, childList: true, attributes: true }); })()`,
    );

    await ctx.evaluate(`${find('#musicp [data-m="repeat"]')}.focus()`);
    const one = spotify.hold('PUT /v1/me/player/repeat');

    await click('#musicp [data-m="repeat"]');
    ctx.assert.equal(await label('#musicp', 'repeat'), 'Repeat: the whole list');
    await one.reached;
    const two = spotify.hold('PUT /v1/me/player/repeat');

    await click('#musicp [data-m="repeat"]');
    ctx.assert.equal(await label('#musicp', 'repeat'), 'Repeat: this song');
    await ctx.sleep(150);
    ctx.assert.equal(spotify.player.repeat_state, 'off', 'the second waits for the first');
    one.go(); // answered, and a look with it, while the second is still on its way
    await two.reached;
    await ctx.sleep(500);
    ctx.assert.equal(await label('#musicp', 'repeat'), 'Repeat: this song');
    two.go();
    ctx.assert.equal(await ctx.evaluate('document.activeElement.dataset.m'), 'repeat');
    await waitFor(() => spotify.player.repeat_state === 'track', { what: 'this song, on repeat at Spotify' });
    await ctx.waitFor(`${find('#mlist .msay')}?.textContent === 'Nothing queued'`, { what: 'nothing but itself' });

    ctx.assert.deepEqual(
      await ctx.evaluate('__said'),
      ['Repeat: the whole list', 'Repeat: this song'],
      'never back to the first by its answer',
    );

    await ctx.settle();
    out.shotCard = await ctx.shot('card');
    await click('#musicp [data-m="repeat"]');
    await waitFor(() => spotify.player.repeat_state === 'off', { what: 'off again' });
    await ctx.waitFor(`document.querySelectorAll('#mlist .mrow').length === 12`, { what: 'what is next, again' });

    // turned on the phone: the board follows, the queue too
    spotify.player.shuffle_state = false;

    await ctx.waitFor(`${find('#musicp [data-m="shuffle"]')}.getAttribute('aria-pressed') === 'false'`, {
      what: 'off',
    });

    await ctx.waitFor(`${find('#mlist .mrow .qt')}?.textContent === 'Sardine Season'`, { what: 'its own order' });

    // what cannot be turned: shuffle greyed, the whole list stepped over
    spotify.player.actions = { disallows: { toggling_shuffle: true, toggling_repeat_context: true } };
    await ctx.waitFor(`${find('#musicp [data-m="shuffle"]')}.disabled`, { what: 'shuffle greyed' });
    await click('#musicp [data-m="repeat"]');
    ctx.assert.equal(await label('#musicp', 'repeat'), 'Repeat: this song');
    await waitFor(() => spotify.player.repeat_state === 'track', { what: 'the one it may' });
    spotify.player.repeat_state = 'off';
    spotify.player.actions = {};
    await ctx.waitFor(`!${find('#musicp [data-m="shuffle"]')}.disabled`, { what: 'both again' });
    await ctx.waitFor(`${find('#musicp [data-m="repeat"]')}.getAttribute('aria-label') === 'Repeat: off'`);

    // refused: put back, and why
    spotify.premium = false;
    await click('#musicp [data-m="shuffle"]');
    await ctx.waitFor(`!!${find('#musicp .merr')}`, { what: 'why' });
    ctx.assert.equal(await pressed('#musicp'), 'false', 'put back');
    spotify.premium = true;
    await click('#sbMusic'); // no × since 2026-12-11: its segment again

    // the bar: a part of its own, with no card
    await parts(['title', 'modes']);
    await ctx.waitFor(`document.querySelectorAll('#sbMusicCtl button').length === 2`, { what: 'the two alone' });
    await parts(['title', 'controls', 'modes']);
    await ctx.waitFor(`document.querySelectorAll('#sbMusicCtl button').length === 5`, { what: 'all five' });
    await click('#sbMusicCtl [data-m="repeat"]');
    await waitFor(() => spotify.player.repeat_state === 'context', { what: 'the whole list, from the bar' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), true, 'no card');
    await ctx.settle();
    out.shotBar = await ctx.shot('bar', { x: 1000, y: 870, width: 700, height: 43, scale: 2 });

    // under the list: there, as all of it was
    await set('#musicPlace', 'list');
    await ctx.waitFor(`!!${find('#mstrip [data-m="shuffle"]')}`, { what: 'under the list, as the rest' });

    ctx.assert.equal(
      await ctx.evaluate(`document.querySelectorAll('#musicParts input:not(:checked)').length`),
      0,
      'every part is ticked there',
    );

    await click('#mstrip [data-m="repeat"]');

    await ctx.waitFor(`${find('#mstrip .msnext')}?.textContent === 'Next · this song, on repeat'`, {
      what: 'said there',
    });

    await click('#mstrip [data-m="shuffle"]');
    await waitFor(() => spotify.player.shuffle_state, { what: 'shuffled from there' });
    ctx.assert.equal(await ctx.evaluate(`${find('#musicp')}.hidden`), true, 'no card');
    await ctx.settle();
    out.shotStrip = await ctx.shot('strip', { x: 0, y: 700, width: 390, height: 213, scale: 2 });

    // unticked, it is so after a reload too
    await parts('cover bars title artist album device progress time controls volume next'.split(' '));
    await ctx.reload();
    await ctx.waitFor(`!!${find('#mstrip [data-m="toggle"]')}`, { what: 'the player, loaded again' });
    ctx.assert.equal(await ctx.evaluate(`!!${find('#mstrip [data-m="shuffle"]')}`), false, 'unticked stays so');

    // the bar's, as a browser kept them before the track's line came with them: it has it, the rest as it was; unticked
    // then, it is gone for good
    await ctx.evaluate(
      `(() => { const key = 'peixairada-prefs'; localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), musicPlace: 'right', musicSets: true, musicParts: ['title', 'time'] })); })()`,
    );

    await ctx.reload();
    await ctx.waitFor(`!!${find('#sbMusic .mln i')}?.style.transform`, { what: "the track's line, on the bar" });
    ctx.assert.equal(await ctx.evaluate(`${find('#sbMusic')}.dataset.parts`), 'title progress time');
    await parts(['title', 'time']);
    await ctx.reload();
    await ctx.waitFor(`${find('#sbMusic')}?.dataset.parts === 'title time'`, { what: 'the bar, loaded again' });

    // the launcher
    await ctx.key('KeyL');
    await ctx.waitFor(`${find('#pick')}.open`, { what: 'the launcher' });

    await ctx.evaluate(
      `(() => { const box = ${find('#pickq')}; box.value = '> repeat'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );

    out.rows = await ctx.evaluate(`[...document.querySelectorAll('#picklist .pkrow .n')].map(el => el.textContent)`);

    ctx.assert.ok(
      out.rows.some(row => row.startsWith('Stop repeating the music')),
      JSON.stringify(out.rows),
    );

    ctx.assert.ok(!out.rows.some(row => row.startsWith('Repeat this song')), 'not what it is already');
    return out;
  } finally {
    await spotify.close();
  }
}
