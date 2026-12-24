// The plan's free limit reset (2026-12-05): its block read once an hour with the flag and Claude Code's name — the
// endpoint lists a reset to no other caller —, every other ask as before; a flagged ask that fails is not flagged again
// for the hour; a use sent to the organization's reset_rate_limits, its request id the same while a claim is
// unsettled. The endpoint is this file's own fetch; claude a file named for its version, as the native install's is.
import './env.mjs'; // first: server.mjs reads where its state lives as it is imported
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { tmpDir } from '../lib/testserver.mjs';

delete process.env.USAGE; // this file asks — answered below, never the real endpoint
delete process.env.USAGE_RESETS;
process.env.USAGE_POLL_MS = '200';
mkdirSync(process.env.CLAUDE_DIR, { recursive: true });

writeFileSync(
  join(process.env.CLAUDE_DIR, '.credentials.json'),
  JSON.stringify({ claudeAiOauth: { accessToken: 'a-test-token' } }),
);

const versions = join(tmpDir('peix-claude-'), 'versions');

mkdirSync(versions, { recursive: true });
process.env.CLAUDE_BIN = join(versions, '2.1.999');
writeFileSync(process.env.CLAUDE_BIN, '#!/bin/sh\nexit 1\n'); // never run: its name is its version
chmodSync(process.env.CLAUDE_BIN, 0o755);

const { planUsage, resetsOf } = await import('../server/usage.mjs');
const { usageRoute } = await import('../server/routes/machine.mjs');
const { setPlanOn } = await import('../server/state.mjs');

setPlanOn(true); // your yes: a new board has none
const restart = name => import(`../server/usage.mjs?${name}=1`); // the module anew: nothing read yet

const ORG = '0f0e0d0c-0b0a-4909-8807-060504030201';
const calls = [];
const replies = [];

globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), method: options.method || 'GET', headers: options.headers || {}, body: options.body });
  const reply = replies.shift() ?? [500, {}];

  if (typeof reply === 'function') return reply();
  const [status, body] = reply;

  return new Response(JSON.stringify(body), {
    status,
    headers: { 'anthropic-organization-id': ORG, 'content-type': 'application/json' },
  });
};

console.error = () => {};

const soon = hours => new Date(Date.now() + hours * 3600e3).toISOString();

const grant = (more = {}) => ({
  id: 'full-reset-2611',
  label: 'One full limit reset (November 2026)',
  resets_total: 1,
  resets_left: 1,
  starts_at: soon(-24 * 25),
  ends_at: soon(24 * 5),
  clears: ['five_hour', 'seven_day', 'seven_day_overage_included'],
  paused: false,
  usable_now: true,
  use_requires_limit: false,
  type: 'full',
  unavailable_reason: null,
  ...more,
});

const usageAnswer = (percent, block) => [
  200,
  {
    five_hour: { utilization: percent, resets_at: soon(3) },
    seven_day: { utilization: 97, resets_at: soon(40) },
    ...(block !== undefined && { cedar_ember: block }),
  },
];

/** @param {Record<string, unknown>[]} grants */
const block = (grants = [grant()]) => ({
  eligible: true,
  ineligible_reason: null,
  at_limit: false,
  grants,
  next_grant_id: grants[0]?.id ?? null,
  weekly_resets_at: soon(40),
  cooldown_until: null,
});

const wait = ms => new Promise(done => setTimeout(done, ms));

/** The route, called as the server calls it: a body in, the status and JSON out. */
async function route(path, body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);

  Object.assign(req, { method: 'POST', headers: {} });
  const out = {};

  const res = {
    writeHead: code => (out.code = code),
    end: text => (out.body = JSON.parse(text)),
  };

  await usageRoute(req, res, new URL(`http://127.0.0.1${path}`), path);
  return out;
}

