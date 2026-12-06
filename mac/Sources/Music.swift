// YouTube Music's tab (2026-12-06): what it plays, told to the board's page, and the board's remote pressed in it.
import Cocoa
import WebKit

extension AppDelegate {
  // YouTube Music has no API to be a remote for, so in the app it plays in a tab of the pane (`music:`, one for the whole
  // board) and a script in that page is the remote's hand: it says what plays — the page's own media session, its video —
  // and does what it is told. The way round: the script → `peixMusic` here → window.peixMusic on the board → the server;
  // a command → the server → the board's page → {type: "music", do, value} → musicDo → the script. The script is in a
  // world of its own, so the page can neither post as it nor call it; what it does is what a click there does.
  // No backslash in it: a scenario runs this very text (scripts/scenarios/music-tab.mjs).
  static let musicWorld = WKContentWorld.world(name: "peixMusic")
  static let musicScript = """
    (() => {
      if (location.host !== 'music.youtube.com') return;   // its sign-in pages are another host's, in the same view
      const player = () => document.querySelector('video');
      const press = name => document.querySelector('.' + name + '.ytmusic-player-bar')?.click();
      let last = '', at = 0;
      const say = sure => {
        const video = player(), meta = navigator.mediaSession?.metadata, length = video?.duration;
        const playing = !!video && !video.paused && !video.ended;
        const now = {
          title: meta?.title || '', artist: meta?.artist || '', album: meta?.album || '',
          art: [...(meta?.artwork || [])].pop()?.src || '',
          playing, durationMs: Number.isFinite(length) ? Math.round(length * 1000) : 0,
          volume: video ? Math.round((video.muted ? 0 : video.volume) * 100) : 0,
        };
        const said = JSON.stringify(now);
        if (!sure && said === last && (!playing || Date.now() - at < 5000)) return;   // nothing new, its place still counted
        last = said; at = Date.now();
        webkit.messageHandlers.peixMusic.postMessage(JSON.stringify({ ...now, ms: Math.round((video?.currentTime || 0) * 1000) }));
      };
      for (const kind of ['play', 'pause', 'seeked', 'volumechange', 'ended']) document.addEventListener(kind, () => say(true), true);
      setInterval(say, 1000, false);
      window.peixMusicDo = (what, value) => {
        const video = player();
        if (what === 'next') press('next-button');
        else if (what === 'prev') press('previous-button');
        else if (video && what === 'play') video.play().catch(() => {});
        else if (video && what === 'pause') video.pause();
        else if (video && what === 'seek') video.currentTime = value / 1000;
        else if (video && what === 'volume') { video.muted = false; video.volume = value / 100; }
        setTimeout(say, 300, true);
      };
      say(true);
    })();
    """
  /// The music tab's view gets the script and its handler, before its first load.
  func hearMusic(_ w: WKWebView, _ key: String) {
    guard key.hasPrefix("music:") else { return }
    let ucc = w.configuration.userContentController
    ucc.addUserScript(WKUserScript(source: AppDelegate.musicScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: AppDelegate.musicWorld))
    ucc.add(PaneWord { [weak self] in self?.musicSaid($0) }, contentWorld: AppDelegate.musicWorld, name: "peixMusic")
  }
  /// Heard from that view: its main frame, at YouTube Music's own origin, and nothing else — on to the board as it came.
  private func musicSaid(_ m: WKScriptMessage) {
    let o = m.frameInfo.securityOrigin
    guard m.frameInfo.isMainFrame, o.protocol == "https", o.host == "music.youtube.com",
          let said = m.body as? String, said.utf8.count < 16_384 else { return }
    toBoard("window.peixMusic && window.peixMusic(\(jsLit(said)))", completionHandler: nil)
  }
  /// The board's word for that tab: a command for its script, or `close` — the view let go, since one only hidden plays on.
  func musicDo(_ what: String, value: Double) {
    guard let key = paneViews.keys.first(where: { $0.hasPrefix("music:") }), let w = paneViews[key] else { return }
    if what == "close" { letGoPane(key); return }
    w.evaluateJavaScript("window.peixMusicDo && window.peixMusicDo(\(jsLit(what)), \(value))", in: nil, in: AppDelegate.musicWorld, completionHandler: nil)
  }
}
