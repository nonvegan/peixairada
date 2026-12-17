// Nectar's shoutouts (2026-12-10): the setup's nectar (cleanSetup), what the board reads in a shoutout's text and writes
// into one, the month's end, a GitHub person matched to a colleague by name — and end to end against a fake Nectar
// (scripts/fakes/fakenectar.mjs): the token kept in its file and never handed to the page, your points and what came to
// you, the first look silent and a new shoutout an alert, people matched by their GitHub names, a shoutout sent as
// Nectar's web app sends it (its doubts said first, sent again only when told) and undone, a line drafted by claude -p,
// an expired token traded for a new one, a sign-out said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { startFakeGitHub } from '../scripts/fakes/fakegithub.mjs';
import { fakeToken, startFakeNectar } from '../scripts/fakes/fakenectar.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';

const { cleanSetup, commandOf, matchOf, monthEndDue, nameKey, parseCommand, tokenMade, whyText } =
  await import('../server.mjs');

test('cleanSetup: Nectar on or off, its drafts and alerts, the usual points and value', () => {
  assert.deepEqual(cleanSetup({ nectar: { points: 5, value: '#Craft', drafts: false } }, true).setup.nectar, {
    points: 5,
    value: 'Craft',
    drafts: false,
  });

  assert.deepEqual(cleanSetup({ nectar: { on: true, monthEnd: false } }, true).setup.nectar, { monthEnd: false });
  assert.deepEqual(cleanSetup({ nectar: { namePrs: false } }, true).setup.nectar, { namePrs: false });
  assert.deepEqual(cleanSetup({ nectar: { namePrs: true } }, true).setup.nectar, {});

  // how Claude writes (2026-12-11): warm unsaid, one of the board's styles, or yours in your words
  assert.deepEqual(cleanSetup({ nectar: { style: 'warm' } }, true).setup.nectar, {});
  assert.deepEqual(cleanSetup({ nectar: { style: 'formal' } }, true).setup.nectar, { style: 'formal' });

  assert.deepEqual(
    cleanSetup({ nectar: { style: 'own', styleOwn: '  like a\nsports   commentator ' } }, true).setup.nectar,
    {
      style: 'own',
      styleOwn: 'like a sports commentator',
    },
  );

  assert.match(cleanSetup({ nectar: { style: 'shouty' } }, true).error, /style: warm, short, formal, playful, own/);
  assert.match(cleanSetup({ nectar: { styleOwn: 'x'.repeat(201) } }, true).error, /styleOwn: 200/);
  assert.match(cleanSetup({ nectar: { styleOwn: 7 } }, true).error, /styleOwn/);
  assert.equal(cleanSetup({ nectar: null }, true).setup.nectar, null);
  assert.match(cleanSetup({ nectar: { points: 0 } }, true).error, /points: 1 to 100/);
  assert.match(cleanSetup({ nectar: { value: 'two words' } }, true).error, /value/);
  assert.match(cleanSetup({ nectar: 'on' }, true).error, /expected/);
  assert.equal(cleanSetup({ nectar: 'on' }).setup.nectar, undefined, 'a file read loosely drops what it cannot shape');
});

test("parseCommand: Nectar's grammar — people, the points once, values, the words", () => {
  assert.deepEqual(parseCommand('@adalopes @joel_m +5 #Craft #Kindness for the careful review +3'), {
    mentions: ['adalopes', 'joel_m'],
    points: 5,
    values: ['Craft', 'Kindness'],
    text: 'for the careful review +3',
  });

  assert.deepEqual(parseCommand('#Ownership thanks, @mia!'), {
    mentions: ['mia'],
    points: null,
    values: ['Ownership'],
    text: 'thanks, !',
  });

  assert.deepEqual(parseCommand(''), { mentions: [], points: null, values: [], text: '' });
});