test('the block as the board keeps it: its grants, what each clears and by when; a grant it cannot read dropped', () => {
  const kept = resetsOf(block([grant(), { id: 'Not An Id!', resets_left: 1 }, grant({ id: 'x', resets_left: -1 })]));

  assert.equal(kept.eligible, true);
  assert.equal(kept.next, 'full-reset-2611');

  assert.deepEqual(
    kept.grants.map(found => [found.id, found.type, found.left, found.total, found.usableNow, found.needsLimit]),
    [['full-reset-2611', 'full', 1, 1, true, false]],
  );

  assert.deepEqual(kept.grants[0].clears, ['five_hour', 'seven_day', 'seven_day_overage_included']);
  assert.equal(resetsOf(null), null);

  const none = resetsOf({ eligible: false, ineligible_reason: 'surface', grants: [] });

  assert.deepEqual([none.eligible, none.why, none.grants.length, none.next], [false, 'surface', 0, null]);
});

test('the first ask carries the flag and Claude Code’s name; the hour’s others are plain and say what was read', async () => {
  replies.push(usageAnswer(29, block()));
  let answer = await planUsage();

  assert.equal(answer.code, 200);
  assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1');
  assert.equal(calls.at(-1).headers['user-agent'], 'claude-cli/2.1.999 (external, cli)');
  assert.equal(answer.body.resets.grants[0].id, 'full-reset-2611');
  assert.ok(Date.parse(answer.body.resets.askedAt) <= Date.now());

  await wait(250); // the interval up: asked again
  replies.push(usageAnswer(31));
  answer = await planUsage();
  assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage', 'plain within the hour');
  assert.equal(calls.at(-1).headers['user-agent'], undefined, 'and under its own name');
  assert.equal(answer.body.windows.find(win => win.key === 'five_hour').percent, 31);
  assert.equal(answer.body.resets.grants[0].id, 'full-reset-2611', 'the resets read before, still said');
});

test('a use goes to the organization’s reset_rate_limits once, and the numbers and resets are read again', async () => {
  const before = calls.length;

  replies.push(
    [
      200,
      {
        result: 'reset',
        reason: null,
        resets_left: 0,
        cleared: ['five_hour', 'seven_day'],
        weekly_resets_at: soon(40),
      },
    ],
    usageAnswer(0, block([grant({ resets_left: 0, usable_now: false })])),
  );

  const said = await route('/api/usage/reset', { grant: 'full-reset-2611' });

  assert.equal(said.code, 200);
  assert.equal(said.body.result, 'reset');
  assert.deepEqual(said.body.cleared, ['five_hour', 'seven_day']);
  assert.equal(said.body.left, 0);

  const [claim, reread] = calls.slice(before);

  assert.equal(claim.method, 'POST');
  assert.equal(claim.url, `https://api.anthropic.com/api/organizations/${ORG}/reset_rate_limits`);
  assert.equal(claim.headers['user-agent'], 'claude-cli/2.1.999 (external, cli)');

  const sent = JSON.parse(claim.body);

  assert.equal(sent.program, 'cedar_ember');
  assert.equal(sent.grant_id, 'full-reset-2611');
  assert.match(sent.request_id, /^[0-9a-f-]{36}$/);
  assert.equal(reread.url, 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1', 'read again with the flag');

  const answer = await planUsage();

  assert.equal(answer.body.windows.find(win => win.key === 'five_hour').percent, 0);
  assert.equal(answer.body.resets.grants[0].left, 0);

  // used up: nothing is sent for it
  const count = calls.length;
  const refused = await route('/api/usage/reset', { grant: 'full-reset-2611' });

  assert.equal(refused.code, 409);
  assert.match(refused.body.error, /can't be used now/);
  assert.equal(calls.length, count, 'no claim sent');
  assert.equal((await route('/api/usage/reset', { grant: 'not one' })).code, 400);
});

test('a claim whose answer never came is sent again with the same request id: never a second reset', async () => {
  const mod = await restart('unsettled'); // a restart: the reset unused again

  replies.push(usageAnswer(97, block()));
  await mod.planUsage();

  const forced = calls.length;

  replies.push(
    () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT' } })),
    usageAnswer(97, block()),
  );

  const first = await mod.claimReset('full-reset-2611');

  assert.equal(first.body.result, 'unconfirmed');

  replies.push(
    [200, { result: 'reset', resets_left: 0, cleared: ['five_hour'] }],
    usageAnswer(0, block([grant({ resets_left: 0, usable_now: false })])),
  );

  const second = await mod.claimReset('full-reset-2611');

  const claims = calls
    .slice(forced)
    .filter(call => call.method === 'POST')
    .map(call => JSON.parse(call.body).request_id);

  assert.equal(second.body.result, 'reset');
  assert.equal(claims.length, 2);
  assert.equal(claims[0], claims[1], 'the same request id');
});

test('a flagged ask that fails is not flagged again for the hour: the flag never costs the numbers', async () => {
  const mod = await restart('again'); // a restart: nothing read yet

  replies.push([400, { error: { message: 'bad flag' } }]);
  const failed = await mod.planUsage();

  assert.equal(failed.code, 502);
  assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1');

  await wait(250);
  replies.push(usageAnswer(40));
  const answer = await mod.planUsage();

  assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage', 'asked plain');
  assert.equal(answer.code, 200);
  assert.equal(answer.body.resets, null, 'nothing read of them');
});

test('USAGE_RESETS=off: no flag, no name, and a use refused', async () => {
  const mod = await restart('off');

  process.env.USAGE_RESETS = 'off';

  try {
    replies.push(usageAnswer(10));
    const answer = await mod.planUsage();

    assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage');
    assert.equal(answer.body.resets, undefined);
    assert.equal((await mod.claimReset('full-reset-2611')).code, 503);
  } finally {
    delete process.env.USAGE_RESETS;
  }
});

test('a login past its time is never sent, not for a claim either', async () => {
  const mod = await restart('held');
  const file = join(process.env.CLAUDE_DIR, '.credentials.json');

  replies.push(usageAnswer(97, block()));
  await mod.planUsage();
  const count = calls.length;

  writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'a-test-token', expiresAt: Date.now() - 1000 } }));

  try {
    const said = await mod.claimReset('full-reset-2611');

    assert.equal(said.code, 503);
    assert.match(said.body.error, /login has run out/);
    assert.equal(calls.length, count, 'nothing sent');
  } finally {
    writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'a-test-token' } }));
  }
});

