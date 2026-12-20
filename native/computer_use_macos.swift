// BFace's own macOS computer-use helper: one small JSON-lines process.
//
// Not an MCP server. The main process owns the session; this helper only turns
// AXUIElement / Quartz primitives into a tiny observe-act protocol:
//   list -> tree -> activate/click/set_value/type/key/scroll/screenshot.
// Tree refs are real AXUIElement handles kept here, so an action cannot guess
// its way to a different element after the page of accessibility nodes changes.
import Foundation
import AppKit
import ApplicationServices
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let stdout = FileHandle.standardOutput

var refs: [String: AXUIElement] = [:]
var nextRef = 0

func send(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: []),
        var text = String(data: data, encoding: .utf8) else { return }
  text += "\n"
  stdout.write(Data(text.utf8))
}

func fail(_ id: Int?, _ error: String, _ message: String? = nil, _ hint: String? = nil) -> [String: Any] {
  var out: [String: Any] = ["id": id ?? 0, "ok": false, "error": error]
  if let message = message { out["message"] = String(message.prefix(500)) }
  if let hint = hint { out["hint"] = hint }
  return out
}

func succeed(_ id: Int?, _ result: [String: Any]) -> [String: Any] {
  ["id": id ?? 0, "ok": true, "result": result]
}

func integer(_ value: Any?) -> Int? {
  if let number = value as? NSNumber { return number.intValue }
  return value as? Int
}

func number(_ value: Any?) -> Double? {
  if let number = value as? NSNumber { return number.doubleValue }
  if let value = value as? Double { return value }
  if let value = value as? CGFloat { return Double(value) }
  return nil
}

func text(_ value: CFTypeRef?) -> String? {
  if let value = value as? String { return value }
  if let value = value as? NSNumber { return value.stringValue }
  return nil
}

func attribute(_ element: AXUIElement, _ name: CFString) -> CFTypeRef? {
  var value: CFTypeRef?
  let result = AXUIElementCopyAttributeValue(element, name, &value)
  return result == .success ? value : nil
}

func axElement(_ value: CFTypeRef?) -> AXUIElement? {
  guard let value = value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
  return unsafeBitCast(value, to: AXUIElement.self)
}

func axValue(_ value: CFTypeRef?) -> AXValue? {
  guard let value = value, CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
  return unsafeBitCast(value, to: AXValue.self)
}

func children(_ element: AXUIElement) -> [AXUIElement] {
  attribute(element, kAXChildrenAttribute as CFString) as? [AXUIElement] ?? []
}

func bounds(_ element: AXUIElement) -> [Double]? {
  guard let position = axValue(attribute(element, kAXPositionAttribute as CFString)),
        let size = axValue(attribute(element, kAXSizeAttribute as CFString)) else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  guard AXValueGetValue(position, .cgPoint, &point),
        AXValueGetValue(size, .cgSize, &extent) else { return nil }
  return [Double(point.x), Double(point.y), Double(extent.width), Double(extent.height)]
}

func cleanRole(_ raw: String) -> String {
  let stripped = raw.hasPrefix("AX") ? String(raw.dropFirst(2)) : raw
  return stripped.lowercased()
}

func actionNames(_ element: AXUIElement) -> [String] {
  var names: CFArray?
  guard AXUIElementCopyActionNames(element, &names) == .success,
        let list = names as? [String] else { return [] }
  return list.map(cleanRole)
}

func firstText(_ element: AXUIElement, _ names: [CFString]) -> String {
  for name in names {
    if let value = text(attribute(element, name))?.trimmingCharacters(in: .whitespacesAndNewlines),
       !value.isEmpty { return value }
  }
  return ""
}

func clip(_ value: String, _ limit: Int) -> String {
  if value.count <= limit { return value }
  return String(value.prefix(limit)) + "…"
}

func permissionFlags() -> [String: Any] {
  [
    "accessibility": AXIsProcessTrusted(),
    "screen_recording": CGPreflightScreenCaptureAccess(),
  ]
}

func appLookup(pid: Int?) -> NSRunningApplication? {
  if let pid = pid {
    if pid <= 0 { return nil }
    return NSRunningApplication(processIdentifier: pid_t(pid))
  }
  return NSWorkspace.shared.frontmostApplication
}

