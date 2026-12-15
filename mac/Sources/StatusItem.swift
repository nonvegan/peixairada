// The fish in the menu bar and its menu; the Dock's badge.
import Cocoa

extension AppDelegate {
  func buildStatusItem() {
    statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    statusItem.button?.imagePosition = .imageLeading
    statusMenu.delegate = self; statusMenu.autoenablesItems = false
    statusItem.menu = statusMenu
    drawFish()
    rebuildStatusMenu()
  }

  private static func drawMark(_ g: CGContext, width: CGFloat) {
    let p = { (x: CGFloat, y: CGFloat) in CGPoint(x: x, y: y) }
    g.beginTransparencyLayer(auxiliaryInfo: nil)
    for facet in [
      [p(12, 54), p(35, 31), p(46, 53), p(41, 76)],
      [p(42, 29), p(64, 15), p(57, 36), p(66, 44), p(52, 50)],
      [p(53, 57), p(67, 51), p(67, 61), p(48, 77)],
      [p(74, 46), p(87, 32), p(84, 54), p(87, 73), p(74, 61)]
    ] {
      g.addLines(between: facet)
      g.closePath()
    }
    g.setLineWidth(width)
    g.setLineJoin(.round)
    g.drawPath(using: .fillStroke)
    g.setBlendMode(.clear)
    g.fillEllipse(in: CGRect(x: 25.3, y: 47.3, width: 9.4, height: 9.4))
    g.endTransparencyLayer()
  }

