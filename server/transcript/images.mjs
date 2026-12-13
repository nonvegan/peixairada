// A transcript's pictures: what Claude read (a Read of a PNG, a screenshot) and what you pasted into a prompt. Claude Code
// writes each as a base64 `image` block inside the line; the entry carries only a reference ({id, type}), and the bytes
// wait here for the page to ask (GET /api/sessions/:id/images/:img). An entry goes over the stream and sits in memory
// for every open chat, and one chat's screenshots can be megabytes.
//
// Only what the bytes say they are is kept: a PNG, JPEG, GIF or WebP by their first few (never an SVG, which runs
// script), and no larger than IMG_MAX. The bytes are kept for open chats only (session.loaded), newest last, until
// HELD_MAX in all; one let go is read again from the transcript when asked for.

import { closeSync, openSync, statSync } from 'node:fs';
import { readLines } from './read.mjs';

const IMG_MAX = 10 * 1024 * 1024;
const HELD_MAX = 96 * 1024 * 1024;
const KEY_RE = /^[\w-]{1,128}$/; // a tool_use_id (toolu_…) or a line's uuid
const IMG_RE = /^([\w-]{1,128})\.(\d{1,2})$/;

/** What the bytes are, by their first few: a PNG, JPEG, GIF or WebP, or null. */
export function picType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6))) return 'image/gif';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** @type {Map<string, {bytes: Buffer, type: string}>} `<session id>/<img id>`, oldest first */
const held = new Map();

let heldBytes = 0;

/** One block's picture as bytes and their type, or null: base64 only, a known kind, not too large. */
function decode(part) {
  const data = part?.type === 'image' && part.source?.type === 'base64' ? part.source.data : null;

  if (typeof data !== 'string' || data.length > (IMG_MAX * 4) / 3 + 4) return null;
  const bytes = Buffer.from(data, 'base64');
  const type = picType(bytes);

  return type ? { bytes, type } : null;
}

function hold(sessionId, id, pic) {
  const slot = `${sessionId}/${id}`;
  const was = held.get(slot);

  if (was) {
    heldBytes -= was.bytes.length;
    held.delete(slot);
  }

  held.set(slot, pic);
  heldBytes += pic.bytes.length;

  for (const [oldest, kept] of held) {
    if (heldBytes <= HELD_MAX) break;
    held.delete(oldest);
    heldBytes -= kept.bytes.length;
  }
}

/** The pictures among a line's blocks (a tool result's content, or a prompt's), as references for its entry: `key` is the
 *  tool_use_id or the line's uuid, and a picture's id is `<key>.<n>`, n its place among the blocks. */
export function noteImages(session, key, blocks) {
  if (!session.loaded || !Array.isArray(blocks) || typeof key !== 'string' || !KEY_RE.test(key)) return []; // a chat not open keeps no entries
  const refs = [];

  blocks.forEach((part, index) => {
    if (part?.type !== 'image' || index > 99) return;
    const pic = decode(part);

    if (!pic) return;
    const id = `${key}.${index}`;

    refs.push({ id, type: pic.type });
    hold(session.id, id, pic);
  });

  return refs;
}

/** The blocks a line holds for `key`: a tool result's content, or the prompt's own when the line's uuid is the key. */
function blocksFor(line, key) {
  const content = line?.message?.content;

  if (!Array.isArray(content)) return null;
  if (line.uuid === key) return content;
  return content.find(block => block?.type === 'tool_result' && block.tool_use_id === key)?.content ?? null;
}

/** A picture by its id: held, else read again from the chat's transcript (a line that names the key, parsed only then). */
export function imageOf(session, imgId) {
  const match = IMG_RE.exec(String(imgId || ''));

  if (!match || !session) return null;
  const slot = `${session.id}/${imgId}`;
  const kept = held.get(slot);

  if (kept) {
    held.delete(slot);
    held.set(slot, kept); // used: newest again
    return kept;
  }

  if (!session.file) return null;
  const [, key, nth] = match;
  const needle = JSON.stringify(key);

  let found = null;
  let fd;

  try {
    fd = openSync(session.file, 'r');

    readLines(fd, 0, statSync(session.file).size, text => {
      if (found || !text.includes(needle)) return;
      let line;

      try {
        line = JSON.parse(text);
      } catch {
        return; // a line cut short (one being written): not the one asked for
      }

      const blocks = blocksFor(line, key);

      if (Array.isArray(blocks)) found = decode(blocks[Number(nth)]);
    });
  } catch {
    return null; // the transcript gone or unreadable: the picture is as gone as it
  } finally {
    if (fd !== undefined) closeSync(fd);
  }

  if (found) hold(session.id, imgId, found);
  return found;
}
