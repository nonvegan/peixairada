// ---- the drawers' font (2026-11-28): Settings › Terminal › Font ----------------------------------------------------
// The drawer's stack is the Mac's — SF Mono, Menlo — and anywhere else the browser's monospace (Consolas on Windows). A
// font picked here goes first and the stack stays behind it, for what it lacks. The list is what this computer has of
// the monospace fonts people use — a page cannot list them, so each is looked for (fontsHere) — and, where the browser
// lets a page ask (Chrome's queryLocalFonts, a prompt the first time), every family it has; else a name typed. Under the
// row a small terminal shows it, an xterm of its own drawn as the drawers are (2026-12-17, termPreview): a Powerline
// prompt with its icons, a diff in a box, the cursor; its line names no glyphs (2026-11-29). Every drawer and tile takes
// a change at once, refitted.
const TERM_STACK = 'ui-monospace, SFMono-Regular, Menlo, monospace';

// None of those has what a prompt draws its segments and icons with (the private-use area): boxes, till a patched font was
// installed. Two switches draw them without one (2026-12-15, both on at first). Built-in glyphs: xterm draws the lines,
// blocks and Powerline's shapes (U+E0B0–E0BF) itself, to the cell's edges and whatever the font — `customGlyphs`, as
// Windows Terminal's builtin glyphs, and on the GPU alone. Built-in icons, which Windows Terminal leaves to the font: the
// board's own font of them (tokens.css), the last of the stack, so a patched font's win.
const ICON_FONT = 'Peix Icons';

// The usual suspects: the Nerd Fonts' and the Powerline-patched first (they carry the glyphs), then the plain ones.
const TERM_FONTS = [
  'CaskaydiaCove Nerd Font Mono',
  'CaskaydiaCove Nerd Font',
  'CaskaydiaMono Nerd Font Mono',
  'CaskaydiaMono Nerd Font',
  'Cascadia Code PL',
  'Cascadia Mono PL',
  'MesloLGS NF',
  'MesloLGS Nerd Font Mono',
  'MesloLGM Nerd Font Mono',
  'JetBrainsMono Nerd Font Mono',
  'JetBrainsMono Nerd Font',
  'FiraCode Nerd Font Mono',
  'FiraCode Nerd Font',
  'Hack Nerd Font Mono',
  'Hack Nerd Font',
  'SauceCodePro Nerd Font Mono',
  'Iosevka Nerd Font Mono',
  'UbuntuMono Nerd Font Mono',
  'DejaVuSansM Nerd Font Mono',
  'GeistMono Nerd Font Mono',
  'Monaco Nerd Font Mono',
  'Monaco Nerd Font',
  'Meslo LG S for Powerline',
  'Source Code Pro for Powerline',
  'DejaVu Sans Mono for Powerline',
  'Fira Mono for Powerline',
  'Cascadia Code',
  'Cascadia Mono',
  'JetBrains Mono',
  'Fira Code',
  'Fira Mono',
  'Source Code Pro',
  'IBM Plex Mono',
  'Iosevka',
  'Hack',
  'Monaspace Neon',
  'Geist Mono',
  'Roboto Mono',
  'Ubuntu Mono',
  'Adwaita Mono',
  'DejaVu Sans Mono',
  'Liberation Mono',
  'Noto Sans Mono',
  'SF Mono',
  'Menlo',
  'Monaco',
  'Consolas',
  'Lucida Console',
  'Courier New',
];

const tf = {
  prev: /** @type {{ xt: import('@xterm/xterm').Terminal, gpu: any } | null} */ (null), // the terminal under the row
  found: null,
  all: null,
  worn: '', // the family whose files were last asked for
  faces: /** @type {FontFace[]} */ ([]), // …and its faces, registered
  unfiled: false, // no file of it came: the canvases do without
  loading: /** @type {Promise<void> | null} */ (null), // a font on its way: a drawer attached meanwhile waits for it
};

/** A family's name as it may stand in a stack: letters, digits, spaces and the few marks names carry, nothing that
 *  would end its quotes. */
