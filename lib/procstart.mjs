// A process's start, as Claude Code writes a registry entry's procStart (2026-11-28) — two spellings, by platform:
// on a Mac `ps -o lstart=` in UTC and the C locale ("Sat Nov 28 01:02:43 2026", 2026-10-14); on Linux the start in
// clock ticks since boot, /proc/<pid>/stat's 22nd field ("158646"), which ps never prints. The server reads both
// (server/registry.mjs, sameStarts); the fakes and the fixture write the one Claude Code writes where they run.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** A procStart in clock ticks, Linux's spelling: digits alone. */
export const TICKS_RE = /^\d+$/;

/** When `pid` started, in clock ticks since boot (Linux's procStart), or null — no /proc, or no such process. Counted
 *  after the command's closing parenthesis: a command's name may hold spaces and brackets of its own. */
export function procTicks(pid) {
  try {
    const stat = readFileSync(`/proc/${Number(pid)}/stat`, 'utf8');
    const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];

    return TICKS_RE.test(ticks || '') ? ticks : null;
  } catch {
    return null;
  }
}

/** `pid`'s procStart as Claude Code writes it on this platform, or null when it is not running. */
export function procStartOf(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return null;
  }

  if (process.platform === 'linux') return procTicks(pid);

  try {
    return (
      execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
      }).trim() || null
    );
  } catch {
    return null;
  }
}
