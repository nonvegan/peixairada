// The Nectar card's edges (2026-12-16), each of them once a shoutout sent wrong, twice or to the wrong one. Nectar is the
// fake: you with 50 points, Ada Lopes and Joel Marques at work, anything with `trade` in it doubted. What this checks: the
// finder's people go with the words they were found for, so ⏎ brings in nobody stale; points that are no number are said,
// not made into one; Nectar's doubts are of the very words they were said of, and a letter more puts them away; a send
// whose answer the page never got is, pressed again, that one and not a second; the same again is asked about, and sent
// at your word; what you type while one goes stays; ⏎ held to pick a name sends nothing; a name or a value that does not
// fit is said and the why left as it was; another account signed in finds an empty card.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from '../../lib/testserver.mjs';
import { startFakeNectar } from '../fakes/fakenectar.mjs';

const nectar = await startFakeNectar({
  values: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'],
  people: [
    { username: 'adalopes', full_name: 'Ada Lopes' },
    { username: 'joelm', full_name: 'Joel Marques' },
    { username: 'zedzulu', full_name: 'Zed Zulu' },
    ...['Ash', 'Bay', 'Cam', 'Dee', 'Eli', 'Flo'].map(name => ({
      username: `zed${name.toLowerCase()}`,
      full_name: `Zed ${name}`,
    })),
  ],
  received: [{ from: 'zedzulu', points: 1, value: 'One', text: 'for the demo' }],
  suspicious: 'trade',
});

const SEND = 'POST /recognition-activity';

const readerFile = join(tmpDir('peix-nectar-edges-'), 'reader.json');

writeFileSync(readerFile, JSON.stringify({ reads: { 'steady fix': { why: 'Ada, steady hands' } } }));

export const meta = { server: true, env: { NECTAR_API: nectar.url, FAKEREADER_FILE: readerFile } };

