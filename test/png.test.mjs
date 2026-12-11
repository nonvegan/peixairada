// A floor plan made small (lib/png.mjs, 2026-12-10): every colour type and depth read, every row filter undone, a box
// cropped and shrunk with a wall still a line, a box past the image's edge clear there, and a large image read as a
// stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { planInk, pngChunks, pngHeader, pngWrite } from '../lib/png.mjs';

/** The rows a filter of `kind` writes for `rows` (each its bytes, unfiltered), as PNG puts them: filter byte first. */
function filtered(rows, kind, bpp) {
  const out = [];
  let prev = new Uint8Array(rows[0].length);

  for (const [index, row] of rows.entries()) {
    const type = kind === 'mixed' ? index % 5 : kind;
    const line = new Uint8Array(row.length + 1);

    line[0] = type;

    for (let at = 0; at < row.length; at++) {
      const left = at >= bpp ? row[at - bpp] : 0;
      const up = prev[at];
      const corner = at >= bpp ? prev[at - bpp] : 0;
      const guess = left + up - corner;
      const toLeft = Math.abs(guess - left);
      const toUp = Math.abs(guess - up);
      const toCorner = Math.abs(guess - corner);
      const paeth = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      const by = type === 0 ? 0 : type === 1 ? left : type === 2 ? up : type === 3 ? (left + up) >> 1 : paeth;

      line[at + 1] = (row[at] - by) & 255;
    }

    out.push(line);
    prev = row;
  }

  return Buffer.concat(out);
}

/** What a plan made small says: its width, height, and the alpha of each pixel. */
function alphaOf(png) {
  const { width, height, type } = pngHeader(png);

  assert.equal(type, 4, 'grey and alpha');

  const raw = inflateSync(
    Buffer.concat(
      pngChunks(png)
        .filter(chunk => chunk.type === 'IDAT')
        .map(chunk => chunk.data),
    ),
  );

  const at = (px, py) => raw[py * (1 + width * 2) + 1 + px * 2 + 1];

  return { width, height, at };
}

/** A white image with a black line across at `line`, a palette PNG of 8 bits unless said otherwise.
 *  @param {{ width: number, height: number, line: number, kind?: number | 'mixed' }} shape */
function plan({ width, height, line, kind = 0 }) {
  const rows = Array.from({ length: height }, (_, py) => new Uint8Array(width).fill(py === line ? 1 : 0));

  return pngWrite({
    width,
    height,
    type: 3,
    raw: filtered(rows, kind, 1),
    palette: [
      [255, 255, 255],
      [0, 0, 0],
    ],
  });
}

test('every row filter undone: a line one pixel wide, in a box twelve times as large, is still a line', async () => {
  for (const kind of /** @type {(number | 'mixed')[]} */ ([0, 1, 2, 3, 4, 'mixed'])) {
    const png = plan({ width: 1200, height: 600, line: 300, kind });
    const out = alphaOf((await planInk(png, { x0: 0, y0: 0, x1: 1200, y1: 600 }, 100)).png);

    assert.deepEqual([out.width, out.height], [100, 50], `${kind}: shrunk to 100 on the long side`);
    assert.ok(out.at(50, 25) >= 170, `${kind}: the line, dark (${out.at(50, 25)})`);
    assert.equal(out.at(50, 10), 0, `${kind}: white is clear`);
  }
});

test('a box: cropped, never grown, and clear past the image', async () => {
  const png = plan({ width: 400, height: 300, line: 150 });
  let out = alphaOf((await planInk(png, { x0: 100, y0: 100, x1: 300, y1: 200 }, 1400)).png);

  assert.deepEqual([out.width, out.height], [200, 100], 'a small box keeps its pixels');
  assert.equal(out.at(10, 50), 255, 'the line, at its row in the box');

  out = alphaOf((await planInk(png, { x0: -200, y0: 100, x1: 200, y1: 200 }, 1400)).png);
  assert.deepEqual([out.width, out.height], [400, 100]);
  assert.equal(out.at(100, 50), 0, 'left of the image: clear');
  assert.ok(out.at(300, 50) > 0, 'on it: the line');

  out = alphaOf((await planInk(png, { x0: 500, y0: 0, x1: 600, y1: 100 }, 1400)).png);
  assert.deepEqual([out.width, out.height, out.at(50, 50)], [100, 100, 0], 'wholly outside: clear, the size asked');
});

test('every colour type and depth: grey, RGB, palette, grey-alpha, RGBA, 1 to 16 bits', async () => {
  // two pixels each: black, then white — or, with alpha, black and clear
  const cases = [
    { type: 0, depth: 8, rows: [[0, 255]] },
    { type: 0, depth: 1, rows: [[0b01000000]] },
    { type: 0, depth: 16, rows: [[0, 0, 255, 255]] },
    { type: 2, depth: 8, rows: [[0, 0, 0, 255, 255, 255]] },
    {
      type: 3,
      depth: 2,
      rows: [[0b01000000]],
      palette: [
        [255, 255, 255],
        [0, 0, 0],
      ],
    },
    {
      type: 3,
      depth: 8,
      rows: [[0, 1]],
      palette: [
        [0, 0, 0],
        [0, 0, 0],
      ],
      alpha: [255, 0],
    }, // the second clear by tRNS
    { type: 4, depth: 8, rows: [[0, 255, 0, 0]] },
    { type: 6, depth: 8, rows: [[0, 0, 0, 255, 0, 0, 0, 0]] },
  ];

  for (const { type, depth, rows, palette, alpha } of cases) {
    const bpp = Math.max(1, ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type] * depth) >> 3);

    const png = pngWrite({
      width: 2,
      height: 1,
      type,
      depth,
      raw: filtered(
        rows.map(row => Uint8Array.from(row)),
        0,
        bpp,
      ),
      palette,
      alpha,
    });

    const out = alphaOf((await planInk(png, { x0: 0, y0: 0, x1: 2, y1: 1 })).png);
    const name = `type ${type}, ${depth} bits`;

    assert.deepEqual([out.at(0, 0), out.at(1, 0)], [255, 0], `${name}: black is ink, white or clear is none`);
  }
});

test('refused: not a PNG, an interlaced one; one cut short says so', async () => {
  await assert.rejects(planInk(Buffer.from('not a png at all'), { x0: 0, y0: 0, x1: 1, y1: 1 }), /not a PNG/);

  const png = plan({ width: 8, height: 8, line: 4 });
  const interlaced = Buffer.from(png);

  interlaced[8 + 8 + 12] = 1; // IHDR's interlace byte (its CRC is not checked here)
  await assert.rejects(planInk(interlaced, { x0: 0, y0: 0, x1: 8, y1: 8 }), /interlaced/);

  const rows = Array.from({ length: 4 }, () => new Uint8Array(8));
  const short = pngWrite({ width: 8, height: 8, type: 3, raw: filtered(rows, 0, 1), palette: [[255, 255, 255]] });

  await assert.rejects(planInk(short, { x0: 0, y0: 0, x1: 8, y1: 8 }), /ends early/);
});

test('a large plan read as a stream, the rows below the box never read', async () => {
  const png = plan({ width: 6000, height: 3000, line: 1000, kind: 'mixed' });
  const started = Date.now();
  const out = alphaOf((await planInk(png, { x0: 1000, y0: 500, x1: 5000, y1: 1500 }, 1400)).png);

  assert.deepEqual([out.width, out.height], [1400, 350]);
  assert.ok(out.at(700, 175) > 100, 'the line, where it is in the box');
  assert.ok(Date.now() - started < 5000, `in ${Date.now() - started} ms`);
});