func appInfo(_ app: NSRunningApplication) -> [String: Any] {
  var item: [String: Any] = [
    "pid": Int(app.processIdentifier),
    "name": app.localizedName ?? "",
    "bundle": app.bundleIdentifier ?? "",
  ]
  if app.isActive { item["frontmost"] = true }
  if app.isHidden { item["hidden"] = true }
  return item
}

func listApps() -> [String: Any] {
  let front = NSWorkspace.shared.frontmostApplication
  let running = NSWorkspace.shared.runningApplications.filter { app in
    !app.isTerminated && (app.activationPolicy == .regular || app.processIdentifier == front?.processIdentifier)
  }
  let ordered = running.sorted {
    if $0.processIdentifier == front?.processIdentifier { return true }
    if $1.processIdentifier == front?.processIdentifier { return false }
    return ($0.localizedName ?? "").localizedCaseInsensitiveCompare($1.localizedName ?? "") == .orderedAscending
  }
  return [
    "ok": true,
    "frontmost_pid": Int(front?.processIdentifier ?? 0),
    "apps": ordered.prefix(80).map(appInfo),
    "permissions": permissionFlags(),
  ]
}

func selectedWindow(_ appObject: AXUIElement, requested: Int?) -> (AXUIElement, Int, [AXUIElement])? {
  let windows = attribute(appObject, kAXWindowsAttribute as CFString) as? [AXUIElement] ?? []
  guard !windows.isEmpty else { return nil }
  if let requested = requested {
    guard requested >= 0 && requested < windows.count else { return nil }
    return (windows[requested], requested, windows)
  }
  if let focused = axElement(attribute(appObject, kAXFocusedWindowAttribute as CFString)),
     let index = windows.firstIndex(where: { CFEqual($0, focused) }) {
    return (windows[index], index, windows)
  }
  return (windows[0], 0, windows)
}

struct Candidate {
  let element: AXUIElement
  let data: [String: Any]
}

func collectNodes(_ window: AXUIElement, query: String) -> (nodes: [Candidate], truncated: Bool, seen: Int) {
  var queue: [(AXUIElement, Int)] = [(window, 0)]
  var all: [Candidate] = []
  var visited = 0
  var hitLimit = false
  let needle = query.lowercased()
  let maxNodes = 160
  let maxVisited = 700
  while !queue.isEmpty {
    if visited >= maxVisited { hitLimit = true; break }
    let (element, depth) = queue.removeFirst()
    visited += 1
    let role = cleanRole(text(attribute(element, kAXRoleAttribute as CFString)) ?? "")
    let label = firstText(element, [kAXTitleAttribute as CFString, kAXDescriptionAttribute as CFString,
                                    kAXHelpAttribute as CFString, "AXPlaceholderValue" as CFString])
    let value = text(attribute(element, kAXValueAttribute as CFString))
    let actions = actionNames(element)
    let usable = !label.isEmpty || (value != nil && !(value ?? "").isEmpty) || !actions.isEmpty
    if usable {
      let shownLabel = clip(label, 180)
      let shownValue = clip(value ?? "", 320)
      let haystack = (shownLabel + " " + shownValue + " " + role).lowercased()
      let matched = needle.isEmpty || haystack.contains(needle)
      if matched {
        var item: [String: Any] = ["role": role, "depth": depth]
        if !shownLabel.isEmpty { item["label"] = shownLabel }
        if !shownValue.isEmpty { item["value"] = shownValue }
        if !actions.isEmpty { item["actions"] = actions }
        if let box = bounds(element) { item["bounds"] = box }
        if let enabled = attribute(element, kAXEnabledAttribute as CFString) as? NSNumber, !enabled.boolValue {
          item["disabled"] = true
        }
        if let focused = attribute(element, kAXFocusedAttribute as CFString) as? NSNumber, focused.boolValue {
          item["focused"] = true
        }
        all.append(Candidate(element: element, data: item))
        if all.count >= maxNodes { hitLimit = true; break }
      }
    }
    if depth < 24 {
      for child in children(element) { queue.append((child, depth + 1)) }
    }
  }
  let selected = Array(all.prefix(maxNodes))
  if all.count > selected.count { hitLimit = true }
  return (selected, hitLimit, visited)
}

