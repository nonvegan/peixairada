// A screen for what runs in a drawer (2026-12-01): under systemd the server has no DISPLAY or WAYLAND_DISPLAY, so a GUI
// started from a drawer found none. On Linux a missing one is filled in from the socket that is there; a set one is
// kept; without the socket, nothing; a Mac, nothing.
import './env.mjs'; // first: server.mjs reads where its state lives as it is imported
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayEnv } from '../server.mjs';

const sockets = paths => path => paths.includes(path);

test("a missing display is the socket that is there; a set one is kept; a Mac's left alone", () => {
  const both = sockets(['/tmp/.X11-unix/X0', '/run/user/1000/wayland-0']);

  assert.deepEqual(displayEnv({ XDG_RUNTIME_DIR: '/run/user/1000' }, both, 'linux'), {
    DISPLAY: ':0',
    WAYLAND_DISPLAY: 'wayland-0',
  });

  assert.deepEqual(
    displayEnv({ XDG_RUNTIME_DIR: '/run/user/1000', DISPLAY: ':1', WAYLAND_DISPLAY: 'wayland-1' }, both, 'linux'),
    {},
    'set: kept as they are',
  );

  assert.deepEqual(
    displayEnv({ XDG_RUNTIME_DIR: '/run/user/1000' }, sockets(['/tmp/.X11-unix/X0']), 'linux'),
    { DISPLAY: ':0' },
    'X alone',
  );

  assert.deepEqual(displayEnv({ XDG_RUNTIME_DIR: '/run/user/1000' }, sockets([]), 'linux'), {}, 'no socket, nothing');
  assert.deepEqual(displayEnv({}, both, 'darwin'), {}, 'a Mac: none of it');
});
