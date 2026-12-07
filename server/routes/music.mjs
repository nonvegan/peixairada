// Routes: music (2026-12-06) — what plays, the remote, the devices, the covers, what there is to play, signing in and out.
import { json, jsonBody, NEXT } from '../http.mjs';
import {
  musicAct,
  musicArt,
  musicDevices,
  musicLogout,
  musicLook,
  musicPlayerUp,
  musicSummary,
  musicTab,
  spotifyLogin,
} from '../music.mjs';
import { musicAlbumsPick, musicCover, musicLibrary, musicOpened, musicQueue, musicSearch } from '../music-library.mjs';

/** A failure as the page reads it: the source's own words and why (`signin`, `premium`, `device`, `rate`…). */
const refuse = (res, error) => {
  if (!error.why) throw error;
  return json(res, error.status || 502, { error: error.message, why: error.why });
};

// what there is to play (server/music-library.mjs), each a GET: {queue, from}; a search's {songs, artists, albums,
// playlists} (?q=); your library's {liked, albums, playlists}; one opened (?what=, ?from= a later page); what your albums
// play pressed as one, {start} (?shuffle=true)
const READS = {
  '/api/music/queue': () => musicQueue(),
  '/api/music/search': url => musicSearch(url.searchParams.get('q')),
  '/api/music/library': () => musicLibrary(),
  '/api/music/albums/pick': url => musicAlbumsPick(url.searchParams.get('shuffle') === 'true'),
  '/api/music/open': url => musicOpened(url.searchParams.get('what') || '', Number(url.searchParams.get('from')) || 0),
};

/** A cover's bytes, as the kind they are and nothing a browser would rather read in them. */
const picture = (res, art) => {
  if (!art) return json(res, 404, { error: 'no cover' });

  res.writeHead(200, {
    'content-type': art.type,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    'content-length': art.bytes.length,
  });

  return res.end(art.bytes);
};

/** Music: the source the setup names, as a remote. */
export async function musicRoutes(req, res, url, path) {
  if (!path.startsWith('/api/music')) return NEXT;
  if (req.method === 'GET' && path === '/api/music') return json(res, 200, musicSummary());

  // {do: play | pause | toggle | next | prev | seek {ms} | volume {pct} | device {id} | start {set, uri?} or {uris, name?} |
  // queue {uri} | skip {uri, nth} | like {uri, on}} → the summary as expected after it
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

  if (req.method === 'GET' && Object.hasOwn(READS, path)) {
    try {
      return json(res, 200, await READS[path](url));
    } catch (error) {
      return refuse(res, error);
    }
  }

  // a row's cover, by the key its row carries
  if (req.method === 'GET' && path === '/api/music/cover') {
    return picture(res, await musicCover(url.searchParams.get('k')).catch(() => null));
  }

  // the cover of what plays now, its bytes (the page makes a blob: of them — no new host in its CSP); ?id= the track the
  // page shows, a 404 once another plays
  if (req.method === 'GET' && path === '/api/music/art') {
    return picture(res, await musicArt(url.searchParams.get('id')).catch(() => null));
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

  // the board as the speaker (2026-12-06, the SDK version): the frame's address and the secret it asks its token with
  if (req.method === 'POST' && path === '/api/music/player') {
    const { failed } = await jsonBody(req);

    try {
      return json(res, 200, await musicPlayerUp(/^[a-z_]{1,40}$/.test(failed) ? failed : null));
    } catch (error) {
      return refuse(res, error);
    }
  }

  // a look now, the player in the frame having said its state moved: every page follows
  if (req.method === 'POST' && path === '/api/music/look') {
    await musicLook();
    return json(res, 200, musicSummary());
  }

  if (req.method === 'POST' && path === '/api/music/logout') {
    musicLogout();
    return json(res, 200, musicSummary());
  }

  return NEXT;
}