func treeResult(_ request: [String: Any]) -> [String: Any] {
  guard AXIsProcessTrusted() else {
    return ["ok": false, "error": "accessibility_required",
            "hint": "在系统设置 → 隐私与安全性 → 辅助功能里允许 BFace / Electron 后再试。"]
  }
  let pid = integer(request["pid"])
  guard let app = appLookup(pid: pid) else {
    return ["ok": false, "error": "app_not_found", "hint": "先调用 list 查看正在运行的 pid。"]
  }
  let appObject = AXUIElementCreateApplication(app.processIdentifier)
  guard let (window, index, windows) = selectedWindow(appObject, requested: integer(request["window"])) else {
    return ["ok": false, "error": "window_not_found", "hint": "这个 pid 没有可访问的窗口；先调用 list / activate。"]
  }
  let query = (request["query"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  let result = collectNodes(window, query: query)
  refs.removeAll()
  var nodes: [[String: Any]] = []
  for candidate in result.nodes {
    nextRef += 1
    let id = "e\(nextRef)"
    refs[id] = candidate.element
    var item = candidate.data
    item["id"] = id
    nodes.append(item)
  }
  let windowTitles = windows.prefix(30).enumerated().map { offset, item -> [String: Any] in
    ["index": offset, "title": clip(firstText(item, [kAXTitleAttribute as CFString]), 180)]
  }
  var body: [String: Any] = [
    "ok": true,
    "app": ["pid": Int(app.processIdentifier), "name": app.localizedName ?? ""],
    "window": ["index": index, "title": firstText(window, [kAXTitleAttribute as CFString]),
               "count": windows.count],
    "windows": windowTitles,
    "nodes": nodes,
    "truncated": result.truncated,
    "seen": result.seen,
  ]
  if !query.isEmpty { body["query"] = query }
  return body
}

func activateApp(_ request: [String: Any]) -> [String: Any] {
  guard let pid = integer(request["pid"]) else { return ["ok": false, "error": "missing_pid"] }
  guard let app = NSRunningApplication(processIdentifier: pid_t(pid)) else {
    return ["ok": false, "error": "app_not_found"]
  }
  guard let bundle = app.bundleURL else { return ["ok": false, "error": "app_has_no_bundle"] }
  app.unhide()
  // NSRunningApplication.activate can silently stay in the background on
  // current macOS. Opening the already-running bundle with activates=true is
  // the same route the system uses when a user chooses "Open" again.
  let config = NSWorkspace.OpenConfiguration()
  config.activates = true
  config.createsNewApplicationInstance = false
  config.promptsUserIfNeeded = false
  var finished = false
  var launchError: Error?
  NSWorkspace.shared.openApplication(at: bundle, configuration: config) { _, error in
    launchError = error
    finished = true
  }
  // Pump the main run loop, not a blocking semaphore: AppKit delivers the
  // actual activation after this completion on the main queue.
  let launchDeadline = Date().addingTimeInterval(5)
  while !finished && Date() < launchDeadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05))
  }
  if !finished { return ["ok": false, "error": "activate_timeout"] }
  if let launchError = launchError {
    return ["ok": false, "error": "activate_failed", "message": launchError.localizedDescription]
  }
  // Wait for the frontmost state to actually change before returning; callers
  // may immediately send key/type actions that go to the old app otherwise.
  var waited = 0
  while waited < 2_000_000 {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05))
    usleep(50_000)
    waited += 100_000
    if NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier { break }
  }
  let front = NSWorkspace.shared.frontmostApplication
  return ["ok": true, "pid": pid, "name": app.localizedName ?? "",
          "frontmost_pid": Int(front?.processIdentifier ?? 0)]
}

func mouseClick(x: Double, y: Double, button: String, count: Int) -> [String: Any] {
  let point = CGPoint(x: x, y: y)
  let right = button == "right"
  let source = CGEventSource(stateID: .hidSystemState)
  let move = CGEvent(mouseEventSource: source, mouseType: .mouseMoved,
                     mouseCursorPosition: point, mouseButton: right ? .right : .left)
  move?.post(tap: .cghidEventTap)
  usleep(40_000)
  for index in 1...max(1, count) {
    let downType: CGEventType = right ? .rightMouseDown : .leftMouseDown
    let upType: CGEventType = right ? .rightMouseUp : .leftMouseUp
    let cgButton: CGMouseButton = right ? .right : .left
    let down = CGEvent(mouseEventSource: source, mouseType: downType,
                       mouseCursorPosition: point, mouseButton: cgButton)
    let up = CGEvent(mouseEventSource: source, mouseType: upType,
                     mouseCursorPosition: point, mouseButton: cgButton)
    down?.setIntegerValueField(.mouseEventClickState, value: Int64(index))
    up?.setIntegerValueField(.mouseEventClickState, value: Int64(index))
    down?.post(tap: .cghidEventTap)
    usleep(25_000)
    up?.post(tap: .cghidEventTap)
    usleep(35_000)
  }
  return ["ok": true, "via": "mouse", "x": x, "y": y, "button": button, "count": count]
}

