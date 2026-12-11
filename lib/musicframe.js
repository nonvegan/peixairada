// The board as the speaker (2026-12-06, the SDK version): the frame the board's page makes, served by the music
// listener (server/music.mjs `/player`), on an origin of its own. Spotify's Web Playback SDK runs here and only here —
// never in the board's page, which holds the board's key. The board hands this frame its own origin and a secret in the
// address's fragment (dropped from the address at once); the frame asks its origin for an access token with that secret
// whenever the SDK wants one (`/token`), and talks to the board's page alone by postMessage: what the SDK says (ready, its
// state, its errors) out, the remote's presses (toggle, play, pause, next, prev, seek, volume, activate) in — from that
// page, at that origin, and no other.
(() => {
  const meta = name =>
    /** @type {HTMLMetaElement | null} */ (document.querySelector(`meta[name="${name}"]`))?.content || '';

  const boards = meta('peix-boards').split(' ').filter(Boolean);
  const given = new URLSearchParams(location.hash.slice(1));
  const secret = given.get('s') || '';
  const board = given.get('board') || '';

  history.replaceState(null, '', location.pathname); // the secret out of the address
  if (!secret || !boards.includes(board) || window.parent === window) return;

  let player = null;

  const tell = (type, data = {}) => window.parent.postMessage({ peixPlayer: 1, type, ...data }, board);

  /** The SDK's getOAuthToken: one from the server, asked with the secret; a refusal said to the board. */
  async function token(give) {
    try {
      const response = await fetch('/token', {
        method: 'POST',
        headers: { 'x-peix-player': secret },
        cache: 'no-store',
        credentials: 'omit',
      });

      const answer = await response.json().catch(() => ({}));

      if (!response.ok || !answer.token) {
        return tell('error', {
          why: answer.why || 'token',
          words: answer.error || `the board answered ${response.status}`,
        });
      }

      give(answer.token);
    } catch (error) {
      tell('error', { why: 'token', words: error.message });
    }
  }

  /** The SDK's state as the board draws it: words, numbers and Spotify's own names for things (`spotify:…`), no web
   *  address. Null: playing elsewhere now. */
  function stateOf(sdk) {
    if (!sdk) return null;
    const track = sdk.track_window?.current_track;

    return {
      paused: !!sdk.paused,
      position: Number(sdk.position) || 0,
      track: track
        ? {
            id: String(track.id || track.uri || ''),
            uri: String(track.uri || '') || null,
            title: String(track.name || ''),
            artist: (track.artists || []).map(artist => String(artist.name || '')).join(', '),
            artists: (track.artists || []).map(artist => ({
              name: String(artist.name || ''),
              uri: String(artist.uri || '') || null,
            })),
            album: String(track.album?.name || ''),
            albumUri: String(track.album?.uri || '') || null,
            durationMs: Number(track.duration_ms || sdk.duration) || 0,
          }
        : null,
    };
  }

  const DOES = {
    toggle: () => player.togglePlay(),
    play: () => player.resume(),
    pause: () => player.pause(),
    next: () => player.nextTrack(),
    prev: () => player.previousTrack(),
    seek: ({ ms }) => player.seek(Math.max(0, Math.round(Number(ms) || 0))),
    volume: ({ pct }) => player.setVolume(Math.max(0, Math.min(100, Number(pct) || 0)) / 100),
    activate: () => player.activateElement(),
  };

  addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== board || !event.data?.peixPlayer) return;
    const what = DOES[event.data.do];

    if (!what || !player) return;

    Promise.resolve(what(event.data)).catch(error =>
      tell('error', { why: 'playback', words: error?.message || 'Spotify’s player refused' }),
    );
  });

  // the SDK's script calls this once it has loaded, and defines `Spotify` on this frame alone
  Object.assign(window, {
    onSpotifyWebPlaybackSDKReady: () => {
      // @ts-expect-error Spotify's SDK script defines the global, in this frame alone
      player = new Spotify.Player({ name: 'peixAIrada', getOAuthToken: token, volume: 0.8 });
      player.addListener('ready', ({ device_id: device }) => tell('ready', { device: String(device) }));
      player.addListener('not_ready', () => tell('gone'));
      player.addListener('player_state_changed', sdk => tell('state', { now: stateOf(sdk) }));

      for (const name of [
        'initialization_error',
        'authentication_error',
        'account_error',
        'playback_error',
        'autoplay_failed',
      ]) {
        player.addListener(name, said => tell('error', { why: name, words: String(said?.message || name) }));
      }

      player
        .connect()
        .then(done => done || tell('error', { why: 'connect', words: 'Spotify’s player did not connect' }));
    },
  });

  const sdk = document.createElement('script');

  sdk.src = meta('peix-sdk');
  sdk.onerror = () => tell('error', { why: 'sdk', words: 'Spotify’s player could not be loaded' });
  document.body.append(sdk);
  tell('hello');
})();