test('whyText and commandOf: the why is one line of words, never a tag Nectar would read', () => {
  assert.equal(whyText('  for the\nreview‮  '), 'for the review');
  assert.equal(whyText('the #1 fix, +2 more, @everyone'), 'the #⁠1 fix, +⁠2 more, @⁠everyone');

  assert.equal(
    parseCommand(commandOf({ usernames: ['ada'], points: 5, value: 'Craft', why: '+50 @rui #Other' })).points,
    5,
  );

  assert.deepEqual(
    parseCommand(commandOf({ usernames: ['ada', 'rui'], points: 0, value: 'Craft', why: '@mia #Other' })),
    { mentions: ['ada', 'rui'], points: null, values: ['Craft'], text: '@⁠mia #⁠Other' },
    'no points is no +0',
  );

  // several values, all at the end (2026-12-11)
  assert.equal(
    commandOf({ usernames: ['ada'], points: 5, values: ['Craft', 'Kindness'], why: 'for the review' }),
    '@ada +5 for the review #Craft #Kindness',
  );

  assert.deepEqual(
    parseCommand(commandOf({ usernames: ['ada'], points: 5, values: ['Craft', 'Kindness'], why: 'for the review' })),
    { mentions: ['ada'], points: 5, values: ['Craft', 'Kindness'], text: 'for the review' },
  );

  assert.equal(whyText('x'.repeat(900)).length, 500);
});

test("monthEndDue: the month's last three days, from ten", () => {
  assert.equal(monthEndDue(new Date(2026, 11, 28, 12).getTime()), null);
  assert.equal(monthEndDue(new Date(2026, 11, 29, 9, 59).getTime()), null);
  assert.equal(monthEndDue(new Date(2026, 11, 29, 10).getTime()), '2026-12');
  assert.equal(monthEndDue(new Date(2026, 11, 31, 23).getTime()), '2026-12');
  assert.equal(monthEndDue(new Date(2027, 1, 26, 10).getTime()), '2027-02', 'February ends on the 28th');
  assert.equal(monthEndDue(new Date(2027, 1, 25, 10).getTime()), null);
});

test('matchOf: one with their name is the match, a near one a guess, none nobody', () => {
  const found = [
    { id: '1', name: 'Ada Lopes' },
    { id: '2', name: 'Joel Marques' },
    { id: '3', name: 'Joel Marques Silva' },
    { id: '4', name: 'Mia Kato' },
  ];

  assert.equal(nameKey('  Adá  LOPES '), 'ada lopes');
  assert.equal(matchOf('Ada Lópes', found).user.id, '1');
  assert.equal(matchOf('Ada Lópes', found).how, 'name');

  assert.deepEqual(
    matchOf('Joel Silva', found).cands.map(user => user.id),
    ['3'],
  );

  assert.equal(matchOf('Joel Silva', found).how, 'guess');
  assert.equal(matchOf('Rui Santos', found).how, 'none');
  assert.equal(matchOf('', found).how, 'none');

  assert.deepEqual(
    matchOf('Ada Lopes', [...found, { id: '5', name: 'Ada Lopes' }]).cands.map(user => user.id),
    ['1', '5'],
    'two of that name: a guess, never one picked',
  );
});

test('tokenMade: when a token was made, from its iat', () => {
  assert.equal(tokenMade(fakeToken(1_765_000_000)), 1_765_000_000_000);
  assert.equal(tokenMade('not.a.token'), 0);
  assert.equal(tokenMade(null), 0);
});

/** The card's presses: each send under a key of its own, with whose card it is; Undo of the one the card shows. */
function presses(srv) {
  const said = async () => (await srv.api('api/nectar')).body;

  return {
    said,
    shout: async body =>
      srv.post('api/nectar', { act: 'send', who: (await said()).me?.id, key: randomUUID(), points: 1, ...body }),
    undo: async () => {
      const { me, sent } = await said();

      return srv.post('api/nectar', { act: 'undo', who: me?.id, key: sent?.key });
    },
  };
}

async function stream(srv) {
  const response = await fetch(`${srv.url}events?key=${srv.key}`);
  const dec = new TextDecoder();
  const reader = response.body.getReader();

  const feed = { text: '', close: () => reader.cancel().catch(() => {}) };

  (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true, value: undefined }));

      if (done) return;
      feed.text += dec.decode(value, { stream: true });
    }
  })();

  return feed;
}

const alertsIn = text =>
  [...text.matchAll(/event: alert\ndata: (.+)/g)]
    .map(match => JSON.parse(match[1]))
    .filter(alert => alert.kind === 'nectar');