func clickResult(_ request: [String: Any]) -> [String: Any] {
  let button = (request["button"] as? String ?? "left").lowercased()
  let count = integer(request["count"]) ?? 1
  guard button == "left" || button == "right" else { return ["ok": false, "error": "invalid_button"] }
  guard count == 1 || count == 2 else { return ["ok": false, "error": "invalid_count"] }
  if let target = request["target"] as? String, !target.isEmpty {
    guard let element = refs[target] else {
      return ["ok": false, "error": "stale_ref", "hint": "重新调用 tree 获取新 id。"]
    }
    if button == "left" && count == 1 && actionNames(element).contains("press") {
      let error = AXUIElementPerformAction(element, "AXPress" as CFString)
      usleep(80_000)
      if error == .success { return ["ok": true, "via": "press", "target": target] }
      return ["ok": false, "error": "press_failed", "code": Int(error.rawValue)]
    }
    guard let box = bounds(element) else { return ["ok": false, "error": "no_bounds", "target": target] }
    return mouseClick(x: box[0] + box[2] / 2, y: box[1] + box[3] / 2, button: button, count: count)
  }
  guard let x = number(request["x"]), let y = number(request["y"]) else {
    return ["ok": false, "error": "missing_coordinates"]
  }
  return mouseClick(x: x, y: y, button: button, count: count)
}

func setValueResult(_ request: [String: Any]) -> [String: Any] {
  guard let target = request["target"] as? String, let element = refs[target] else {
    return ["ok": false, "error": "stale_ref", "hint": "重新调用 tree 获取新 id。"]
  }
  guard let value = request["text"] as? String else { return ["ok": false, "error": "missing_text"] }
  let error = AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, value as CFString)
  usleep(60_000)
  if error != .success { return ["ok": false, "error": "set_value_failed", "code": Int(error.rawValue)] }
  return ["ok": true, "target": target, "value": clip(text(attribute(element, kAXValueAttribute as CFString)) ?? "", 240)]
}

func typeText(_ value: String) {
  let source = CGEventSource(stateID: .hidSystemState)
  // One composed character per event. Multiple UTF-16 units in one event are
  // treated by some AppKit controls as a single keypress (dropping the rest).
  for character in value {
    let units = Array(String(character).utf16)
    let down = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: true)
    down?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    down?.post(tap: .cghidEventTap)
    usleep(5_000)
    let up = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: false)
    up?.post(tap: .cghidEventTap)
    usleep(5_000)
  }
}

let keyCodes: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
  "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19,
  "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28,
  "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38,
  "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47,
  "`": 50,
]

let keyAliases: [String: CGKeyCode] = [
  "return": 36, "enter": 36, "tab": 48, "space": 49, "backspace": 51, "escape": 53,
  "delete": 117, "up": 126, "down": 125, "left": 123, "right": 124,
  "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
]

func keyResult(_ request: [String: Any]) -> [String: Any] {
  let raw = (request["key"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  guard !raw.isEmpty else { return ["ok": false, "error": "missing_key"] }
  let parts = raw.lowercased().split(separator: "+", omittingEmptySubsequences: false).map(String.init)
  guard let last = parts.last, !last.isEmpty else { return ["ok": false, "error": "invalid_key"] }
  var flags: CGEventFlags = []
  for modifier in parts.dropLast() {
    switch modifier {
      case "cmd", "command", "⌘": flags.insert(.maskCommand)
      case "ctrl", "control", "⌃": flags.insert(.maskControl)
      case "alt", "opt", "option", "⌥": flags.insert(.maskAlternate)
      case "shift", "⇧": flags.insert(.maskShift)
      default: return ["ok": false, "error": "invalid_modifier", "modifier": modifier]
    }
  }
  var key = last
  if key.count == 1 && key != key.lowercased() { flags.insert(.maskShift); key = key.lowercased() }
  guard let code = keyCodes[key] ?? keyAliases[key] else {
    return ["ok": false, "error": "unknown_key", "key": key]
  }
  let source = CGEventSource(stateID: .hidSystemState)
  let down = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: true)
  let up = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false)
  down?.flags = flags
  up?.flags = flags
  down?.post(tap: .cghidEventTap)
  usleep(20_000)
  up?.post(tap: .cghidEventTap)
  usleep(60_000)
  return ["ok": true, "key": raw]
}