test('used, and the numbers not read after it: the reset is not offered again', async () => {
  const mod = await restart('unread');

  replies.push(usageAnswer(97, block()));
  await mod.planUsage();
  replies.push([200, { result: 'reset', resets_left: 0, cleared: ['five_hour'] }], [500, {}]);
  assert.equal((await mod.claimReset('full-reset-2611')).body.result, 'reset');

  const [left] = (await mod.planUsage()).body.resets.grants;

  assert.deepEqual([left.left, left.usableNow], [0, false]);
  assert.equal((await mod.claimReset('full-reset-2611')).code, 409);
});

test('two presses at once are one claim', async () => {
  const mod = await restart('twice');

  replies.push(usageAnswer(97, block()));
  await mod.planUsage();
  const count = calls.length;

  replies.push(
    [200, { result: 'reset', resets_left: 0, cleared: ['five_hour'] }],
    usageAnswer(0, block([grant({ resets_left: 0, usable_now: false })])),
  );

  await Promise.all([mod.claimReset('full-reset-2611'), mod.claimReset('full-reset-2611')]);
  assert.equal(calls.slice(count).filter(call => call.method === 'POST').length, 1);
});

test('resets read long ago: the claim goes at once, no read before it to be rate limited', async () => {
  const mod = await restart('stale');
  const { now } = Date;

  replies.push(usageAnswer(97, block()));
  await mod.planUsage();
  const count = calls.length;

  Date.now = () => now() + 37 * 60_000;

  try {
    // the read after it refused, as the one before it was: used all the same
    replies.push([200, { result: 'reset', resets_left: 0, cleared: ['five_hour'] }], [429, {}]);
    const said = await mod.claimReset('full-reset-2611');

    assert.equal(said.body.result, 'reset');

    assert.deepEqual(
      calls.slice(count).map(call => call.method),
      ['POST', 'GET'],
    );
  } finally {
    Date.now = now;
  }
});
