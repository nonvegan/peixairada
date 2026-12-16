// A floor plan, made small (2026-12-10): Eden's plans are PNGs up to 16384 px wide, 157 million pixels a page should
// never decode. Read here as a stream, a row at a time (the inflated image is never whole in memory), cropped to the
// box asked for and shrunk to `max` pixels on its long side. What comes out is the plan's ink alone — how dark each
// pixel was, as alpha, in a grey-and-alpha PNG — so the page paints it in its own ink, either theme. Any colour type,
// depths 1 to 16; not interlaced (Adam7), which is refused.
import { createInflate, crc32, deflateSync } from 'node:zlib';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** A PNG's chunks, `[{type, data}]`, or null when it is none. */
export function pngChunks(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) return null;
  const chunks = [];

  for (let at = 8; at + 12 <= buf.length;) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);

    if (at + 12 + length > buf.length) return null;
    chunks.push({ type, data: buf.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
    if (type === 'IEND') break;
  }

  return chunks;
}

/** Its header: {width, height, depth, type, interlace}, or null. */
export function pngHeader(buf) {
  const head = pngChunks(buf)?.find(chunk => chunk.type === 'IHDR')?.data;

  if (!head || head.length < 13) return null;

  return {
    width: head.readUInt32BE(0),
    height: head.readUInt32BE(4),
    depth: head[8],
    type: head[9],
    interlace: head[12],
  };
}