func scrollResult(_ request: [String: Any]) -> [String: Any] {
  let dy = Int32(clamping: integer(request["dy"]) ?? 0)
  let dx = Int32(clamping: integer(request["dx"]) ?? 0)
  guard dy != 0 || dx != 0 else { return ["ok": false, "error": "missing_scroll_delta"] }
  if let x = number(request["x"]), let y = number(request["y"]) {
    CGWarpMouseCursorPosition(CGPoint(x: x, y: y))
    usleep(50_000)
  }
  if let event = CGEvent(scrollWheelEvent2Source: CGEventSource(stateID: .hidSystemState),
                         units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0) {
    event.post(tap: .cghidEventTap)
  }
  usleep(80_000)
  return ["ok": true, "dy": Int(dy), "dx": Int(dx)]
}

func imageSize(_ path: String) -> (Int, Int)? {
  let url = URL(fileURLWithPath: path) as CFURL
  guard let source = CGImageSourceCreateWithURL(url, nil),
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any] else { return nil }
  let width = (properties[kCGImagePropertyPixelWidth as String] as? NSNumber)?.intValue ?? 0
  let height = (properties[kCGImagePropertyPixelHeight as String] as? NSNumber)?.intValue ?? 0
  return width > 0 && height > 0 ? (width, height) : nil
}

func runProcess(_ path: String, _ arguments: [String]) -> Bool {
  let process = Process()
  process.executableURL = URL(fileURLWithPath: path)
  process.arguments = arguments
  process.standardOutput = FileHandle.nullDevice
  process.standardError = FileHandle.nullDevice
  do { try process.run() } catch { return false }
  process.waitUntilExit()
  return process.terminationStatus == 0
}

func screenshotResult() -> [String: Any] {
  guard CGPreflightScreenCaptureAccess() else {
    return ["ok": false, "error": "screen_recording_required",
            "hint": "在系统设置 → 隐私与安全性 → 屏幕录制里允许 BFace / Electron 后再试。"]
  }
  let path = NSTemporaryDirectory() + "bface-computer-" + UUID().uuidString + ".png"
  guard runProcess("/usr/sbin/screencapture", ["-x", "-m", "-t", "png", path]),
        let original = imageSize(path) else {
    return ["ok": false, "error": "screenshot_failed"]
  }
  let screen = CGDisplayBounds(CGMainDisplayID())
  let width = Int(screen.width.rounded())
  let height = Int(screen.height.rounded())
  var final = original
  if width > 0 && height > 0 && (original.0 != width || original.1 != height) {
    if runProcess("/usr/bin/sips", ["-z", String(height), String(width), path]),
       let resized = imageSize(path) { final = resized }
  }
  return [
    "ok": true,
    "file": path,
    "width": final.0,
    "height": final.1,
    "scale": Double(original.0) / max(1.0, Double(width)),
  ]
}

func dispatch(_ request: [String: Any]) -> [String: Any] {
  let action = (request["action"] as? String ?? "").lowercased()
  switch action {
    case "list": return listApps()
    case "tree": return treeResult(request)
    case "activate": return activateApp(request)
    case "click": return clickResult(request)
    case "set_value": return setValueResult(request)
    case "type":
      guard let value = request["text"] as? String, !value.isEmpty else { return ["ok": false, "error": "missing_text"] }
      typeText(value)
      usleep(80_000)
      return ["ok": true, "typed": value.count]
    case "key": return keyResult(request)
    case "scroll": return scrollResult(request)
    case "screenshot": return screenshotResult()
    default: return ["ok": false, "error": "unknown_action"]
  }
}

while let line = readLine() {
  if line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { continue }
  guard let data = line.data(using: .utf8),
        let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
    send(fail(nil, "invalid_request"))
    continue
  }
  let id = integer(object["id"])
  let result = dispatch(object)
  if result["ok"] as? Bool == true {
    var body = result
    body.removeValue(forKey: "ok")
    send(succeed(id, body))
  } else {
    send(fail(id, result["error"] as? String ?? "error",
              result["message"] as? String, result["hint"] as? String))
  }
}
