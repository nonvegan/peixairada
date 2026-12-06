// Routes: music (2026-12-06) — what plays, the remote, the devices, the cover, signing in and out.
import { json, jsonBody, NEXT } from '../http.mjs';
import {
  musicAct,
  musicArt,
  musicDevices,
  musicLogout,
  musicQueue,
  musicSummary,
  musicTab,
  spotifyLogin,
} from '../music.mjs';

/** A failure as the page reads it: the source's own words and why (`signin`, `premium`, `device`, `rate`…). */
const refuse = (res, error) => {
  if (!error.why) throw error;
  return json(res, error.status || 502, { error: error.message, why: error.why });
};

/** Music: the source the setup names, as a remote. */
export async function musicRoutes(req, res, url, path) {
  if (!path.startsWith('/api/music')) return NEXT;
  if (req.method === 'GET' && path === '/api/music') return json(res, 200, musicSummary());

  // {do: play | pause | toggle | next | prev | seek {ms} | volume {pct} | device {id}} → the summary as expected after it
  if (req.method === 'POST' && path === '/api/music') {
    const body = await jsonBody(req);

    try {
      return json(res, 200, await musicAct(body));
    } catch (error) {
      return refuse(res, error);
    }
  }

  if (req.method === 'GET' && path === '/api/music/devices') {
    try {
      return json(res, 200, { devices: await musicDevices() });
    } catch (error) {
      return refuse(res, error);
    }
  }

  // what plays next: {queue: [track…]}
  if (req.method === 'GET' && path === '/api/music/queue') {
    try {
      return json(res, 200, { queue: await musicQueue() });
    } catch (error) {
      return refuse(res, error);
    }
  }

  // the cover of what plays now, its bytes (the page makes a blob: of them — no new host in its CSP); ?id= the track the
  // page shows, a 404 once another plays
  if (req.method === 'GET' && path === '/api/music/art') {
    const art = await musicArt(url.searchParams.get('id')).catch(() => null);

    if (!art) return json(res, 404, { error: 'no cover' });
    res.writeHead(200, { 'content-type': art.type, 'cache-control': 'no-store', 'content-length': art.bytes.length });
    return res.end(art.bytes);
  }

  // YouTube Music's tab in the app, as the app's page hears it: {title, artist, album, art, playing, ms, durationMs,
  // volume}, or {gone} once closed
  if (req.method === 'POST' && path === '/api/music/tab') {
    await musicTab(await jsonBody(req));
    return json(res, 200, { ok: true });
  }

  // a sign-in: {url} of Spotify's page, for the page to open in the browser
  if (req.method === 'POST' && path === '/api/music/login') {
    try {
      return json(res, 200, await spotifyLogin());
    } catch (error) {
      return refuse(res, error);
    }
  }

  if (req.method === 'POST' && path === '/api/music/logout') {
    musicLogout();
    return json(res, 200, musicSummary());
  }

  return NEXT;
}