export default async function (ctx) {
  const signIn = token =>
    ctx.server.api('api/nectar/token', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });

  const $ = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const text = selector => ctx.evaluate(`${$(selector)}?.textContent.trim() ?? null`);
  const click = selector => ctx.evaluate(`${$(selector)}.click()`);
  const why = () => ctx.evaluate(`${$('#nxWhy')}.value`);

  const to = () =>
    ctx.evaluate(`[...document.querySelectorAll('#nectarp .nxto')].map(chip => chip.childNodes[1].data)`);

  const send = () => click('#nectarp [data-nx="send"]');
  const there = (selector, what) => ctx.waitFor(`!!${$(selector)}`, { what });

  const enter = (type, extra = {}) =>
    ctx.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...extra });

  /** Someone into To, by the finder. */
  const bring = async (name, full) => {
    await ctx.fill('#nxFind', name);
    await ctx.waitFor(`${$('#nectarp [data-add]')}?.textContent.includes(${JSON.stringify(full)})`, { what: full });
    await click('#nectarp [data-add]');
  };

  const typeIn = async (words, at = '#nxWhy') => {
    await ctx.evaluate(
      `(box => { box.focus(); box.setSelectionRange(box.value.length, box.value.length); })(${$(at)})`,
    );

    for (const letter of words) await ctx.send('Input.insertText', { text: letter });
  };

  try {
    ctx.assert.equal((await signIn(nectar.token)).status, 200);
    await ctx.waitFor(`${$('#sbNectar span')}?.textContent === '50'`, { what: 'the bar' });
    await click('#sbNectar');
    await there('#nxFind', 'the card');

    // the finder: Ada's row goes with the first letter of another name
    await ctx.fill('#nxFind', 'Ada');
    await there('#nectarp [data-add]', 'Ada found');
    const people = nectar.hold('GET /user/tribute-search');

    await ctx.fill('#nxFind', 'Joel');
    ctx.assert.equal(await ctx.evaluate(`!!${$('#nectarp [data-add]')}`), false, 'nobody stale');
    ctx.assert.equal(await text('#nectarp .nxnone'), 'Asking Nectar…');
    await ctx.evaluate(`${$('#nxFind')}.focus()`);
    await enter('keyDown');
    await enter('keyUp');
    ctx.assert.deepEqual(await to(), []);
    await people.reached;
    people.go();
    await there('#nectarp [data-add]', 'Joel found');
    await enter('keyDown');
    await enter('keyDown', { autoRepeat: true });
    await enter('keyUp');
    ctx.assert.deepEqual(await to(), ['Joel Marques']);

    // points: as typed, and said when they are none
    await ctx.fill('#nxWhy', 'for the review');
    await ctx.fill('#nxPts', '1.5');
    ctx.assert.equal(await text('#nectarp .nxnot'), 'Points: a whole number');
    ctx.assert.equal(await ctx.evaluate(`${$('#nectarp [data-nx="send"]')}.disabled`), true);
    await ctx.evaluate(`${$('#nxWhy')}.focus()`);
    await ctx.sleep(200);
    ctx.assert.equal(await ctx.evaluate(`${$('#nxPts')}.value`), '1.5', 'left as it is');
    await ctx.shot('points');
    await ctx.fill('#nxPts', '2');
    ctx.assert.equal(await text('#nectarp .nxgets code'), '@joelm +2 for the review #One');

    // doubts: of those words alone
    await ctx.fill('#nxWhy', 'a fair trade');
    await send();
    await there('#nectarp [data-nx="anyway"]', 'the doubts');
    await ctx.shot('doubts');
    await typeIn('!');
    ctx.assert.equal(await ctx.evaluate(`!!${$('#nectarp .nxwarn')}`), false, 'another shoutout, not doubted yet');
    await send();
    await there('#nectarp [data-nx="anyway"]', 'the doubts of this one');
    ctx.assert.equal(nectar.sent.length, 0);
    await click('#nectarp [data-nx="anyway"]');
    await there('#nectarp .nxsent', 'sent');
    ctx.assert.deepEqual([nectar.sent.length, await why()], [1, '']);

    // the answer lost between the board and the page: pressed again, it is that one
    await bring('Ada', 'Ada Lopes');
    await ctx.fill('#nxWhy', 'for the docs');

    await ctx.evaluate(`(was => {
      window.fetch = async (...args) => {
        const answer = await was(...args);
        if (!/"act":"send"/.test(args[1]?.body || '')) return answer;
        window.fetch = was;
        throw new TypeError('Failed to fetch');
      };
    })(window.fetch)`);

    await send();
    await ctx.waitFor(`/it may have been sent/.test(${$('#nectarp .nxerr')}?.textContent)`, { what: 'not known' });
    ctx.assert.deepEqual([nectar.sent.length, await why()], [2, 'for the docs']);
    await ctx.shot('lost');
    await send();
    await ctx.waitFor(`${$('#nxWhy')}.value === ''`, { what: 'that one' });
    ctx.assert.equal(nectar.sent.length, 2);

    // the same again: asked about, then sent at your word
    await bring('Ada', 'Ada Lopes');
    await ctx.fill('#nxWhy', 'for the docs');
    await send();
    await there('#nectarp [data-nx="again"]', 'asked about');
    ctx.assert.match(await text('#nectarp .nxwarn b'), /^You sent this very one at \d\d:\d\d$/);
    await ctx.shot('again');
    ctx.assert.equal(nectar.sent.length, 2);
    await click('#nectarp [data-nx="again"]');
    await ctx.waitFor(`${$('#nxWhy')}.value === ''`, { what: 'sent again' });
    ctx.assert.equal(nectar.sent.length, 3);

    // what is typed while one goes stays; nothing else is asked over it
    await bring('Ada', 'Ada Lopes');
    await ctx.fill('#nxWhy', 'for the pairing');
    const gate = nectar.hold(SEND);

    await send();
    await gate.reached;
    ctx.assert.equal(await ctx.evaluate(`${$('#nectarp [data-nx="look"]')}.disabled`), true);
    await typeIn(' and more');
    gate.go();
    await ctx.waitFor(`${$('#sbNectar span')}?.textContent !== 'sending…'`, { what: 'sent' });
    ctx.assert.deepEqual([nectar.sent.length, await why(), await to()], [4, 'for the pairing and more', ['Ada Lopes']]);

    // ⏎ held to pick a name: the name, and nothing sent
    await ctx.fill('#nxWhy', '');
    await typeIn('with @joe');
    await there('#nxMention [data-ment]', 'Joel');
    await enter('keyDown');
    for (let held = 0; held < 4; held++) await enter('keyDown', { autoRepeat: true });
    await enter('keyUp');
    await ctx.sleep(300);
    ctx.assert.deepEqual([nectar.sent.length, await why()], [4, 'with Joel ']);
    ctx.assert.deepEqual(await to(), ['Ada Lopes', 'Joel Marques']);

    // no room for the name; no room for a sixth value
    const long = `${'x'.repeat(496)} @jo`;

    await ctx.fill('#nxWhy', long);

    await ctx.evaluate(
      `(box => { box.focus(); box.setSelectionRange(500, 500); box.dispatchEvent(new Event('input', { bubbles: true })); })(${$('#nxWhy')})`,
    );

    await there('#nxMention [data-ment]', 'Joel, again');
    await enter('keyDown');
    await enter('keyUp');
    ctx.assert.equal(await why(), long);
    await ctx.waitFor(`/500 characters at most/.test(document.body.innerText)`, { what: 'said why not' });
    await ctx.fill('#nxWhy', '');
    for (const name of ['Two', 'Three', 'Four', 'Five']) await click(`#nectarp [data-val="${name}"]`);
    await typeIn('good #six ');
    ctx.assert.equal(await why(), 'good #six ');
    await ctx.waitFor(`/5 values at most/.test(document.body.innerText)`, { what: 'said why not' });

    // rewritten by Claude, then for someone else: your own words are back, and no one's rewrite
    await ctx.evaluate(
      `[...document.querySelectorAll('#nectarp [data-drop]')].forEach(() => document.querySelector('#nectarp [data-drop]').click())`,
    );

    await bring('Ada', 'Ada Lopes');
    await ctx.fill('#nxWhy', 'thanks for the steady fix');
    await click('#nectarp [data-nx="improve"]');
    await ctx.waitFor(`${$('#nxWhy')}.value === 'Ada, steady hands'`, { what: 'rewritten' });
    await click('#nectarp [data-drop]');
    ctx.assert.equal(await why(), 'thanks for the steady fix');
    ctx.assert.equal(await ctx.evaluate(`!!${$('#nectarp [data-nx="unimprove"]')}`), false);
    await bring('Joel', 'Joel Marques');
    ctx.assert.equal(await why(), 'thanks for the steady fix', 'yours stay');

    // who ⏎ would pick stays, though Nectar's answer has six before them
    await ctx.fill('#nxWhy', '');
    const names = nectar.hold('GET /user/tribute-search');

    await typeIn('with @zed');
    ctx.assert.equal(await text('#nxMention [aria-selected="true"] b'), 'Zed Zulu');
    await names.reached;
    names.go();
    await ctx.waitFor(`document.querySelectorAll('#nxMention [data-ment]').length === 6`, { what: 'the six' });
    ctx.assert.equal(await text('#nxMention [aria-selected="true"] b'), 'Zed Zulu');

    // another account: none of it is theirs
    const other = nectar.join({ id: 102, username: 'other', full_name: 'Other One', giveable: 7 });

    ctx.assert.equal((await signIn(other)).status, 200);
    await ctx.waitFor(`${$('#sbNectar span')}?.textContent === '7'`, { what: 'their points' });
    if (await ctx.evaluate(`${$('#nectarp')}.hidden`)) await click('#sbNectar');
    await there('#nxWhy', 'their card');
    ctx.assert.deepEqual([await why(), await to(), await text('#nectarp .nxsent')], ['', [], null]);
    ctx.assert.equal(nectar.sent.length, 4);
  } finally {
    await nectar.close();
  }
}