  /// A custom accent belongs to the running app. Returning nil restores the bundled macOS variants.
  func dockFish(accent: String, dark: Bool) -> NSImage? {
    guard accent.count == 7, accent.first == "#", let rgb = UInt32(accent.dropFirst(), radix: 16) else { return nil }
    let color = NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                        blue: CGFloat(rgb & 255) / 255, alpha: 1)
    let top = dark ? NSColor(white: 0.145, alpha: 1) : (color.blended(withFraction: 0.12, of: .white) ?? color)
    let bottom = dark ? NSColor(white: 0.063, alpha: 1) : (color.blended(withFraction: 0.08, of: .black) ?? color)
    let ink = dark ? color : NSColor.white
    return NSImage(size: NSSize(width: 512, height: 512), flipped: true) { _ in
      guard let g = NSGraphicsContext.current?.cgContext else { return false }
      g.scaleBy(x: 5.12, y: 5.12)
      let tile = NSBezierPath(roundedRect: NSRect(x: 10, y: 10, width: 80, height: 80), xRadius: 18, yRadius: 18)
      NSGradient(starting: top, ending: bottom)?.draw(in: tile, angle: 90)
      NSColor.white.withAlphaComponent(0.24).setStroke()
      tile.lineWidth = 0.8
      tile.stroke()
      g.translateBy(x: 50, y: 50)
      g.scaleBy(x: 0.813, y: 0.813)
      g.translateBy(x: -50, y: -50)
      g.setShadow(offset: CGSize(width: 0, height: -1), blur: 4, color: NSColor.black.withAlphaComponent(0.25).cgColor)
      ink.set()
      (ink.blended(withFraction: 0.32, of: .white) ?? ink).setStroke()
      Self.drawMark(g, width: 2.6)
      return true
    }
  }

  /// The app icon's fish, by the numbers of icon/AppIcon.icon's fish.svg, as a template: its eye and its gill are holes.
  /// Belly-up it hangs under a line, the water's surface, which says more than the turn: over, it is nearly the same fish.
  private func fishFace(bellyUp: Bool) -> NSImage {
    let img = NSImage(size: NSSize(width: bellyUp ? 22 : 20, height: bellyUp ? 17 : 14), flipped: !bellyUp) { r in
      guard let g = NSGraphicsContext.current?.cgContext else { return false }
      let p = { (x: CGFloat, y: CGFloat) in CGPoint(x: x, y: y) }
      if bellyUp {
        g.setLineWidth(1.2); g.move(to: p(0.5, r.maxY - 1)); g.addLine(to: p(r.maxX - 0.5, r.maxY - 1)); g.strokePath()
      }
      // Fit the icon's 100-unit drawing into the menu bar, leaving room for the waterline.
      let k = CGFloat(0.20)
      g.translateBy(x: r.midX, y: bellyUp ? 7.3 : r.midY)
      g.scaleBy(x: k, y: k)
      g.translateBy(x: -50, y: -46)
      Self.drawMark(g, width: 1)
      return true
    }
    img.isTemplate = true
    img.accessibilityDescription = bellyUp ? "peixAIrada, its server gone" : "peixAIrada"
    return img
  }

  // The bare minimum (2026-11-25): the chats asking you, longest wait first as the page sorts them, then the board and
  // Quit. The server gone, what can bring it back instead: what the page last said would be stale (2026-11-01, S2).
  func rebuildStatusMenu() {
    let menu = statusMenu
    menu.removeAllItems()
    if serverDown {
      menu.addItem(withTitle: "The server isn't answering", action: nil, keyEquivalent: "").isEnabled = false
      menu.addItem(withTitle: "Restart Server", action: #selector(restartServer(_:)), keyEquivalent: "").target = self
      menu.addItem(withTitle: "Open Server Log", action: #selector(openLog(_:)), keyEquivalent: "").target = self
      menu.addItem(.separator())
    } else if !needsInput.isEmpty {
      menu.addItem(sectionHeading("Asking you", needsInput.count))
      for s in needsInput { menu.addItem(chatRow(s)) }
      menu.addItem(.separator())
    }
    menu.addItem(withTitle: "Show Board", action: #selector(showWindow(_:)), keyEquivalent: "").target = self
    menu.addItem(withTitle: "Quit peixAIrada", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
  }
  // Drawn as it opens too (menuNeedsUpdate), so "waited 12 min" is right whenever you look, and not while it is open: a
  // menu emptied under the pointer loses its highlight.
  func menuNeedsUpdate(_ m: NSMenu) { if m === statusMenu { rebuildStatusMenu() } }
  func menuWillOpen(_ m: NSMenu) { if m === statusMenu { statusMenuOpen = true } }
  func menuDidClose(_ m: NSMenu) { if m === statusMenu { statusMenuOpen = false } }
  private func sectionHeading(_ title: String, _ count: Int) -> NSMenuItem {
    if #available(macOS 14, *) { return NSMenuItem.sectionHeader(title: "\(title) · \(count)") }
    let item = NSMenuItem(title: "\(title) · \(count)", action: nil, keyEquivalent: ""); item.isEnabled = false
    return item
  }
  /// A question's row: the chat's title, and under it its project and how long it has waited. Before 14.4, one line. Long
  /// titles are clipped: a menu is as wide as its widest row.
  private func chatRow(_ s: [String: String]) -> NSMenuItem {
    let title = s["title"] ?? "", project = s["project"] ?? ""
    var waited = ""
    if let since = Double(s["since"] ?? ""), since > 0 {
      let m = Int((Date().timeIntervalSince1970 * 1000 - since) / 60_000)
      waited = m < 1 ? "just now" : m < 60 ? "waited \(m) min" : "waited \(m / 60) h"
    }
    let below = [project, waited].filter { !$0.isEmpty }.joined(separator: " · ")
    let item = NSMenuItem(title: title.count > 58 ? String(title.prefix(57)) + "…" : title, action: #selector(openFromMenu(_:)), keyEquivalent: "")
    if #available(macOS 14.4, *) { item.subtitle = below } else { item.title = "\(below)  ·  \(item.title)" }
    item.target = self; item.representedObject = s["id"]
    return item
  }

  @objc func openFromMenu(_ sender: NSMenuItem) {
    guard let id = sender.representedObject as? String else { return }
    open(sessionId: id)
  }

  func open(sessionId: String, hash: String = "") {
    showWindow(nil)
    toBoard("location.hash = \(jsLit(hash.isEmpty ? sessionId : hash))", completionHandler: nil)
  }

  func refreshBadges() {
    guard badged.waiting != needsInput || badged.replies != newReplies else { return }   // the status menu was rebuilt per message before (2026-09-27)
    badged = (needsInput, newReplies)
    let wanting = needsInput.count + newReplies.count
    NSApp.dockTile.badgeLabel = wanting > 0 ? String(wanting) : nil
    drawFish()
    if !statusMenuOpen { rebuildStatusMenu() }
  }

  // The fish in the menu bar says one thing at a glance (2026-11-01, round XIX's S1, its face V1): dim, nothing wants you;
  // full, something does; a number, that many chats are asking. A reply lights it and adds no number, so a question never
  // drowns in them (replies are three alerts in four, questions under one in a hundred). The Dock keeps the count of what
  // wants you.
  // The server gone, it floats belly-up with no number (S2): those counts are the page's, and a dead board must not look
  // like a quiet one. The watchdog says so, not the page, whose view hides whenever the screen locks.
  func drawFish() {
    guard let b = statusItem.button else { return }
    b.image = fishFace(bellyUp: serverDown)
    if serverDown {
      b.title = ""; b.appearsDisabled = true
      b.toolTip = "peixAIrada: the server isn't answering"; b.setAccessibilityLabel(b.toolTip)
      return
    }
    let asks = needsInput.count, replies = newReplies.count
    b.title = asks > 0 ? " \(asks)" : ""
    b.appearsDisabled = asks + replies == 0
    var said = [String]()
    if asks > 0 { said.append("\(asks) asking you") }
    if replies > 0 { said.append("\(replies) new \(replies == 1 ? "reply" : "replies")") }
    b.toolTip = said.isEmpty ? "peixAIrada: nothing wants you" : "peixAIrada: " + said.joined(separator: ", ")
    b.setAccessibilityLabel(b.toolTip)
  }
}