const fontName = name =>
  String(name || '')
    .replace(/[^\p{L}\p{N} ._()+&'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

function termFontFamily() {
  const name = fontName(prefs.termFont);

  return `${name ? `"${name}", ` : ''}${TERM_STACK}${prefs.termIcons ? `, "${ICON_FONT}"` : ''}`;
}

/** Which of these families this computer has: text in one lays out unlike the same text in each generic family it
 *  would otherwise fall back to — two, so a font the browser's monospace already is still counts. By layout, not a
 *  canvas: WebKit's canvas resolves the system's fonts alone, its layout every installed one, and the drawer is laid
 *  out (2026-12-03). Every probe is written before any is read: one layout for the whole list. */
function fontsHere(names) {
  const bases = ['monospace', 'serif', 'sans-serif'];
  const box = document.createElement('div');

  const probe = family => {
    const span = document.createElement('span');

    span.style.fontFamily = family;
    span.textContent = 'mmmmmmmmmmlli1WW@#{}';
    box.append(span);
    return span;
  };

  box.style.cssText =
    'position: absolute; left: -10000px; top: 0; visibility: hidden; white-space: pre; font-size: 40px; contain: layout style';

  const bare = bases.map(probe);
  const named = names.map(name => bases.map(base => probe(`"${fontName(name)}", ${base}`)));

  document.body.append(box);
  const widths = bare.map(span => span.getBoundingClientRect().width);

  const found = new Set(
    names.filter((name, index) => named[index].some((span, at) => span.getBoundingClientRect().width !== widths[at])),
  );

  box.remove();
  return found;
}

const fontHere = name => fontsHere([name]).has(name);

/** Whether a canvas draws in this family: WebKit's knows the system's fonts and the page's own, Chrome's every one. */
function canvasKnows(name) {
  const context = document.createElement('canvas').getContext('2d');

  const width = family => {
    context.font = `40px ${family}`;
    return context.measureText('mmmmmmmmmmlli1WW@#{}').width;
  };

  return ['monospace', 'serif'].some(base => width(`"${name}", ${base}`) !== width(base));
}

// The picked font for the canvases (2026-12-12). xterm measures its cell on a canvas whichever renderer draws, and the
// GPU's draws its glyphs on one; where that canvas does not know the font, the cells were SF Mono's, 3% wide of Monaco's,
// and the GPU's glyphs SF Mono's, a Nerd Font's icons blank. So its files are had from the server and registered under
// its own name: a web font, which a canvas draws. With none to be had, the drawer wears it as the layout finds it.
async function loadTermFont(name) {
  if (name === tf.worn) return;
  tf.worn = name;
  tf.unfiled = false;
  for (const face of tf.faces.splice(0)) document.fonts.delete(face);
  if (!name || canvasKnows(name)) return;

  const ask = `/api/font?family=${encodeURIComponent(name)}`;

  try {
    const { faces } = await api('GET', ask);

    const loaded = await Promise.all(
      faces.map(async (face, index) => {
        const response = await fetch(`${ask}&face=${index}`, { headers: keyHeaders() });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return new FontFace(name, await response.arrayBuffer(), face).load();
      }),
    );

    if (tf.worn !== name) return; // another picked meanwhile
    for (const face of loaded) document.fonts.add(face);
    tf.faces = loaded;
  } catch (error) {
    console.warn(`the files of ${name}: ${error.message}`);
  }

  if (tf.worn === name) tf.unfiled = !tf.faces.length;
}

/** The list: Default, what was found of TERM_FONTS (or every family, once asked), the one worn though not found, then
 *  the ways to more. Found once, when the pane first shows or the box is reached. */
function termFontFill(look = true) {
  if (look && !tf.found) {
    const here = fontsHere(TERM_FONTS);

    tf.found = TERM_FONTS.filter(name => here.has(name));
  }

  const worn = fontName(prefs.termFont);
  const listed = tf.all || tf.found || [];
  const option = (value, label) => `<option value="${esc(value)}">${esc(label)}</option>`;

  const rest =
    worn && !listed.includes(worn)
      ? option(worn, (tf.found || tf.all) && !fontHere(worn) ? `${worn} — not found` : worn)
      : '';

  $('#termFont').innerHTML =
    option('', 'Default') +
    (listed.length || rest
      ? `<optgroup label="${tf.all ? 'Every font here' : 'On this computer'}">${listed.map(name => option(name, name)).join('')}${rest}</optgroup>`
      : '') +
    (window.queryLocalFonts && !tf.all ? option('*more', 'More fonts on this computer…') : '') +
    option('*other', 'Other…');

  $('#termFont').value = worn;
}

/** What the terminal under the row says: a prompt, a diff in a box, the prompt again and the cursor. The segments are
 *  their colour inverted, so their words are the ground's own in either half. The first code is the alternate screen's:
 *  xterm draws no cursor before a focus, which this one never has, but there. */
function previewText() {
  const sgr = (codes, text) => `\x1b[${codes}m${text}\x1b[0m`;
  const WIDE = 25; // the box, between its sides

  const prompt = `${
    sgr('34;7', ' \uf07b ~/peixairada ') + sgr('34;42', '\ue0b0') + sgr('32;7', ' \ue0a0 main ') + sgr('32', '\ue0b0')
  } `;

  const side = sgr('90', '│');
  const row = (codes, text) => side + sgr(codes, ` ${text}`.padEnd(WIDE)) + side;
  const hunk = '@@ -1 +1 @@';

  return `\x1b[?1049h\x1b[H${[
    `${prompt}${sgr('33', 'git')} diff ${sgr('90', '-w')}`,
    sgr('90', '╭─ ') + sgr('36', hunk) + sgr('90', ` ${'─'.repeat(WIDE - hunk.length - 3)}╮`),
    row('31', '-  let foobar = 10;'),
    row('32', '+  const foobar = 10;'),
    sgr('90', `╰${'─'.repeat(WIDE)}╯`),
    prompt,
  ].join('\r\n')}`;
}

/** The terminal under Font's row (2026-12-17): a real one, with no process behind it. It was markup with the arrows cut by
 *  CSS, in rows a fifth lower than a drawer's and off the device's pixels, where Built-in glyphs made no difference one
 *  could see. Made when the pane first shows — before that there is nothing to measure — and kept; then it takes the
 *  drawers' options, and their renderer. Its context on the GPU is one more than GPU_MAX, under WebKit's 16. */
function termPreview() {
  const box = $('#termFontPrev');

  if (!tf.prev) {
    if (!box.clientWidth) return;

    const xt = new Terminal({
      cols: 44,
      rows: 6,
      fontFamily: termFontFamily(),
      fontSize: termFontSize(),
      customGlyphs: prefs.termGlyphs,
      lineHeight: 1.1,
      scrollback: 0,
      cursorInactiveStyle: 'block',
      disableStdin: true,
      theme: xtTheme(),
    });

    xt.open(box);
    exactGlyphs(xt);
    xt.write(previewText());
    tf.prev = { xt, gpu: null };
  }

  const { prev } = tf;

  prev.xt.options.theme = xtTheme();
  prev.xt.options.fontFamily = termFontFamily();
  prev.xt.options.fontSize = termFontSize();
  prev.xt.options.customGlyphs = prefs.termGlyphs;

  const on = !!prefs.termGpu && gpuHere();

  const asText = () => {
    prev.gpu?.dispose(); // xterm draws as text again, with a renderer of its own making
    prev.gpu = null;
    exactGlyphs(prev.xt);
  };

  if (on === !!prev.gpu) return;
  if (!on) return asText();

  try {
    const addon = new WebglAddon.WebglAddon();

    addon.onContextLoss(asText); // the GPU again when the pane next shows
    prev.xt.loadAddon(addon);
    prev.gpu = addon;
  } catch (error) {
    console.warn(`the font's preview on the GPU: ${error.message}`); // the renderer it had stays
  }
}

/** The line under Font, and the terminal under its row. The line names no glyphs (2026-11-29). */
function termFontSay() {
  const worn = fontName(prefs.termFont);

  $('#termFontSay').textContent = !worn
    ? 'SF Mono or Menlo, else the browser’s monospace'
    : !fontHere(worn)
      ? `${worn} is not on this computer — the drawer wears its default`
      : tf.unfiled
        ? `Its file is in neither of the Mac’s Fonts folders — the drawer spaces it as its default`
        : '';

  termPreview();
}

/** Every drawer and tile in the font now — refitted, its cells another size — once the page has it. */
function applyTermFont() {
  const name = fontName(prefs.termFont);
  const family = termFontFamily();

  // the icons' too, before a drawer draws one: a canvas asked for a font not here yet draws without it, and keeps that
  const icons = prefs.termIcons && document.fonts.load(`12px "${ICON_FONT}"`, '\ue0a0').catch(() => null);

  const wear = loadTermFont(name)
    .then(() => name && document.fonts.load(`12px "${name}"`))
    .catch(() => null)
    .then(() => icons)
    .then(() => {
      if (family !== termFontFamily()) return; // another picked meanwhile, whose turn comes

      const minis = [...sp.minis.values()].filter(mini => mini.xt); // Space's, read for a question, never shown: no crop
      const open = terms.filter(tm => tm.xt);

      // All of them off it first: the name can be the one they wear with other glyphs behind it now, and xterm measures
      // — and the GPU's atlas, which the drawers share, is drawn again — only when the name changes.
      for (const wears of [TERM_STACK, family]) {
        for (const { xt } of [...open, ...minis, ...(tf.prev ? [tf.prev] : [])]) xt.options.fontFamily = wears;
      }

      for (const tm of open) fitTerm(tm);
      termFontSay();
    })
    .finally(() => {
      if (tf.loading === wear) tf.loading = null;
    });

  tf.loading = wear;
}

/** The font had, or a second gone: what a drawer attached as the page loads waits for, so the first size its PTY is told
 *  is the font's own. Nothing on its way, null. */
const termFontSoon = () => tf.loading && Promise.race([tf.loading, new Promise(resolve => setTimeout(resolve, 1000))]);

/** The name box under Font: a dependent row, greyed with its reason until Other… is picked — never hidden (2026-12-03). */
function termFontOther(on) {
  const row = $('#termFontOtherRow');
  const say = row.querySelector('small');

  row.classList.toggle('off', !on);
  $('#termFontOther').disabled = !on;
  say.textContent = on ? say.dataset.d : say.dataset.off;
}

function wearTermFont(name) {
  prefs.termFont = fontName(name) || null;
  savePrefs();
  termFontFill(false);
  termFontSay();
  applyTermFont();
}

$('#termFont').addEventListener('focus', () => {
  if (!tf.found) termFontFill();
});

$('#termFont').addEventListener('change', async event => {
  const value = event.target.value;

  termFontOther(value === '*other');

  if (value === '*other') {
    $('#termFontOther').value = fontName(prefs.termFont);
    $('#termFontOther').focus();
    return;
  }

  if (value === '*more') {
    try {
      const fonts = await window.queryLocalFonts();

      tf.all = [...new Set(fonts.map(font => font.family))].sort((one, two) => one.localeCompare(two));
    } catch (error) {
      note($('#termFont'), `The browser did not list its fonts: ${error.message}`, true);
    }

    termFontFill(false);
    return;
  }

  wearTermFont(value);
});

$('#termFontOther').addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  wearTermFont(event.target.value);
  termFontOther(false);
});

$('#termGlyphs').checked = prefs.termGlyphs;

$('#termGlyphs').addEventListener('change', event => {
  prefs.termGlyphs = event.target.checked;
  savePrefs();
  for (const { xt } of terms) if (xt) xt.options.customGlyphs = prefs.termGlyphs; // xterm draws again by itself
  termFontSay();
});

$('#termIcons').checked = prefs.termIcons;

$('#termIcons').addEventListener('change', event => {
  prefs.termIcons = event.target.checked;
  savePrefs();
  applyTermFont();
});

// Settings opens on its last pane before the dialog shows: the preview is made once its box has a size
new ResizeObserver(() => tf.prev || termPreview()).observe($('#termFontPrev'));

queueMicrotask(() => {
  termFontFill(false);
  termFontSay();
  termFontOther(false);
  if (prefs.termFont || prefs.termIcons) applyTermFont();
}); // xtTheme and the theme's colours are declared further down
