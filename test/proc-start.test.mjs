// A registry entry's procStart in either of Claude Code's spellings (2026-11-28, lib/procstart.mjs): the Mac's
// `ps -o lstart=` date, Linux's clock ticks since boot. Read as a date, Linux's never matched: every claude on it was a
// pid handed on, no chat alive, none clauding — no ring on the board. A `sleep` stands in for each claude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { makeFixture, toolLines } from '../scripts/fixture.mjs';
import { procTicks } from '../lib/procstart.mjs';

const standIn = () => spawn('sleep', ['120'], { stdio: 'ignore' });

const dateOf = pid =>
  execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
  }).trim();

test(
  "a Linux claude's start in clock ticks is that claude, one tick off a pid handed on, and the Mac's date still holds",
  { skip: !existsSync('/proc/self/stat') && 'no /proc here', timeout: 30_000 },
  async () => {
    const [linux, handedOn, mac] = [standIn(), standIn(), standIn()];
    const cwd = '/tmp/acme/widgets';

    const chat = (name, pid, procStart, more = {}) => ({
      cwd,
      title: name,
      prompt: `${name}, go`,
      reply: 'on it',
      at: new Date(Date.now() - 60_000),
      live: { pid, procStart, status: 'busy' },
      ...more,
    });

    const fx = makeFixture(tmpDir('peix-fx-'), [
      chat('ticks', linux.pid, procTicks(linux.pid), {
        lines: id => toolLines({ id, cwd, name: 'Bash', input: { command: 'make' } }), // mid-turn: a call out
      }),
      chat('ticks off', handedOn.pid, String(Number(procTicks(handedOn.pid)) + 1)),
      chat('date', mac.pid, dateOf(mac.pid)),
    ]);

    const srv = await startTestServer({ claudeDir: fx.dir });
    const byTitle = async () => new Map((await srv.api('api/sessions')).body.sessions.map(each => [each.title, each]));

    try {
      const seen = await waitFor(
        async () => {
          const all = await byTitle();

          return all.get('ticks')?.alive && all.get('date')?.alive && all;
        },
        { what: 'both claudes alive' },
      );

      assert.equal(seen.get('ticks').status, 'working', 'and a turn under way is clauding: its card has the ring');
      assert.equal(seen.get('ticks off').alive, false, 'a start one tick off is another process');
      assert.equal(seen.get('ticks off').status, 'stale');
    } finally {
      for (const child of [linux, handedOn, mac]) child.kill();
      await srv.stop();
    }
  },
);
