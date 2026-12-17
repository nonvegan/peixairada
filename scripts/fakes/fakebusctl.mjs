#!/usr/bin/env node
// A stand-in for `busctl --user` (2026-12-06): the session bus as the board reads it for YouTube Music — the names on it,
// a player's properties, its commands. The bus is FAKEBUSCTL_FILE, a JSON object kept between calls; none, or no file, is
// an empty bus:
//   { players: { 'org.mpris.MediaPlayer2.chromium.instance42': {
//       Identity,                       // 'Chromium'
//       tracks: [{ title, artist, album, lengthMs, artUrl, url }], at,   // its queue, and where in it
//       PlaybackStatus,                 // Playing | Paused | Stopped
//       positionMs, since,              // the place, true at `since` (ms) while it plays
//       mute,                           // on the bus, and answering nothing
//       Volume, deaf,                   // 0–1; `deaf`: takes a volume and does not move, as Chromium
//       CanSeek } },
//     fail: 'words' }                   // every call fails, as with no session bus
// Every call is a line of FAKEBUSCTL_LOG: its arguments. The answers are the shapes of a real busctl 262 asked about a
// real Chromium (2026-12-06): `{type, data}` at every level, a call's reply an array, no reply to a command; a property or
// a name that is not there is a line on stderr and exit 1. `fakeBus(env)` is the tests' hand on the same file.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};

const write = (file, bus) => {
  const temp = `${file}.${process.pid}`;

  writeFileSync(temp, JSON.stringify(bus));
  renameSync(temp, file); // whole, for a call that reads meanwhile
};

/** The bus of a test server (`srv.env`): `set(name, player)`, `player(name)`, `edit(name, changes)`, `drop(name)`, its log
 *  as lines. */
export function fakeBus(env) {
  const file = env.FAKEBUSCTL_FILE;

  const change = fn => {
    const bus = { players: {}, ...read(file) };

    fn(bus);
    write(file, bus);
  };

  return {
    set: (name, player) =>
      change(bus => {
        bus.players[name] = { at: 0, PlaybackStatus: 'Playing', positionMs: 0, since: Date.now(), ...player };
      }),
    edit: (name, changes) => change(bus => Object.assign(bus.players[name], changes)),
    drop: name => change(bus => delete bus.players[name]),
    fail: words => change(bus => (words ? (bus.fail = words) : delete bus.fail)),
    player: name => read(file).players?.[name],
    log: () => {
      try {
        return readFileSync(env.FAKEBUSCTL_LOG, 'utf8').split('\n').filter(Boolean);
      } catch {
        return [];
      }
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

function main(argv) {
  const file = process.env.FAKEBUSCTL_FILE;

  if (process.env.FAKEBUSCTL_LOG) appendFileSync(process.env.FAKEBUSCTL_LOG, `${argv.join(' ')}\n`);
  const [verb, name, , face, method, ...args] = argv.filter(arg => !arg.startsWith('--'));
  const bus = read(file);
  const all = bus.players || {};

  const refuse = words => {
    process.stderr.write(`${words}\n`);
    process.exit(1);
  };

  const out = value => process.stdout.write(`${JSON.stringify(value)}\n`);

  if (!argv.includes('--user')) refuse('the fake has the user’s bus alone');
  if (bus.fail) refuse(bus.fail);

  if (name === 'org.freedesktop.DBus' && method === 'ListNames') {
    return out({
      type: 'as',
      data: [['org.freedesktop.DBus', ':1.7', 'org.freedesktop.systemd1', ...Object.keys(all)]],
    });
  }

  const player = all[name];

  if (!player) refuse('Call failed: The name is not activatable');
  if (player.mute) refuse('Call failed: Connection timed out');
  const track = player.tracks?.[player.at];
  const playing = player.PlaybackStatus === 'Playing';
  const positionMs = playing ? player.positionMs + Date.now() - player.since : player.positionMs;
  const ref = `/org/fake/Track${player.at}`;
  const move = changes => write(file, { ...bus, players: { ...all, [name]: { ...player, ...changes } } });
  const moved = changes => move({ positionMs, since: Date.now(), ...changes });
  const bool = data => ({ type: 'b', data });

  if (face === 'org.freedesktop.DBus.Properties' && method === 'GetAll') {
    if (args[1] === 'org.mpris.MediaPlayer2') {
      return out({ type: 'a{sv}', data: [{ CanQuit: bool(false), Identity: { type: 's', data: player.Identity } }] });
    }

    const meta =
      track && player.PlaybackStatus !== 'Stopped'
        ? {
            'mpris:trackid': { type: 'o', data: ref },
            'xesam:title': { type: 's', data: track.title },
            'xesam:artist': { type: 'as', data: [track.artist] },
            ...(track.album && { 'xesam:album': { type: 's', data: track.album } }),
            ...(track.lengthMs && { 'mpris:length': { type: 'x', data: track.lengthMs * 1000 } }),
            ...(track.artUrl && { 'mpris:artUrl': { type: 's', data: track.artUrl } }),
            ...(track.url && { 'xesam:url': { type: 's', data: track.url } }),
          }
        : {};

    return out({
      type: 'a{sv}',
      data: [
        {
          CanControl: bool(true),
          CanSeek: bool(player.CanSeek !== false),
          Metadata: { type: 'a{sv}', data: meta },
          PlaybackStatus: { type: 's', data: player.PlaybackStatus },
          Position: { type: 'x', data: Math.round(positionMs * 1000) },
          Volume: { type: 'd', data: player.Volume ?? 1 },
        },
      ],
    });
  }

  if (verb === 'get-property' && method === 'Volume') return out({ type: 'd', data: player.Volume ?? 1 });

  if (verb === 'set-property' && method === 'Volume' && args[0] === 'd') {
    return player.deaf ? undefined : move({ Volume: Number(args[1]) });
  }

  const step = by => {
    const count = player.tracks?.length || 1;

    moved({ at: (player.at + by + count) % count, positionMs: 0 });
  };

  if (verb === 'call' && face === 'org.mpris.MediaPlayer2.Player') {
    if (method === 'Play') return moved({ PlaybackStatus: 'Playing' });
    if (method === 'Pause') return moved({ PlaybackStatus: 'Paused' });
    if (method === 'Next') return step(1);
    if (method === 'Previous') return step(-1);

    if (method === 'SetPosition' && args[0] === 'ox') {
      return args[1] === ref ? moved({ positionMs: Number(args[2]) / 1000 }) : undefined; // another track's: nothing, as MPRIS says
    }
  }

  return refuse(`the fake knows no such call: ${argv.join(' ')}`);
}