function chunk(type, data) {
  const head = Buffer.alloc(8);

  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');

  const tail = Buffer.alloc(4);

  tail.writeUInt32BE(crc32(data, crc32(Buffer.from(type, 'latin1'))) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}

/** A PNG from rows already filtered (each its filter byte first): `type` 0 grey · 2 RGB · 3 palette · 4 grey-alpha · 6
 *  RGBA, `palette` [[r, g, b]…] for 3, `alpha` its tRNS bytes. */
export function pngWrite({ width, height, type, depth = 8, raw, palette = null, alpha = null }) {
  const head = Buffer.alloc(13);

  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = depth;
  head[9] = type;

  return Buffer.concat([
    SIG,
    chunk('IHDR', head),
    ...(palette ? [chunk('PLTE', Buffer.from(palette.flat()))] : []),
    ...(alpha ? [chunk('tRNS', Buffer.from(alpha))] : []),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** One row back from its filter, in place: `prev` the row above, unfiltered (zeros above the first). */
function unfilter(filter, cur, prev, bpp) {
  const length = cur.length;

  if (filter === 0) return;

  if (filter === 1) {
    for (let at = bpp; at < length; at++) cur[at] += cur[at - bpp];
    return;
  }

  if (filter === 2) {
    for (let at = 0; at < length; at++) cur[at] += prev[at];
    return;
  }

  if (filter === 3) {
    for (let at = 0; at < length; at++) cur[at] += ((at >= bpp ? cur[at - bpp] : 0) + prev[at]) >> 1;
    return;
  }

  if (filter !== 4) throw new Error(`PNG: filter ${filter} is none`);

  for (let at = 0; at < length; at++) {
    const left = at >= bpp ? cur[at - bpp] : 0;
    const up = prev[at];
    const corner = at >= bpp ? prev[at - bpp] : 0;
    const guess = left + up - corner;
    const toLeft = Math.abs(guess - left);
    const toUp = Math.abs(guess - up);
    const toCorner = Math.abs(guess - corner);

    cur[at] += toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
  }
}

const inkOf = (red, green, blue, opacity) =>
  Math.round((255 - (red * 299 + green * 587 + blue * 114) / 1000) * (opacity / 255));

/** How dark pixel `px` of an unfiltered row is, 0–255, for this header's format: a function `(row, px) => ink`. */
function inkReader({ type, depth }, palette, trns) {
  if (type === 3 || type === 0) {
    const levels = 1 << Math.min(depth, 8);
    const table = new Uint8Array(levels);

    for (let index = 0; index < levels; index++) {
      if (type === 3) {
        const [red = 0, green = 0, blue = 0] = palette?.[index] || [];

        table[index] = inkOf(red, green, blue, trns && index < trns.length ? trns[index] : 255);
      } else {
        const grey = Math.round((index * 255) / (levels - 1));
        const clear = trns && trns.length >= 2 && trns.readUInt16BE(0) === index;

        table[index] = clear ? 0 : 255 - grey;
      }
    }

    if (depth === 8) return (row, px) => table[row[px]];
    if (depth === 16) return (row, px) => table[row[px * 2]];
    const perByte = 8 / depth;
    const mask = levels - 1;

    return (row, px) => table[(row[Math.floor(px / perByte)] >> ((perByte - 1 - (px % perByte)) * depth)) & mask];
  }

  const step = depth === 16 ? 2 : 1;
  const size = CHANNELS[type] * step;

  if (type === 4) return (row, px) => Math.round((255 - row[px * size]) * (row[px * size + step] / 255));

  if (type === 6) {
    return (row, px) =>
      inkOf(row[px * size], row[px * size + step], row[px * size + 2 * step], row[px * size + 3 * step]);
  }

  return (row, px) => inkOf(row[px * size], row[px * size + step], row[px * size + 2 * step], 255);
}

const SIDE_MAX = 32_768; // pixels: Eden's widest plan is half that

/**
 * The plan's ink in `box` ({x0, y0, x1, y1}, the source's pixels; past its edges is clear), at most `max` pixels on its
 * long side:
 * `{png, width, height}`. A pixel out is its box's mean, or most of its darkest where that is darker — a wall one pixel
 * wide in a box twelve wide is still a line.
 */
export async function planInk(buf, box, max = 1400) {
  const chunks = pngChunks(buf);
  const head = chunks && pngHeader(buf);

  if (!head) throw new Error('not a PNG');
  if (head.interlace) throw new Error('an interlaced PNG');
  if (!CHANNELS[head.type]) throw new Error(`PNG colour type ${head.type}`);

  if (!(head.width > 0 && head.width <= SIDE_MAX && head.height > 0 && head.height <= SIDE_MAX)) {
    throw new Error(`a PNG of ${head.width} × ${head.height}`); // before a row of it is made room for
  }

  const palette = [];
  const plte = chunks.find(entry => entry.type === 'PLTE')?.data;

  for (let at = 0; plte && at + 2 < plte.length; at += 3) palette.push([plte[at], plte[at + 1], plte[at + 2]]);
  const trns = chunks.find(entry => entry.type === 'tRNS')?.data || null;
  const ink = inkReader(head, palette, trns);

  const { width, height } = head;
  // the box out may reach past the image: what lies outside it is clear
  const boxW = Math.max(1, box.x1 - box.x0);
  const boxH = Math.max(1, box.y1 - box.y0);
  const scale = Math.max(1, boxW / max, boxH / max);
  const outW = Math.max(1, Math.round(boxW / scale));
  const outH = Math.max(1, Math.round(boxH / scale));
  const x0 = Math.max(0, Math.min(width, Math.floor(box.x0)));
  const x1 = Math.max(x0, Math.min(width, Math.ceil(box.x1)));
  const y0 = Math.max(0, Math.min(height, Math.floor(box.y0)));
  const y1 = Math.max(y0, Math.min(height, Math.ceil(box.y1)));
  const cropW = x1 - x0;

  const outOf = (at, from, size, count) =>
    Math.max(0, Math.min(count - 1, Math.floor(((at + 0.5 - from) * count) / size)));

  const column = new Uint32Array(cropW);
  const perColumn = new Uint32Array(outW);

  for (let at = 0; at < cropW; at++) {
    column[at] = outOf(x0 + at, box.x0, boxW, outW);
    perColumn[column[at]]++;
  }

  const sum = new Float64Array(outW);
  const dark = new Uint8Array(outW);
  const stride = 1 + outW * 2;
  const raw = Buffer.alloc(outH * stride); // grey 0 throughout: the alpha is the plan
  let band = -1;
  let rows = 0;

  const flush = () => {
    if (band < 0 || !rows) return;
    const base = band * stride;

    for (let out = 0; out < outW; out++) {
      if (!perColumn[out]) continue;
      const mean = sum[out] / (perColumn[out] * rows);

      raw[base + 2 + out * 2] = Math.min(255, Math.round(Math.max(mean, dark[out] * 0.7)));
    }

    sum.fill(0);
    dark.fill(0);
    rows = 0;
  };

  const take = (row, py) => {
    if (py < y0 || py >= y1) return;
    const into = outOf(py, box.y0, boxH, outH);

    if (into !== band) {
      flush();
      band = into;
    }

    rows++;

    for (let at = 0; at < cropW; at++) {
      const value = ink(row, x0 + at);
      const out = column[at];

      sum[out] += value;
      if (value > dark[out]) dark[out] = value;
    }
  };

  const bits = CHANNELS[head.type] * head.depth;
  const bpp = Math.max(1, bits >> 3);
  const rowBytes = Math.ceil((width * bits) / 8);
  const lines = [new Uint8Array(rowBytes + 1), new Uint8Array(rowBytes + 1)];

  if (y1 <= y0 || !cropW) {
    return { png: pngWrite({ width: outW, height: outH, type: 4, raw }), width: outW, height: outH }; // all outside
  }

  const inflate = createInflate({ chunkSize: 1 << 20 });
  let line = 0;
  let fill = 0;
  let py = 0;

  inflate.end(Buffer.concat(chunks.filter(entry => entry.type === 'IDAT').map(entry => entry.data)));

  for await (const piece of inflate) {
    for (let at = 0; at < piece.length && py < y1;) {
      const part = Math.min(rowBytes + 1 - fill, piece.length - at);
      const into = lines[line];

      into.set(piece.subarray(at, at + part), fill);
      fill += part;
      at += part;
      if (fill <= rowBytes) continue;

      const cur = into.subarray(1);

      unfilter(into[0], cur, lines[1 - line].subarray(1), bpp);
      take(cur, py);
      line = 1 - line;
      fill = 0;
      py++;
    }

    if (py >= y1) break; // the rows below the box are not read
  }

  flush();
  if (py < y1) throw new Error('PNG: the image ends early');

  for (let at = 0; at < outH; at++) raw[at * stride] = 0;
  return { png: pngWrite({ width: outW, height: outH, type: 4, raw }), width: outW, height: outH };
}