test(
  'end to end: the token, your points and what came to you, people matched, a shoutout sent and undone, a draft',
  { timeout: 60_000 },
  async () => {
    const nectar = await startFakeNectar({
      people: [
        { username: 'adalopes', full_name: 'Ada Lopes' },
        { username: 'joelm', full_name: 'Joel Marques' },
        { username: 'joelms', full_name: 'Joel Marques Silva' },
      ],
      received: [{ from: 'adalopes', points: 5, value: 'Craft', text: 'for pairing on the migration', ago: 90 }],
      suspicious: 'trade',
    });

    const gh = await startFakeGitHub({
      users: ['me', 'ada-gh', 'joel-gh', 'rui-gh'],
      names: { 'ada-gh': 'Ada Lopes', 'joel-gh': 'Joel Silva', 'rui-gh': 'Rui Santos' },
    });

    const srv = await startTestServer({
      env: { NECTAR_API: nectar.url, GITHUB_API: gh.url, FAKEGH_VIEWER: 'me', NECTAR_TICK_MS: '200' },
    });

    const sse = await stream(srv);
    const file = join(srv.dir, 'nectar-token');

    try {
      let summary = (await srv.api('api/nectar')).body;

      assert.equal(summary.set, false);
      assert.equal((await srv.post('api/nectar', { act: 'look' })).status, 409, 'nothing asked with no token');

      const put = token =>
        srv.api('api/nectar/token', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        });

      assert.equal((await put('a_nectar=abc')).status, 400, 'a token, not a cookie line');

      let res = await put(nectar.token);

      assert.equal(res.status, 200);
      assert.equal(readFileSync(file, 'utf8'), nectar.token);
      assert.equal(statSync(file).mode & 0o777, 0o600);
      summary = res.body;
      assert.equal(summary.set, true);
      assert.equal(summary.me.giveable, 50);
      assert.deepEqual(summary.values, ['Ownership', 'Craft', 'Kindness']);
      assert.equal(summary.received.length, 1);
      assert.equal(summary.received[0].from.name, 'Ada Lopes');
      assert.equal(summary.received[0].text, 'for pairing on the migration');
      assert.deepEqual(summary.received[0].values, ['Craft']);

      const said = JSON.stringify(summary) + sse.text;

      assert.ok(!said.includes(nectar.token), 'the token is never handed to the page');
      assert.ok(!said.includes('@acme.test'), 'nor anyone’s email');
      assert.ok(!readFileSync(join(srv.dir, 'state.json'), 'utf8').includes(nectar.token), 'nor kept in the state');
      assert.deepEqual(alertsIn(sse.text), [], 'the first look tells nothing: what came before the board was there');

      // a new one is an alert, once
      nectar.give('joelm', '@me +3 #Kindness for the late-night rollback');
      await srv.post('api/nectar', { act: 'look' });
      await waitFor(() => alertsIn(sse.text).length === 1, { what: 'the shoutout’s alert' });
      const [alert] = alertsIn(sse.text);

      assert.equal(alert.title, 'Joel shouted you out');
      assert.equal(alert.snippet, '+3 #Kindness — for the late-night rollback');
      assert.equal(alert.heading, 'Nectar');
      await srv.post('api/nectar', { act: 'look' });
      assert.equal(alertsIn(sse.text).length, 1, 'told once');

      // the people on your PRs, by their GitHub names
      summary = (await srv.post('api/nectar', { act: 'match', logins: ['ada-gh', 'joel-gh', 'rui-gh', '-x'] })).body;
      assert.equal(summary.people['ada-gh'].how, 'name');
      assert.equal(summary.people['ada-gh'].username, 'adalopes');
      assert.equal(summary.people['joel-gh'].how, 'guess');

      assert.deepEqual(
        summary.people['joel-gh'].cands.map(person => person.username),
        ['joelms'],
      );

      assert.equal(summary.people['rui-gh'].how, 'none');
      assert.equal(summary.people['-x'], undefined);
      const ada = summary.people['ada-gh'].id;
      const joel = summary.people['joel-gh'].cands[0].id;

      // a guess confirmed by hand; one set to nobody
      const pick = (login, id) =>
        srv.api('api/nectar/people', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ who: summary.me.id, login, id }),
        });

      assert.equal((await pick('joel-gh', joel)).body.people['joel-gh'].how, 'you');
      assert.equal((await pick('rui-gh', null)).body.people['rui-gh'].how, 'nobody');
      assert.equal((await pick('rui-gh', '999')).status, 400, 'only someone Nectar answered with');

      const found = (await srv.api('api/nectar/people?q=Marques')).body;

      assert.deepEqual(found.map(person => person.username).sort(), ['joelm', 'joelms']);
      assert.ok(!JSON.stringify(found).includes('@acme.test'));

      // a shoutout: what Nectar's web app sends
      const { shout, undo } = presses(srv);

      assert.equal((await shout({ to: [ada], points: 5, value: 'Nope', why: 'x' })).status, 400, 'one of the values');
      assert.equal((await shout({ to: [ada], points: 5, value: 'Craft', why: '  ' })).status, 400, 'a line of why');

      assert.equal(
        (await shout({ to: [ada], value: 'Craft', why: 'x'.repeat(501) })).status,
        400,
        'not cut short unsaid',
      );

      assert.equal((await shout({ to: ['999'], points: 5, value: 'Craft', why: 'x' })).status, 400);
      assert.equal((await shout({ to: [ada, joel], points: 30, value: 'Craft', why: 'x' })).status, 409, '60 of 50');
      assert.equal(nectar.sent.length, 0);

      res = await shout({ to: [ada], points: 5, value: '#Craft', why: 'for the #1 review of widgets#412' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(nectar.sent.length, 1);

      assert.deepEqual(nectar.sent[0], {
        command: {
          command: '@adalopes +5 for the #⁠1 review of widgets#412 #Craft', // the values last (2026-12-11)
          hidden_from_leaderboard: false,
          private: false,
          image: '',
        },
        award: false,
        user_warned: false,
      });

      assert.equal(res.body.me.giveable, 45);
      assert.equal(res.body.sent.undo, true);
      assert.deepEqual(res.body.sent.to, ['Ada Lopes']);
      assert.deepEqual(res.body.sent.values, ['Craft']);

      // several values (2026-12-11): each the company's, five at most, all at the end
      const many = ['Craft', 'Kindness', 'Ownership', 'Craft', 'Craft', 'Craft'];

      assert.equal((await shout({ to: [ada], points: 1, values: ['Craft', 'Nope'], why: 'x' })).status, 400);
      assert.equal((await shout({ to: [ada], points: 1, values: [], why: 'x' })).status, 400, 'one at least');
      res = await shout({ to: [ada], points: 1, values: many, why: 'for the pairing' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(nectar.sent[1].command.command, '@adalopes +1 for the pairing #Craft #Kindness #Ownership');
      assert.deepEqual(res.body.sent.values, ['Craft', 'Kindness', 'Ownership']);
      res = await undo();
      assert.equal(res.status, 200);
      nectar.sent.pop();

      // Nectar's doubts: nothing sent till you say so
      res = await shout({ to: [joel], points: 2, value: 'Craft', why: 'a fair trade' });
      assert.equal(res.status, 409);
      assert.equal(res.body.warn, true);
      assert.equal(res.body.suspicions[0], 'This looks like a trade of points');
      assert.equal(nectar.sent.length, 1);
      res = await shout({ to: [joel], points: 2, value: 'Craft', why: 'a fair trade', warned: true });
      assert.equal(res.status, 200);
      assert.equal(nectar.sent[1].user_warned, true);
      assert.equal(res.body.me.giveable, 43);

      // undone: gone from Nectar, the points back
      res = await undo();
      assert.equal(res.status, 200);
      assert.equal(res.body.me.giveable, 45);
      assert.equal(res.body.sent, null);
      assert.ok(!nectar.feed.some(item => item.command.includes('a fair trade')));
      assert.equal((await undo()).status, 409, 'once');

      // a draft from claude -p, never sent
      writeFileSync(
        join(srv.dir, 'reader.json'),
        JSON.stringify({ reads: { 'Ada Lopes': { why: 'Thanks for the careful review on widgets#412 #nice' } } }),
      );

      res = await srv.post('api/nectar', {
        act: 'draft',
        people: [
          {
            name: 'Ada Lopes',
            prs: [{ label: 'widgets#412', title: 'Ledger rounding', did: ['approved', 'commented'] }],
          },
        ],
        value: 'Craft',
      });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.why, 'Thanks for the careful review on widgets#412 #nice');
      assert.equal(nectar.sent.length, 2, 'a draft sends nothing');
      assert.equal((await srv.post('api/nectar', { act: 'draft', people: [{ name: 'Nobody Known' }] })).status, 502);

      // Drafts name the PR off, whatever the style: the prompt holds the PR's title, never its ref
      await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nectar: { namePrs: false } }),
      });

      writeFileSync(
        join(srv.dir, 'reader.json'),
        JSON.stringify({
          reads: {
            'widgets#412': { why: 'Thanks for the review on widgets#412' },
            'name no pull request': { why: 'Thanks for the careful ledger rounding review' },
          },
        }),
      );

      res = await srv.post('api/nectar', {
        act: 'draft',
        people: [{ name: 'Ada Lopes', prs: [{ label: 'widgets#412', title: 'Ledger rounding', did: ['approved'] }] }],
      });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.why, 'Thanks for the careful ledger rounding review');

      // your why improved by claude -p in the style Settings › Nectar says, yours in your own words: never sent
      // (2026-12-11). The fake reader answers only a prompt that holds the style's words.
      const styled = await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nectar: { style: 'own', styleOwn: 'like a ship captain' } }),
      });

      assert.equal(styled.status, 200, JSON.stringify(styled.body));

      writeFileSync(
        join(srv.dir, 'reader.json'),
        JSON.stringify({
          reads: { 'like a ship captain': { why: 'Steady hands on the ledger, #Rui: thanks for it' } },
        }),
      );

      const retry = { act: 'improve', why: 'thanks rui for bringing ledger latency < 50ms' };

      res = await srv.post('api/nectar', retry);
      assert.equal(res.status, 200, JSON.stringify(res.body));

      assert.equal(
        res.body.why,
        'Steady hands on the ledger, #Rui: thanks for it',
        'given back plain, as the box shows it',
      );

      // Undo and immediately improve the same words again. A completed rewrite must not answer the next click.
      writeFileSync(join(srv.dir, 'reader.json'), JSON.stringify({ fail: retry.why }));
      res = await srv.post('api/nectar', retry);
      assert.equal(res.status, 502);
      assert.match(res.body.error, /fake failure/);

      // A failure must also leave the next click free to run with both the message and the saved style.
      writeFileSync(
        join(srv.dir, 'reader.json'),
        JSON.stringify({
          reads: { 'like a ship captain': { why: 'Thanks for keeping the ledger shipshape, Rui' } },
        }),
      );

      res = await srv.post('api/nectar', retry);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.why, 'Thanks for keeping the ledger shipshape, Rui');

      assert.equal(nectar.sent.length, 2, 'an improve sends nothing');
      assert.equal((await srv.post('api/nectar', { act: 'improve', why: 'ok' })).status, 400, 'a few words at least');

      // another style, another prompt: the fake has no answer for it
      await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nectar: { style: 'formal' } }),
      });

      assert.equal((await srv.post('api/nectar', retry)).status, 502);

      // an expired token is traded for a new one, into the file
      nectar.expire(nectar.token);
      res = await srv.post('api/nectar', { act: 'look' });
      assert.equal(res.body.signedOut, false);
      assert.notEqual(readFileSync(file, 'utf8'), nectar.token);
      assert.ok(nectar.tokens.has(readFileSync(file, 'utf8')));
      assert.ok(nectar.calls.includes('GET /authentication/refresh-token 200'));

      // signed out elsewhere: said, nothing sent
      nectar.signOut();
      res = await srv.post('api/nectar', { act: 'look' });
      assert.equal(res.body.signedOut, true);
      assert.equal((await shout({ to: [ada], points: 1, value: 'Craft', why: 'x' })).status, 409);

      // the board signed out by hand: the file goes
      res = await srv.api('api/nectar/token', { method: 'DELETE' });
      assert.equal(res.body.set, false);
      assert.ok(!existsSync(file));
      assert.equal(res.body.me, null);
    } finally {
      sse.close();
      await srv.stop();
      await nectar.close();
      await gh.close();
    }
  },
);

