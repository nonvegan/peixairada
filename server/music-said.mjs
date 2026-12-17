// What a music source says, before anything else reads it (2026-12-06, the review): a song's name is its maker's, a
// playlist's whoever shared it, a speaker's whoever set it up, and a file of one's own is all of somebody's words. So each
// field is what it is said to be by the time the rest has it — a name a line of text, a length a number, an address one of
// Spotify's own form or none — and a cover is fetched from the sources' own hosts alone. The page escapes what it draws
// all the same.
/** A stand-in for Spotify, the tests': this machine's alone, as your sign-in goes to it. */
export const standIn = name => {
  const said = process.env[name] || '';

  if (!said || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(said)) return said;
  console.error(`[peixairada] Spotify: ${name} is not a loopback address: not used`);
  return '';
};

const SPOTIFY_API = standIn('SPOTIFY_API') && new URL(standIn('SPOTIFY_API')).origin;

/** Where Spotify and YouTube Music keep their pictures: no other host is asked for one. */
const COVER_HOSTS = /(?:^|\.)(?:scdn\.co|spotifycdn\.com|ytimg\.com|ggpht\.com|googleusercontent\.com)$/;
const CTL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g;
const TURNS = /[\u202a-\u202e\u2066-\u2069]/g; // a direction forced on what follows: the rest of the line would turn with it

/** A name as one line of text: no control character, nothing that turns its line round, at most `max` letters. Not text:
 *  none. */
export const text = (value, max = 300) =>
  typeof value === 'string'
    ? value
        .slice(0, max * 2)
        .replace(CTL, ' ')
        .replace(TURNS, '')
        .slice(0, max)
    : '';

/** A whole number from 0 to `max`; anything else is 0. */
export const whole = (value, max) =>
  Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Math.round(Number(value)))) : 0;

export const DAY_MS = 24 * 3600_000;

/** An address of Spotify's own form (`form`), else null: none of these is ever words. */
export const uriOf = (value, form) => (typeof value === 'string' && form.test(value) ? value : null);

export const listOf = value => (Array.isArray(value) ? value.filter(Boolean) : []);

// ---- the cover ---------------------------------------------------------------------------------------------------------
/** An image's kind by its first bytes — whatever it was called: a browser's cover file has no extension. */
export function imageType(bytes) {
  if (bytes.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('latin1'))) return 'image/gif';

  return bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
    ? 'image/webp'
    : null;
}

/** An address the server may ask for a cover: https, at one of the sources' own hosts (COVER_HOSTS). */
export function coverUrl(address) {
  const url = URL.canParse(address) ? new URL(address) : null;

  if (!url) return null;
  if (SPOTIFY_API && url.origin === SPOTIFY_API) return url;
  return url.protocol === 'https:' && !url.port && COVER_HOSTS.test(url.hostname) ? url : null;
}

/** A cover from such an address, `{type, bytes}`: nowhere else by a redirect, given up past `max` bytes, an image by its
 *  own bytes. Null: none of that. */
export async function coverBytes(address, max) {
  const url = coverUrl(address);

  if (!url) return null;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const parts = [];
  let size = 0;

  for await (const part of response.body || []) {
    size += part.length;
    if (size > max) return null; // leaving the loop lets the rest of it go
    parts.push(part);
  }

  const bytes = Buffer.concat(parts);
  const type = imageType(bytes);

  return response.ok && type ? { type, bytes } : null;
}
