// Shown from outside (2026-12-14): a launcher that started `claude --bg` asks the board to show its chat (POST
// /api/sessions/<id>/reveal). What is checked: the window, on another chat, opens that one in its drawer — the session
// itself attached, not a second claude — and the claude runs on when the drawer closes.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { procStartOf } from '../fixture.mjs';

export const meta = { server: true, fake: true, fixture: 'auto' };

const sid = JSON.stringify;

export default async function (ctx) {
  const [other, chat] = ctx.fixture.chats;
  const worker = spawn('sleep', ['120'], { stdio: 'ignore' });

  try {
    await ctx.openChat(other.id);

    writeFileSync(
      join(ctx.fixture.dir, 'sessions', `${worker.pid}.json`),
      JSON.stringify({
        pid: worker.pid,
        procStart: procStartOf(worker.pid),
        sessionId: chat.id,
        cwd: chat.cwd,
        startedAt: Date.now(),
        kind: 'bg',
        jobId: 'abcd1234',
        entrypoint: 'cli',
        status: 'busy',
        statusUpdatedAt: Date.now(),
      }),
    );

    await ctx.waitFor(`window.peix.session(${sid(chat.id)})?.alive`, {
      what: 'the chat live in the background',
      timeout: 15_000,
    });

    ctx.assert.equal(await ctx.evaluate('window.peix.state().current'), other.id, 'the window is on another chat');
    const response = await ctx.server.post(`/api/sessions/${chat.id}/reveal`, { cols: 90, rows: 24 });

    ctx.assert.equal(response.status, 200, JSON.stringify(response.body));

    await ctx.waitFor(
      `window.peix.state().current === ${sid(chat.id)} && window.peix.state().termSession === ${sid(chat.id)} && !document.querySelector('#term').hidden`,
      { what: 'the chat open in its drawer', timeout: 15_000 },
    );

    ctx.assert.match(ctx.server.logText(), /claude attach abcd1234/, 'the session itself, not a second claude');
    ctx.assert.equal(ctx.server.logText().match(/claude attach abcd1234/g).length, 1, 'attached once');
    await ctx.shot('revealed');
    const term = (await ctx.peix(`session(${sid(chat.id)})`)).terminal;

    await ctx.server.api(`/api/terminals/${term.id}`, { method: 'DELETE' });

    await ctx.waitFor(`(s => s && !(s.terminal && s.terminal.exited === null))(window.peix.session(${sid(chat.id)}))`, {
      what: 'the drawer closed',
    });

    ctx.assert.equal(worker.exitCode ?? worker.signalCode ?? null, null, 'and the session runs on');
  } finally {
    try {
      worker.kill();
    } catch {
      // cleanup: never over the scenario's own failure
    }
  }

  return { revealed: chat.id };
}