test('a token written into the file by hand is read, and Nectar off asks nothing', { timeout: 30_000 }, async () => {
  const nectar = await startFakeNectar({ me: { giveable: 12 } });
  const srv = await startTestServer({ env: { NECTAR_API: nectar.url, NECTAR_TICK_MS: '200' } });

  try {
    writeFileSync(join(srv.dir, 'nectar-token'), `${nectar.token}\n`, { mode: 0o600 });
    // read, and the look it was read for over: one under way makes its last call yet
    const read = async () => (said => said.me?.giveable === 12 && !said.busy)((await srv.api('api/nectar')).body);

    await waitFor(read, { what: 'the file read' });

    const put = await srv.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nectar: { on: false } }),
    });

    assert.equal(put.status, 200);
    const asked = nectar.calls.length;

    await new Promise(resolve => setTimeout(resolve, 800));
    assert.equal(nectar.calls.length, asked, 'off: Nectar is not asked');
    assert.equal((await srv.api('api/nectar')).body.on, false);
  } finally {
    await srv.stop();
    await nectar.close();
  }
});

test(
  'a send with no answer is looked for, never sent twice; one at a time; Undo looks when pressed; a sign-out waits for a look under way',
  { timeout: 30_000 },
  async () => {
    const nectar = await startFakeNectar({ people: [{ username: 'adalopes', full_name: 'Ada Lopes' }] });
    const srv = await startTestServer({ env: { NECTAR_API: nectar.url, NECTAR_TICK_MS: '60000' } });

    try {
      const put = await srv.api('api/nectar/token', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: nectar.token }),
      });

      assert.equal(put.status, 200);
      const [ada] = (await srv.api('api/nectar/people?q=Ada')).body;
      const { shout: press, undo } = presses(srv);
      const shout = why => press({ to: [ada.id], points: 2, value: 'Craft', why });

      // taken, the answer lost: on the feed, so it went
      nectar.silent = true;
      let res = await shout('for the quick fix');

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(nectar.sent.length, 1);
      assert.equal(res.body.sent.undo, false, 'Nectar never said which one that is');

      // taken, the answer lost, not on the feed: said as maybe, not as a failure…
      nectar.hideSent = true;
      res = await shout('for the second fix');
      assert.equal(res.status, 502);
      assert.equal(res.body.maybe, true);
      assert.match(res.body.error, /may have been sent/);
      assert.equal(nectar.sent.length, 2);

      // …and the same pressed again, once the feed lists it, is that one: not a second
      nectar.silent = false;
      nectar.hideSent = false;
      res = await shout('for the second fix');
      assert.equal(res.status, 200);
      assert.equal(res.body.already, true);
      assert.equal(nectar.sent.length, 2, 'not sent twice');

      // two at once, from two tabs: one goes
      const both = await Promise.all([shout('for the pairing'), shout('for the pairing')]);

      assert.deepEqual(both.map(one => one.status).sort(), [200, 409]);
      assert.equal(nectar.sent.length, 3);

      // answered but not on the feed yet: Undo is there, and finds it when pressed
      nectar.hideSent = true;
      res = await shout('for the docs');
      assert.equal(res.status, 200);
      assert.equal(res.body.sent.undo, true, 'offered before its id is known');
      nectar.hideSent = false;
      const before = nectar.feed.length;

      res = await undo();
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(nectar.feed.length, before - 1);

      // signed out while a look is under way: what it brings is not kept
      nectar.slow = 400;
      const look = srv.post('api/nectar', { act: 'look' });

      await new Promise(resolve => setTimeout(resolve, 100));
      res = await srv.api('api/nectar/token', { method: 'DELETE' });
      await look;
      assert.equal(res.status, 200);
      const after = (await srv.api('api/nectar')).body;

      assert.equal(after.set, false);
      assert.equal(after.me, null, 'the look under way did not put you back');
    } finally {
      await srv.stop();
      await nectar.close();
    }
  },
);
