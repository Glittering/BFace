<h1 align="center">BFace <span style="font-weight:400">· 双面</span></h1>

<p align="center">
  <b>Human and AI, side by side.</b><br>
  You log in. It works.<br>
  <b>Authorized and visible. Any dashboard.</b><br>
  <sub>人和 AI，双面共生。 · 你登录，它干活。 · 授权可见，操作任何后台。</sub>
</p>

<p align="center">
  <em>Taobao, Synology and npm are just three examples — whatever you log into every day can be next.</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Glittering/BFace/main/docs/marketing/hero-loop.gif" alt="BFace: Human and AI, side by side. You log in. It works. Authorized and visible, any dashboard. Taobao, Synology and npm are just examples — whatever you log into every day can be next." width="820">
</p>

**Your AI can drive a browser now. It still can't get into your dashboard.**

QR codes, 2FA, sliders and payment confirmations stop it; guessing pages from screenshots is expensive and mis-clicks. BFace is a persistent, visible desktop browser driven by local AI agents: the human steps happen once — by you, in the same real window — the login stays on your machine, and the agent keeps working inside that logged-in session. Pages are read as a semantic tree (not screenshots), canvas whiteboards are read at the draw-call layer (not OCR), and one browser serves several agents and several accounts at once.

**Authorized and visible — any dashboard.** Taobao, Synology and npm are just three examples: your CRM, ad manager, social accounts, finance system, internal OA, school or company portal — anywhere you log in, human and agent share one visible window. You see exactly what it clicks and fills; when a human step is needed, you simply take over for a second.

**Who it is for:** multi-platform operators, e-commerce and ad teams, media accounts and anyone who wants an agent to run their logged-in dashboards — plus developers who want a browser inside their own agent.

**One sentence to start:** send [this install prompt](#one-line) to the agent you already use — or run `npx -y @glittering0717/bface start` in a terminal.

<p align="center">
  <em>57 seconds, three prompts, three real dashboards: open a Taobao shop, run a Docker container on a Synology NAS to serve a test site, and create-then-delete an npm token.</em><br>
  <em>No sandbox, no agent window — just BFace and the sentence you sent.</em>
</p>

https://github.com/user-attachments/assets/a36155f2-0889-4ed5-9bf1-534125da3660

<p align="center">
  <sub>Raw file: <a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo_agent_backends.mp4">demo_agent_backends.mp4</a> · Storyboard: <a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/DEMO_VIDEO_STORYBOARD.md">DEMO_VIDEO_STORYBOARD.md</a> · Original human-takeover demo: <a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo2.gif">demo2.gif</a></sub>
</p>

| Today's options | Where they get stuck |
|---|---|
| Doing it by hand | slow, repetitive, a human tied to the screen |
| Screenshot + vision models | cannot see page structure, mis-clicks, expensive |
| Headless AI browsers | cannot take your login session — QR / 2FA kills them |
| **BFace** | **human and agent share one window: the person does the human steps, the agent does the agent steps; semantics first, no guessing** |

<p align="center"><b>Whatever humans can do, it can do.</b></p>

<p align="center">
  <a href="https://github.com/Glittering/BFace/blob/main/README-CN.md">中文 README</a> ·
  <a href="https://github.com/Glittering/BFace/releases">Download</a> ·
  <a href="https://www.npmjs.com/package/@glittering0717/bface">npm package</a>
</p>

<p align="center">
  <img alt="CI" src="https://github.com/Glittering/BFace/actions/workflows/ci.yml/badge.svg">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue.svg">
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-9cf">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-blueviolet">
  <img alt="Interface" src="https://img.shields.io/badge/interface-MCP%20%2B%20WebSocket-f5b23b">
</p>

> Legacy name: the project was called `ai-browser` and was renamed **BFace（双面）** at v3.5.0. The old npm package `@glittering0717/ai-browser`, the `ai-browser` CLI command and existing MCP config names keep working.

---

<a id="one-line"></a>
## One sentence to start

**Send this exact sentence to the agent you already use:**

> Read <https://github.com/Glittering/BFace/blob/main/llms-install.md> and follow it to install BFace on my machine, then register BFace's MCP server in your own client. Tell me when I should start a NEW session.

The agent installs the browser and registers the MCP server itself. In a fresh session ask it to list browser tools — when `browse_navigate` / `browse_get_tree` / `browse_act` show up, you are connected. **Prefer doing it yourself?** One terminal line:

```bash
npx -y @glittering0717/bface start
```

On mainland-China networks prefix `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`; then paste the 5-line JSON from [Connect your agent](#connect-your-agent) into your client config (desktop installers and other options: [Install](#install)).

---

<a id="tests"></a>
## Three small tests (5 minutes to learn it)

Each test is "send one sentence to your agent → look at the result". After these three you have used the everyday BFace loop: reading a page, human take-over, and what it can do where screenshot agents are blind.

### Test 1 · 30 seconds: make it read a page

> **Send to your agent**: Use BFace to open news.ycombinator.com and list the first 10 titles and links in order. Pass `ax: true` when reading the tree so links carry URLs.

**What you should see** the agent calls `browse_navigate` → `browse_get_tree` and hands you a clean list of titles + links — no screenshots anywhere.

**What it teaches** reading a page means reading a semantic tree: every interactive element has a stable ID, and later clicks and typing target IDs rather than guessed coordinates. One tree read is a few hundred tokens of text; screenshots cost tens of times more.

### Test 2 · 1 minute: you log in, it carries on

> **Send to your agent**: Use BFace to open github.com. If I'm not logged in, stop and ask me to log in in the browser window; wait for me to reply "done", then tell me the username in the top-right corner.

**What you should see** the agent stops and waits. You log in directly in the real window it opened (password, QR, 2FA, captcha — all yours), say "done", and it re-reads the page and continues.

**What it teaches** human and agent share one window: when it hits a login or verification wall it does not fail out — you reach in, it resumes. The session lives in `~/.ai-browser`, so tomorrow it is still logged in.

### Test 3 · 2 minutes: write on a pure-canvas whiteboard, then read it back

> **Send to your agent**: Use BFace to open excalidraw.com, enable canvas capture for this page and reload (`browse_canvas` `configure` with `reload: true`), then pick the text tool, write "Hello, BFace" on the canvas, and finally read the canvas text back with its font and position — no screenshot, no OCR.

**What you should see** a JSON line — the raw string passed to `fillText`, not an OCR guess:

```json
{
  "text": "Hello, BFace",
  "font": "20px Excalifont, Xiaolai, sans-serif",
  "at": { "x": 10, "y": 13.2, "width": 937.4, "height": 42.2 }
}
```

**What it teaches** a pure canvas app has no DOM nodes: accessibility-tree / Playwright tooling reads nothing, screenshots need OCR and burn vision tokens. BFace takes the string at the 2D draw-call layer. Canvas capture is off by default (wrapping `getContext` is one `toString` away from being visible to a site), so it is enabled only for the page you name.

---

**Contents**

- [One sentence to start](#one-line)
- [Three small tests (5 minutes to learn it)](#tests)
- [What it is](#what-is)
- [Install](#install)
- [Connect your agent](#connect-your-agent)
- [The MCP tools (18 tools in total)](#mcp-tools)
- [Everyday use](#everyday-use)
- [Deploy & operate](#deploy--operate)
- [Security & permission boundaries](#security)
- [Troubleshooting](#troubleshooting)
- [Compatibility & known limits](#limits)
- [Docs & support](#docs)

---

<a id="what-is"></a>
## What it is

**In one line:** browser automation that needs your login, meets captchas — and refuses to make the model guess from screenshots.

**Why BFace exists**

- **Persistent sessions:** browser profiles and site sessions survive between tasks and restarts — no logging in from scratch every time.
- **Human and agent share one window:** you handle login, QR codes, sliders and confirmation in the same visible browser; the agent continues in that session.
- **Semantic-first, not screenshot-first:** routine reading uses a semantic tree of roles, labels, values, states and actions. Screenshots are a diagnostic fallback.
- **Local interfaces:** an MCP server for Claude Code, Cursor, Codex, Trae and other clients — or the local WebSocket JSON-RPC API (`ws://127.0.0.1:9223`) and CLI.

BFace exposes the same browser through an MCP server (18 `browse_*` tools) and a raw WebSocket JSON-RPC API.

| | Screenshot + vision model | BFace |
|---|---|---|
| Context cost | one image per step; vision tokens cost tens of times more than text | plain-text semantic tree |
| Page changes | coordinates go stale | semantic nodes keep stable IDs |
| Rich-text editors | cursor cannot get in | Draft.js / ProseMirror / Quill / CKEditor through one input path |
| Canvas content | OCR guesses | strings read at the drawing-call layer (opt-in, off by default) |
| Login state | a fresh throwaway instance | persistent session; scan a QR code once |

**Good fit:** users whose agents work with authenticated dashboards, admin panels, office portals and other real websites — and operators who need one long-running shared browser.

**Not a replacement for:** headless CI automation, large-scale scraping, CAPTCHA bypass, or deterministic Playwright tests. BFace is a local agent browser runtime, not a general test framework.

**Glossary**

| Term | Meaning |
|---|---|
| **BFace browser** | The long-lived Electron desktop app. It really opens a window and renders pages; agents work through it and a human can take over at any time. |
| **Agent client** | Claude Code, Cursor, Codex, Trae, Claude Desktop, etc. They drive the browser over MCP or the local WebSocket. |
| **MCP registration** | Registering `npx -y @glittering0717/bface mcp` in the client config. It is the bridge that puts the tools in the agent's hands, not a browser extension. |
| **Tab group** | The browser gives each agent session its own group of tabs; your own tabs stay where they are. |
| **profile** | A named login pool: tabs with the same name share one cookie jar, different names cannot see each other. Omitting it uses the `public` pool. |
| **Data directory** | `~/.ai-browser` by default: browser profiles, cookies, logs, download history (`/data` inside Docker). |

<p align="center">
  <em>A real page with 300+ accessibility nodes becomes a typed structure; the agent reads it and acts on an element ID.</em><br>
  <a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo.gif"><img src="https://raw.githubusercontent.com/Glittering/BFace/main/docs/marketing/demo.gif" alt="BFace semantic tree demo" width="860"></a><br>
  Reproduce: <code>npm start</code> then <code>node examples/feed-tree.mjs</code>
</p>

---

<a id="install"></a>
## Install

> **Installing the app (or the skill) is NOT enough — every agent that should drive this browser must have the MCP server registered in its own config, then be started in a NEW session.** Without that registration the agent never sees any `browse_*` tool. It will fall back to generic computer-use / screenshot-and-click tooling that drives the same window through OS accessibility calls instead of the page's event path — the classic symptom is a field that appears to change, but saving posts the OLD value. See [Connect your agent](#connect-your-agent).
>
> Requires **Node.js ≥ 22.12.0** and a desktop session (this is a GUI app). Current engine: **Electron 45 (Chromium 156)**.

Pick one of the three options. Installing the app or the skills still does not connect any agent — the next section is mandatory.

### Option A — Prebuilt desktop installer

Download the asset matching your OS and CPU architecture from [GitHub Releases](https://github.com/Glittering/BFace/releases). **Release assets vary by platform and release — always check the actual assets**; typical names:

- macOS: `BFace-<version>-arm64.dmg` or `BFace-<version>-x64.dmg`
- Windows x64: `BFace-<version>-win32-x64-Setup.exe` (installer) or `BFace-<version>-win32-x64-portable.zip` (portable)
- Linux x64: `BFace-<version>-linux-x64.tar.gz`

macOS builds are fully ad-hoc signed but not notarized. On first launch after a browser download, Gatekeeper may say Apple cannot verify the app is free of malware: open **System Settings → Privacy & Security** and choose **Open Anyway** (recent macOS no longer offers Right-click → Open). Steps: [macOS first-launch guide](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md).

On first launch, packaged builds register BFace as a *candidate* default browser (a macOS URL declaration, a per-user Windows browser capability entry, a Linux XDG `.desktop` file at `~/.local/share/applications/bface.desktop`). It never overwrites your current default.

### Option B — npx (the agent channel)

Requires **Node.js ≥ 22.12.0** and a desktop session. The package is published as [`@glittering0717/bface`](https://www.npmjs.com/package/@glittering0717/bface). The first launch prepares the Electron engine once (~110 MB; npm ≥ 11 skips dependency install scripts, so the launcher runs Electron's downloader itself).

```bash
npx -y @glittering0717/bface start           # open the visible BFace window
npx -y @glittering0717/bface mcp             # the MCP stdio server used in client configs
npx -y @glittering0717/bface skill install   # optional: install the bundled agent skills
```

On mainland-China networks, point the engine download at a mirror:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx -y @glittering0717/bface start
```

`skill install` updates the skill directories of installed clients — WorkBuddy, Claude Code, Codex, Trae CN and `~/.agents/skills` — and removes superseded managed copies such as the old `ai-browser` skill.

### Option C — from source (fallback)

Use this when no package fits your platform, the package gives you trouble, or you need to change the code. `npm install` pulls the full dependency tree (~276 MB) plus the Electron engine (~100 MB).

```bash
git clone https://github.com/Glittering/BFace.git
cd BFace
npm install
npm start
```

Set `ELECTRON_MIRROR` for a slow download (or add `electron_mirror=` to `.npmrc`). Confirm the binary landed before blaming anything else: `ls node_modules/electron/dist`. A 1280×800 window opens and the terminal prints `BFace WS server listening on ws://localhost:9223`.

---

<a id="connect-your-agent"></a>
## Connect your agent

**This step is mandatory for every agent, not optional setup.** The browser app and the skill documents explain *how* to use the tools; the MCP registration is what puts the tools in the agent's hands. Without `browse_*` in its tool list, an agent will say the tools don't exist or quietly fall back to generic desktop automation — which changes values through the OS accessibility layer, so no input/change event reaches the page framework and a save posts the OLD value.

Add this to your MCP client's config (ready-made copy: [examples/mcp-config.json](https://github.com/Glittering/BFace/blob/main/examples/mcp-config.json)):

```json
{
  "mcpServers": {
    "bface": {
      "command": "npx",
      "args": ["-y", "@glittering0717/bface", "mcp"]
    }
  }
}
```

From-source users can instead point `command: "node"` at `/absolute/path/to/BFace/src/main/mcp_server.js`.

Where the config lives (same JSON in every case). **Every MCP-capable agent needs this** — this is not a Trae-specific step, and installing the app or the skill does not do it for you:

| Client | Config location |
|---|---|
| Claude Desktop | Settings → Developer → Edit Config (`claude_desktop_config.json`) |
| Claude Code | `claude mcp add bface -- npx -y @glittering0717/bface mcp` |
| Cursor | `~/.cursor/mcp.json` (or project `.cursor/mcp.json`) |
| Codex | `~/.codex/config.toml` `[mcp_servers]` table |
| Cline / Roo | Extension settings → MCP Servers → Add (paste the JSON above) |
| Trae CN | Settings → MCP → + Add MCP Server → Manual config |
| DeepSeek Harness | Its MCP settings / profile patch, using the same stdio server |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` `mcpServers` |
| Roo Code / Kilo Code | Extension settings → MCP Servers → Add |
| OpenCode | `opencode.json` `mcp` section |
| Zed | `.zed/settings.json` `context_servers` |
| Any other MCP client | Its config file's `mcpServers` section; the JSON above is portable |

Two gotchas that account for most "I configured it but the agent ignores it" reports:

- **Restart / start a NEW session.** Tool lists are fixed when a conversation starts; an existing chat will not discover a server you just added, even if the MCP panel shows it connected.
- **Use an absolute `command` path when the client does not inherit your shell's PATH.** GUI apps often launch with a minimal PATH and cannot find bare `npx` (on macOS with Homebrew, `"/opt/homebrew/bin/npx"` is the reliable form; find yours with `which npx`).

**30-second check:** in a fresh session, ask the agent to list its browser tools. You should see `browse_navigate`, `browse_get_tree`, `browse_act`, and `browse_fill` (18 tools in total). If you only see a generic computer-use / screenshot tool, the MCP server is not connected to *this* agent — re-check the config and open a new session. If your client has a per-agent tool toggle, make sure `bface` is enabled for that agent too.

**You do not need to start the browser yourself.** On the first `browse_*` call, the MCP server probes port 9223; if nothing is listening it spawns Electron detached and waits up to 30 seconds (the very first call may also spend time preparing the engine). If you installed the desktop app or keep a window open, every client shares it — a second launch just focuses the existing window.

> **One shared browser per data directory / port.** Every agent gets its own tab group (and optional named profile), but they share the same logins and download folder. Agents close only their own tabs, never the browser; stopping the whole browser is the operator's explicit `bface stop`.

For a copy-paste system prompt (the tool loop, token-saving params, human hand-off), use [examples/AGENT_INSTRUCTIONS.md](https://github.com/Glittering/BFace/blob/main/examples/AGENT_INSTRUCTIONS.md). Agents installing this themselves can read the shorter [llms-install.md](https://github.com/Glittering/BFace/blob/main/llms-install.md).

---

<a id="mcp-tools"></a>
## The MCP tools (18 tools in total)

There are 18 — a deliberately small surface, since every tool schema is injected into your agent's context on every turn. Source of truth: [src/main/mcp_tools.js](https://github.com/Glittering/BFace/blob/main/src/main/mcp_tools.js).

| Tool | One line |
|---|---|
| `browse_navigate` | Load a URL in your own tab or the given `tab`. |
| `browse_get_tree` | Read the page as a semantic tree + page context (modals, required hints, messages, stats). |
| `browse_act` | `click` / `type` (append at caret) / `setContent` (replace all) / `clear` / `focus` / `hover` / `scroll_to` / `upload` / `get_value` / `drag` / `press` / `wheel` and more. |
| `browse_fill` | **Preferred for changing a field.** `{field, value}` — locate by visible label, type with real key events, blur to commit, read back; the receipt reports `matched`. Never clicks Save. |
| `browse_diff` | `snapshot` a baseline then `diff` it: explicit `changed` / `unchanged` — **how you prove an action did anything**. |
| `browse_capabilities` | Probe what a page affords and which route to take (structured data / semantic tree / pointer gestures). |
| `browse_repaint` | Force the compositor to redraw a tab when the window shows a stale page; returns `repaint_count`. |
| `browse_downloads` | List a tab's downloads with on-disk paths. Downloads are asynchronous — poll after clicking Export. |
| `browse_canvas` | Read `<canvas>` through captured draw calls: `list` / `read` / `configure` / `capture`. |
| `browse_evaluate` | Run a JS expression in page context (5000-char cap, Node identifiers rejected). |
| `browse_scroll` | Scroll the page or scroll an element into view (document scrolling only; use `browse_act` `wheel` on canvas apps). |
| `browse_wait` | Poll until `button_enabled` / `modal_appeared` / `text_contains` / `url_contains`. |
| `browse_tabs` | Tabs: `list` / `new` / `close` / `switch` / `window` / `keep_alive`. `switch` targets your own tab; add `show:true` to let the human see it. `new` never steals the view unless `show:true`. `keep_alive` keeps a background tab full-speed until released or closed; `all:true` = whole-browser keep-alive. |
| `browse_network` | Chrome-DevTools-style network inspection: `list` / `get` / `clear` / `configure` (bodies included, sensitive headers redacted by default). |
| `browse_auth_state` | Login-state self-check for a tab: still logged in, or bounced to a login wall. Cheap — no tree is built. |
| `browse_screenshot` | Viewport / element capture (png/jpeg/webp, `clip`, `fullPage`) — a **diagnostic**, not the read path. |
| `browse_errors` | Recent errors the browser recorded (crashes, failed navigations, RPC failures) with hints. |
| `browse_shell` | **Not a tab tool**: run a one-shot shell command in your local account with your OS permissions (cwd defaults to home, timeout 30 s, max 300 s, bounded output, no sandbox). |

### Notes that save round-trips

- `browse_get_tree` accepts `subset: "interactive"` (drop layout-only branches), `mode: "diff"` (only nodes that appeared/disappeared since the last read), and `ax: true` (read through the accessibility layer; links carry `url`).
- **`type` appends; `setContent` replaces.** `type` writes at the caret (`params.at`: `end` default / `start` / `cursor`); to refill a field use `setContent` or `clear` first.
- The tree truncates `value` at 200 characters (the node carries `value_truncated`, `value_full_length` and a `value_fetch` hint); read the full text with the read-only `browse_act {action:"get_value"}`.
- **Pointer gestures are first-class**: `drag` (`dx`/`dy`, `to_x`/`to_y`, `to_target`, anchors `from_anchor`/`to_anchor`, or `from_x`/`from_y` from a bare point), `press` (`key` or a `keys` sequence), `wheel` (`delta_x`/`delta_y`, `hold:["Control"]` to zoom a canvas). `browse_scroll` calls `window.scrollBy` and is a no-op on an infinite canvas.
- **`actions` is inferred from behaviour, not `role`**: elements with a pointer/drag cursor, `draggable="true"` or `onclick` advertise `click` / `drag` even when their role is `group`.
- `browse_network` captures requests from the moment a tab opens, **including POST bodies**; request headers are redacted by default (`authorization` / `cookie` → `[REDACTED]`), pass `include_sensitive_headers: true` to see them.
- Most tools take an optional `tab`; **omit `tab` to target your own working tab** (resolution: explicit > your own > the tab the human is looking at > the first tab).

### Reading receipts honestly (don't mistake "failed to read" for "empty page")

- **`effect_state`** comes with every action result: `committed` (dispatched and acked; don't retry) / `none` (provably nothing happened; safe to retry) / `unknown` (cannot prove; read the page first — the default). When a target is missing you also get `ref_diagnosis`: `stale` (re-read the tree) / `never_seen` (re-reading will not help) / `present_in_tree` (in the tree but not in the DOM: iframe, shadow root, detached node).
- **`browse_diff`**: `snapshot` a baseline, act, then `diff`; `verdict` is explicit `changed` / `unchanged`. With `js` omitted it does a site-agnostic DOM snapshot and also fingerprints an app data model hung off `window` — so dragging a node or editing a widget in a canvas app, where the DOM does not move at all, still reports `changed`.
- **`browse_capabilities`**: on an unfamiliar site, ask first. It reports tree size and role histogram, canvas count, same-origin iframes, app globals, JSON endpoints already called, and a recommended route: `L1_structured_data` / `L2_semantic_tree` / `L3_pointer_gestures`.
- **A failed read is never dressed up as a negative**: `context.sources` reports per-source `status` and `reason_code`; `browse_auth_state` returns `logged_in:null` (unknown, not logged out) on failure; `modal_appeared` returns `satisfied:null` when no complete observation happened; `page_coverage` returns `null`, not 0, when it cannot measure.

Full contracts, parameter details and the canvas reference live in [docs/AGENT-REFERENCE.md](https://github.com/Glittering/BFace/blob/main/docs/AGENT-REFERENCE.md).

### In-page Web AI listener (Doubao / DeepSeek / Qwen / ChatGPT / Yuanbao)

Open a Doubao, DeepSeek, Qwen, ChatGPT or Yuanbao chat, click the **BFace 双面** button in its header, then **开始监听**, then **注入提示词**. **开始监听** only prepares the listener and never sends the prompt automatically; **注入提示词** only works while listening. The preload mounts the control in an isolated world and the main process keeps one session per tab: it reads new assistant replies, runs tools and feeds results back until **停止监听** or the tab is closed. Each provider has its own DOM adapter.

**操作双面** and **操作电脑** are two independent per-tab switches, both on by default and user-controllable at any time (when off, the matching tools return `system_disabled` / `computer_disabled`). Switching conversations keeps the switch choices but aborts an in-flight shell and closes the computer helper so old-chat side effects do not leak into the new chat. A sign-in / risk-check detour on the same provider origin is not a conversation switch.

The panel's **发送间隔** takes a minimum and maximum in seconds (two decimals max); each send samples a random delay from that range in 0.01 s steps; 0 means no wait; edits apply on blur and persist across restarts. Normally one assistant reply runs one tool call; several already-known browser operations that do not depend on intermediate results can go in one `batch` (2–5 steps, browser tools such as `read_page`, `get_tree`, `act`, `fill` only) — executed in order, stopping at the first failure, with all step results merged into one reply.

### Computer use (in-page Web AI)

The **操作电脑** switch in the BFace panel (Doubao / DeepSeek / Qwen / ChatGPT / Yuanbao chat pages) grants the current chat tab desktop control. BFace ships its own small macOS helper (`native/computer_use_macos.swift`; Accessibility + Quartz) — no external MCP server. From a source checkout run `npm run build:computer` first. On first use, grant BFace / Electron **Accessibility** and **Screen Recording** in macOS System Settings → Privacy & Security. macOS only for now.

The Web AI `computer` tool takes an `action`: `list` (running apps and permissions), `activate`, `tree` (accessibility id/role/label/value/actions/bounds), `click` (element id or screen-point x,y), `set_value`, `type`, `key` (like `cmd+l`), `scroll`, `screenshot`. Screenshots are attached to the next tool-result message at 1:1 screen-point coordinates; each `tree` replaces previous ids; `type` is bounded to 2000 characters. `type`, `key`, `scroll` and coordinate clicks go only to the app selected by the latest `activate` / `tree`; if the frontmost app changed they return `app_not_frontmost` instead of hitting the wrong app.

Doubao, DeepSeek, Qwen and ChatGPT attach `screenshot` back to the current conversation (Yuanbao does not yet — the result says `attachment_unsupported`); a failed upload is reported explicitly and never shown as attached.

---

<a id="everyday-use"></a>
## Everyday use

### When a human is needed: login / QR / captcha / payment

The agent stops in its own reply with a plain sentence ("Please scan the QR code in the browser window, then reply done") and waits. **There is no `chat` / `message` / `ask_user` hand-off tool**, and the browser needs none: the window stays open and you use it with your mouse and keyboard at any moment. Afterwards the agent re-reads with `browse_get_tree` to confirm the new state. A scripted equivalent is [examples/with-human.mjs](https://github.com/Glittering/BFace/blob/main/examples/with-human.mjs).

Two practical consequences:

- **Agents never close the browser** — they close only their own tabs (`browse_tabs {op:"close"}`). Closing the browser would end every other agent's session and your window; stopping it is the operator command `bface stop`.
- **Login state persists** — tabs live in the `persist:ai-browser` session partition, so cookies survive restarts. Usually a human steps in once per site per machine.

### Several agents share one browser

Each WebSocket connection (each MCP process) gets **its own working tab**. When a call omits `tab`, the target resolves as "explicit > your own > the tab the human is looking at > the first tab", so:

- `browse_tabs {"op":"new"}` opens a tab **without** taking over the user's view (`show:true` when you want them to look); the one exception is the untouched start page.
- `browse_tabs {"op":"list"}` marks your own tab with `mine: true`; to read the human's page, find the `group: "human"` entry and pass its `tab` explicitly — reading does not take it over.
- If **someone else** closes your tab, your next call fails with `-32001` instead of silently running on their page; closing your own tab falls back to the visible page.
- Tabs opened by a click (`target=_blank`) move your **target** to the new tab; they move the user's view only if the tab they were watching opened them.
- Tabs run fully in parallel. Two agents typing into the same field are not coordinated — value verification honestly reports `input not verified`.

**Tab groups: every agent gets its own corner.** Ownership is `group = 'human' | 'agent:<session>'`. An agent declares itself on connect (`ui.hello`; MCP and CLI both do). The first call that touches a page with no target gets a blank tab in its own group, with a one-time hint `{"workspace": {"tab": 7, "group": "Claude", "created": true, ...}}` — so an agent **never** defaults to the tab you are looking at. In the tab strip your tabs stay as they were; each agent group collapses into a pill (colour, name, tab count). **Hover** the pill for a vertical list of that group's pages; **click** it for a thumbnail grid — one tile per page. Clicking inside only changes what **you** see; it does not change the agent's target.

- **Group cap** is 8 by default (`AI_BROWSER_TAB_LIMIT`): opening past the cap is **refused** with a list of closable tabs, not quietly evicted. When a page itself opens a popup (`window.open` / `target=_blank`) it cannot be refused, so the least recently used tab in the group is closed — never the visible one, never one with an open dialog, unsubmitted input or an in-progress download — and reported in `list`'s `evicted`; if nothing qualifies, the group is allowed one tab over the cap.
- **Sound follows the visible tab only**: every background tab is muted (`muted: true`); muting is output gain, not pause (`currentTime` keeps advancing). Turn the rule off with `AI_BROWSER_BG_MUTE=0`.
- **Trusted input reaches the tab you aimed at**, not just the visible one: before each `click` / `type` / `drag` etc. the browser checks the target is visible; if not, it refuses to dispatch and returns `success:false` + `input_blocked:true` (`AI_BROWSER_INPUT_FOCUS=0` turns off only the focus emulation, not the honest failure).
- A size-bearing `window.open(..., 'width=420,height=520')` (login boxes, payment QR codes) becomes an overlay placed at the requested rectangle on top of its parent page instead of a full-size tab; `ui.list_tabs` adds a `popup` rectangle for those tabs.

### Separate logins and incognito groups

To log into two shops, two mailboxes or two admin panels on one machine, you no longer need a second browser: **name the tab at creation**. Same name = same cookie jar (across tabs, connections and restarts); different names cannot see each other.

```json
{"tool":"browse_tabs","args":{"op":"new","url":"https://example.com","profile":"shop-a"}}
```

```bash
# raw WS / CLI: the same capability
bface call ui.new_tab '{"url":"https://example.com","profile":"shop-a"}'
bface call ui.profile_list
bface call ui.profile_delete '{"profile":"shop-a"}'
```

Omit `profile` and you land in the `public` pool — exactly the login state you already have, so existing calls do not change. Identity is bound to the **tab**, not the origin: popups, `target=_blank`, `window.open` and cross-domain 302s opened from that tab inherit the same jar. It is fixed at creation; there is no "move this tab to another pool" call.

**Five boundaries worth reading before you rely on it**

1. **One pool = one account.** Logging a second account into the same pool kicks the first out — two accounts need two pools.
2. **Closing a tab is not logging out.** Cookies live on disk (`<userData>/Partitions/`); wipe a pool with `ui.profile_delete` (refused while tabs are still in it, and it tells you which).
3. **Not a security boundary.** Anyone who can read your disk can read those directories; it prevents account mix-ups, not people.
4. **Not an agent ACL.** Any agent that knows the name can use the same pool.
5. **It costs memory.** Each pool is a separate Chromium storage/cache partition; the limit is 16 by default (`AI_BROWSER_MAX_PROFILES`).

Names are lenient: Chinese, case and outer whitespace all normalize (`Acct-1` and `acct-1` are the same pool), up to 32 characters, no inner whitespace, slash or control characters. Pages you open with "+" stay in the public pool.

**Incognito groups:** the glasses icon right of "+" opens an incognito group — its own in-memory cookie jar (no `persist:` partition, nothing written to disk), its own grey "无痕 N" pill, isolated from the public pool, other incognito groups and every agent pool. Add pages inside it with the bottom "＋ 新建一页（同一身份）" row, or hit "+" while an incognito tab is active. Close its last tab and the group is recycled; there is no cap on how many you open. It isolates cookies and local storage only — same IP, same UA, not Tor.

### Background operation and keep-alive

```bash
AI_BROWSER_START_HIDDEN=1 npx -y @glittering0717/bface   # start with no window at all
```

While hidden or minimised, reading the tree, clicking, typing, scrolling, uploading, downloading, answering dialogs, capturing network, screenshots and blank-page self-checks all keep working. Click the Dock icon (or `browse_tabs {"op":"window","visible":true}`) to bring the window back showing the tab **you** were looking at; agents keep working on theirs. The cost: every tab carries a compositor surface, about the same as Chrome's multi-tab.

- **No focus stealing**: calls and actions do not raise the window; `AI_BROWSER_FOCUS=always` restores the old behaviour, `AI_BROWSER_FOCUS=never` also stops page-focus emulation (cost: hidden-window trusted input is dropped by Chromium and actions fail honestly).
- **Background throttling**: the active tab, tabs inside a working lease (60 s default, `AI_BROWSER_TAB_WORK_MS`) and tabs playing media run full speed; other background tabs get Chromium's normal throttling. For a tab that must stay **long-term** full-speed (a course, video, timer), click the bolt icon on the tab or have the agent call `browse_tabs {"op":"keep_alive","tab":N}` (until `on:false` or the tab closes; in-tab navigation keeps it). `{"op":"keep_alive","all":true}` or More → 长活模式 makes the whole browser unthrottled (resets on restart). `ui.list_tabs` reports `keep_alive` / `awake` / `throttled`.

### CLI and raw WebSocket API

MCP is a thin adapter; the same implementation has three doors: MCP stdio (`bface mcp`), local WebSocket JSON-RPC (`ws://127.0.0.1:9223`, methods `ui.*`) and the CLI (`bface call ui.xxx`). The CLI is the easiest emergency path when a client config is misbehaving:

```bash
bface status                                   # running? pid / port / tabs
bface ensure                                   # idempotent: start if not running
bface call ui.list_tabs
bface call ui.get_tree '{"subset":"interactive"}'
bface call ui.navigate '{"url":"https://example.com"}'
bface stop                                     # operator: gracefully stop the shared browser
```

`call` prints the raw `result` as one line of JSON (pipe into `jq`), exits 0 on success, 1 when the call failed, 2 on a bad command line; long JSON can be read from stdin with `-`. Flags: `--port`, `--timeout`, `--pretty`.

| Common `ui.*` methods | MCP equivalent |
|---|---|
| `ui.get_tree` / `ui.act` / `ui.navigate` / `ui.evaluate` / `ui.scroll` / `ui.wait` / `ui.screenshot` / `ui.errors` / `ui.capabilities` / `ui.downloads` / `ui.auth_state` / `ui.repaint` | same-named `browse_*` tool |
| `ui.list_tabs` / `ui.new_tab` / `ui.close_tab` / `ui.set_active_tab` / `ui.set_tab_keep_alive` / `ui.set_keep_alive_all` | `browse_tabs` |
| `ui.network_list` / `ui.network_get` | `browse_network` |
| `ui.canvas_list` / `ui.canvas_read` / `ui.canvas_capture` / `ui.canvas_configure` | `browse_canvas` |
| `ui.snapshot` / `ui.diff` | `browse_diff` |

**Security boundary and two spelling differences**: connections carrying an `Origin` header are closed with code 1008 (browsers always send it, scripts do not — so a web page cannot drive the control plane). WS params are camelCase (`focusedOnly`), and `ui.act` nests per-action arguments under `params.params`. `ui.subscribe` is raw-WebSocket only (MCP stdio drops server→client notifications). More: [skills/bface/references/cli.md](https://github.com/Glittering/BFace/blob/main/skills/bface/references/cli.md).

---

<a id="deploy--operate"></a>
## Deploy & operate

### Run it on your desktop

BFace is designed to stay running: the browser stays open and agents connect as needed. The `bface ...` commands below come from a global install (`npm i -g @glittering0717/bface`); without one use `npx -y @glittering0717/bface ...` (or `node bin/bface.cjs ...` in a source checkout).

| Task | Command / interface | Notes |
|---|---|---|
| Start the visible window | `bface start` (`npx -y @glittering0717/bface start`) | focuses the existing instance if one is running |
| Start hidden | `AI_BROWSER_START_HIDDEN=1 bface` | no window; click the Dock icon to show it |
| Idempotent start | `bface ensure` | starts if needed, returns immediately otherwise |
| Status | `bface status` | never starts the browser; returns `running` / `pid` / `port` / `tabs` |
| Stop | `bface stop` | gracefully stops the shared browser; **MCP has no quit tool** |
| Port / instance | `AI_BROWSER_PORT`, `AI_BROWSER_USER_DATA` | one data directory has a single-instance lock; parallel instances change both |

- Default control port **9223**, bound to `127.0.0.1` only. Keep `AI_BROWSER_PORT` identical across the app, MCP server and CLI.
- One browser instance per `AI_BROWSER_USER_DATA`; run parallel instances (or e2e) with a different data directory: `AI_BROWSER_PORT=9701 AI_BROWSER_USER_DATA=/tmp/ab-test bface ensure`.
- **Upgrades**: npm `npm i -g @glittering0717/bface@latest` (the old package name is published in sync); desktop installers: install the new build over the old one; source: `git pull && npm install`. Restart BFace afterwards — keeping the data directory preserves logins and profile pools.

### Data, logs and self-healing

**Data directory (default `~/.ai-browser`, override with `AI_BROWSER_USER_DATA`)**

| Path | Contents |
|---|---|
| `~/.ai-browser/` (Electron userData) | browser profiles, cookies, site logins, local settings |
| `~/.ai-browser/Partitions/` | cookie storage for named profile pools |
| `~/.ai-browser/logs/error.jsonl` | main-process error log (2 MB × 4 rolling, last 20 WebSocket calls attached; a `boot` without a matching `shutdown` means the last run died hard) |
| `~/.ai-browser/profiles.json` | known profile pools (incognito groups are not written) |
| `~/.ai-browser/download-history.json` | download history and user-chosen download directories |
| `~/.ai-browser/.gpu-off` | marker written after two GPU crashes within 2 minutes → software compositing; delete it to restore hardware acceleration |
| OS Downloads folder (default) | downloaded files; `AI_BROWSER_DOWNLOAD_DIR` overrides (`/data/downloads` in Docker) |

- **Backup**: run `bface stop`, then copy the whole data directory to keep logins, cookies, profile pools and settings. Do not back up only the program.
- **Error banner**: a red bar at the bottom of the window is a main-process exception (a BFace bug, not a page problem). It is deliberately not a modal (a modal blocks the main process for seconds); it shows the message and log path, closes with `×`, and the process keeps running. `AI_BROWSER_ERROR_BANNER=0` disables the bar (logging continues).
- **Debugging**: `browse_errors` / `ui.errors` reads recent errors, or tail the log file. If the exception happened before any window existed, a native dialog is shown once (`error_dialog_fallback`).
- **Network watchdog**: probes every 30 s; after 5 consecutive failed sweeps it broadcasts `network_wedged` and relaunches Electron (MCP clients reconnect automatically; about 2 minutes total). Default targets are `example.com` + `www.baidu.com`; the network counts as alive if **any** target answers. Change them with `AI_BROWSER_WATCHDOG_URLS`; disable with `AI_BROWSER_WATCHDOG=0`. Never set a single target your network cannot reach.
- **GPU fallback**: two GPU-process crashes within 2 minutes write `.gpu-off` and restart into software compositing.

### NAS / Docker: single-instance Synology setup

The current operating baseline is **one NAS, one Docker Compose project, one BFace container, one persistent data volume** — no extra workers, no cluster, no public port forwarding. It provides a long-running real desktop browser that a human can view over HTTPS and local agents can drive over MCP.

| Purpose | Address (example) | Auth / notes |
|---|---|---|
| Human views the desktop | `https://<NAS-IP>:6083` | KasmVNC Viewer; HTTPS Basic Auth, username `ai-browser`; NAS 6083 → container 6080 |
| Agent connects MCP | `https://<NAS-IP>:9235/mcp` | HTTPS Streamable HTTP + Bearer Token; NAS 9235 → container 9233 |
| Internal control WebSocket | container-local 9223 | **not published to the LAN** |

**Three credential layers that do not replace each other**

- **Viewer password** — only for admins who view the desktop. Preset via a read-only password file (`AI_BROWSER_VIEWER_PASSWORD_FILE`, preferred) or `AI_BROWSER_VIEWER_PASSWORD`; if neither is set, one is generated on first start and persisted. After login, the home page shows/copies the MCP Token and the full MCP JSON.
- **MCP Token** — the Bearer Token for agents. It rotates only when an admin clicks "重新生成" in the Viewer home page (the old token is rejected immediately and old MCP sessions close; restarts/upgrades never rotate it).
- **Viewer admin key** — `/data/auth/viewer-admin-token`, injected only into the Basic-Auth-protected Viewer page; never displayed, never copied to an agent. **An agent holding the MCP Token cannot rotate the MCP token.**
- **CA** — clients (the machine running the agent) must trust this instance's `/data/tls/ca.crt` (download from the Viewer home page or `docker cp`). **Never hand the CA private key, server key or admin key to an agent** — leaking the CA key breaks the whole TLS boundary.

**Persistent data volume `/data` (do not lose it)**: `user-data/` (profiles, cookies, logins), `downloads/`, `tls/` (CA, server cert, Viewer password/hash), `auth/` (MCP token, Viewer admin key). Deleting the volume loses browser data, cookies, downloads, credentials and CA permanently — and the instance looks freshly installed.

**Operating rules**: change the image without touching the volume; back up before editing Compose; stop the container but never delete the volume; **never `docker compose down -v`**; do not rename the Compose project or volume to "upgrade" (that mounts a fresh volume); expose only 6083 and 9235, no public tunnel or port forwarding; a backup must include both the active `compose.yaml` and the named volume (it holds cookies, private keys, passwords and tokens — treat it as sensitive).

Full steps for deployment, start/stop, credentials, CA install, Compose settings, image updates, backup/restore and troubleshooting:

- [Synology single-instance Docker guide](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md)
- [docker/README.md](https://github.com/Glittering/BFace/blob/main/docker/README.md) (file responsibilities)
- [.env.example](https://github.com/Glittering/BFace/blob/main/.env.example) (NAS/Linux host variables)

### Configuration reference (environment variables)

The most common operator/user settings; the full table (including browser-identity bisect switches) is in [docs/SPEC.md — Configuration](https://github.com/Glittering/BFace/blob/main/docs/SPEC.md#配置环境变量).

| Variable | Default | Purpose |
|---|---|---|
| `AI_BROWSER_PORT` | `9223` | local control WS / MCP probe port; keep identical everywhere |
| `AI_BROWSER_USER_DATA` | `~/.ai-browser` | data directory (logins, logs, …) |
| `AI_BROWSER_START_HIDDEN` | off | `1` = start with no window |
| `AI_BROWSER_DOWNLOAD_DIR` | OS Downloads | download root directory |
| `AI_BROWSER_TAB_LIMIT` | `8` | per-agent tab group cap (the human's group is unlimited) |
| `AI_BROWSER_BG_MUTE` | on | `0` disables "only the visible tab makes sound" |
| `AI_BROWSER_FOCUS` | `auto` | `auto` / `always` / `never` (see Background operation) |
| `AI_BROWSER_INPUT_FOCUS` | on | `0` turns off only focus emulation, not honest failure |
| `AI_BROWSER_WATCHDOG` | on | `0` / `off` / `false` / `no` disables the network watchdog |
| `AI_BROWSER_WATCHDOG_URLS` | `example.com, www.baidu.com` | watchdog probes (alive if any answers) |
| `AI_BROWSER_SANDBOX` | off | `1` enables the Chromium OS sandbox (may fail in restricted shells, see Security) |
| `AI_BROWSER_WS_ALLOW_ORIGIN` | off | `1` disables the Origin check — debug only |
| `AI_BROWSER_CANVAS_HOOK` | off | `1`/`on` capture canvas everywhere; `a.com,b.com` per origin; `0` off |
| `AI_BROWSER_ERROR_BANNER` | on | `0` hides the in-window red bar (log still written) |
| `AI_BROWSER_GPU` | `auto` | `on` / `off` force hardware or software compositing |
| `AI_BROWSER_PERMISSIONS` | unset | auto-grant media permissions: `media` / `microphone` / `camera` / `*` (use with care) |

**Diagnostics only — do not ship these**: `AI_BROWSER_UA` (a custom UA must carry a product token such as `BFace/3.5.14`; a pure `Chrome/xx` string gets rejected by Google login's Chrome-attestation check), `AI_BROWSER_IDENTITY=0`, `AI_BROWSER_BRANDS=chrome`, `AI_BROWSER_CLIENT_HINTS=0`.

---

<a id="security"></a>
## Security & permission boundaries

- **The local control plane has no token**: WebSocket binds `127.0.0.1:9223` only and refuses any handshake carrying `Origin` (a web page cannot drive it), but any local process running as you can connect. **Do not forward port 9223 or expose it to an untrusted network**; `AI_BROWSER_WS_ALLOW_ORIGIN=1` is for debugging only.
- **Pages are isolated from Node**: `contextIsolation:true` + `nodeIntegration:false`; `browse_evaluate` has a 5000-char cap and rejects Node identifiers, enforced identically on both transports.
- **The OS sandbox is off by default, deliberately**: in restricted shells (IDE terminals, some CI) Chromium's OS sandbox cannot start and exits with `sandbox initialization failed: Operation not permitted` **before any of our code runs** — a silent quit with no error. `AI_BROWSER_SANDBOX=1` turns it on; if the app then exits instantly with no output, that is this — unset it. Renderers stay isolated from the page either way.
- **`browse_shell` has real side effects**: it is the one tool aimed at your machine rather than a tab — your OS permissions, no sandbox. External MCP clients can use it only after the user configures them; in-page Web AI needs that tab's **操作双面** switch (on by default, user can turn it off, then the tool returns `system_disabled`).
- **In-page Web AI reads untrusted pages**: listening and **操作电脑** are per-tab grants, on by default, user-revocable (`computer_disabled` / `system_disabled`); switching conversations aborts an in-flight shell and closes the computer helper; the computer helper sends input only to the app chosen by the latest `activate` / `tree`.
- **profile is not a security boundary**: agents sharing a data directory share cookies, the download folder and the pools on disk. Keep agents apart by using different profile names, not by hoping they cannot guess a name. A Synology container is one shared desktop + browser profile — give the MCP Token only to agents you trust.
- **Synology boundary**: expose only 6083 (Viewer) and 9235 (MCP); never publish 9223; no public port mapping or tunnel; CA private key, TLS private keys and `viewer-admin-token` never go to an agent or client; install only `ca.crt` into client trust stores; Viewer password only for trusted admins.
- **Browser identity**: UA + UA-CH metadata are computed from the real runtime (the UA carries the `BFace/<version>` product token and brands report `Chromium` only — true, and avoids Google login rejecting a browser that claims to be official Chrome). Fields never contradict each other. Known remaining gaps: `window.chrome.loadTimes` / `.csi` are still empty; reading the tree writes `data-ai-id` into the live DOM (site scripts can see it — the loudest remaining tell); canvas recording and the `window.open` shim are opt-in, and `__ai_browser__` is no longer exposed to pages.

---

<a id="troubleshooting"></a>
## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| The agent has no `browse_*` tools, only generic computer-use / screenshot tools | MCP is not registered for that agent: follow [Connect your agent](#connect-your-agent), use `mcpServers`, start a NEW session, check the per-agent tool toggle and an absolute `npx` path |
| `npx` works in a terminal, but not inside the client | GUI-launched clients have a minimal PATH: set `command` to the absolute path from `which npx` |
| Port 9223 is already busy | A stale instance or another program owns it: quit that instance, or move BFace with `AI_BROWSER_PORT=9224 npm start` (keep clients consistent) |
| Electron missing, or the app exits instantly with no output | Engine not downloaded: launch again via npx (set `ELECTRON_MIRROR`); from source check `ls node_modules/electron/dist`; if you set `AI_BROWSER_SANDBOX=1`, unset it |
| Input is accepted but nothing happens | The window is occluded or the tab reports hidden: bring the BFace window to the front and retry; `input_blocked:true` is an honest failure, not a bug |
| Login state keeps getting lost | Sessions live under `~/.ai-browser`. A different `AI_BROWSER_USER_DATA` is a different session store — "logged in there" is not "logged in here" |
| A red bar appears at the bottom of the window | A main-process exception (not a page problem): the bar shows the message and log path; details in `~/.ai-browser/logs/error.jsonl`; read via `browse_errors` |
| The app restarts itself | The network watchdog decided the network was wedged (30 s sweep, 5 consecutive failures) and relaunched Electron; tune `AI_BROWSER_WATCHDOG_URLS` or `AI_BROWSER_WATCHDOG=0` |
| Synology: certificate warning / 401 / 403 / container restart loop | Install `ca.crt` first; 401 means missing credentials or a rotated token; 403 `invalid_host` means check `AI_BROWSER_PUBLIC_HOST` and port; see [guide §10](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md) |

### A site calls it a captcha or "this browser may not be secure"

Risk control does not detect "automation" as a concept; it looks for **a browser whose own fields disagree**. BFace computes its identity from the real runtime in one place (`src/shared/browser_identity.cjs`): UA, UA-CH metadata, Accept-Language and the navigation-time `sec-ch-ua*` headers all come from the same source. Ask the app instead of guessing:

```bash
node bin/bface.cjs call ui.server_info
# → identity: {user_agent, chrome_version, platform, platform_version, brands[],
#              brands_mode, identity_override, navigation_hints_bridge,
#              override_applied_tabs[]}
```

Google sign-in had a second, separate trap: the UA used to be a pure `Chrome/130` string with `Google Chrome` in the brand list — i.e. claiming to be official Chrome. Google then holds you to Chrome's browser-layer attestation, which an Electron shell cannot produce, and the sign-in page answers `/v3/signin/rejected?rrk=46`. Now the UA carries our own token (`BFace/<version>`) and the brand list reports `Chromium` only; the same machine and account reach the password step normally. `AI_BROWSER_BRANDS=chrome` and `AI_BROWSER_IDENTITY=0` exist only to re-run the comparison — never ship them.

### The screen still shows the previous page / the address bar flashes back

- Older pixels: a tab view's surface re-rasterizes only when asked, so the window repaints softly on `show` / `restore` / `focus`; `browse_repaint` / `ui.repaint` forces one on demand and returns `repaint_count`. If you really see **this tab's own stale pixels**, set `AI_BROWSER_HOT_REPAINT=hard` (costs a flicker).
- A transparent-background page revealing another tab underneath: every tab view is created as an opaque surface (`#FFFFFF`), so that class of bug is closed.
- Address bar flashing back: while loading it shows the requested URL; `ui.list_tabs` reports it as `pending_url`, never as `url`, so an agent does not believe it has arrived.

### The element is clearly on the page but not in the tree

Work down this list before writing a site-specific script:

1. **Read-layer gap**: `node tools/coverage_probe.cjs https://the.site/` — missing clickable elements belong in the browser side (exits non-zero below 80%, can go in CI).
2. **Action-layer gap**: the node is in the tree but `ui.act` fails or does nothing — readable but not reachable (iframe/OOPIF, canvas, unmounted input).
3. **Timing**: re-read 2–3 s later, or use `wait_until`.
4. **Hover-only**: `ui.peek { target, revertMs: 0 }` hovers and keeps it open; pass the returned id to `click`.
5. **Unnamed**: open it and read the panel that appears; an icon-only button with no `aria-label` cannot be named from nothing — a genuine boundary.
6. Only then pin a selector in *your own* script — do not encode it as "how this site works".

### An action never returns / times out

Every path into the page is bounded, so a blocked main thread cannot hang your call: `ui.get_tree` / `ui.get_focused` error at 5 s; `ui.evaluate` at 10 s; `ui.act` returns at 15 s with `success:false, timed_out:true`; `ui.capabilities` returns around 15 s; `ui.list_tabs` / `ui.network_list` never touch the page and return instantly. `ui.act`'s budget scales with the work (`type`/`setContent`: text length × interval; `drag`: `duration_ms + steps`; `press`: `repeat × interval_ms`; `clear`: 20 s). Override per call with `params.params.timeout_ms` (1 s–300 s) or globally with `AI_BROWSER_ACTION_TIMEOUT_MS`. **A timeout may have partially applied** — re-read before retrying.

### An action reported success but nothing changed

- Over raw WS, `ui.act` nests per-action arguments under `params.params` (`{action:"type", target:"<id>", params:{text:"…"}}`); the flattened form now returns an explicit error.
- When the action genuinely did nothing, wrap writes in a `browse_diff` snapshot/diff pair — do not trust a `success:true`.

---

<a id="limits"></a>
## Compatibility & known limits

| Dimension | Support |
|---|---|
| Agents | Any MCP stdio client; or raw WebSocket from any language |
| Node.js | ≥ 22.12.0 |
| OS | macOS (arm64 / x64), Windows (x64) and Linux have supported run paths. Prebuilt installers are published when available — check the [Releases page](https://github.com/Glittering/BFace/releases) for actual assets. Windows has a real-machine install/uninstall and e2e test path; CI runs unit tests on Ubuntu (xvfb), not on Windows/macOS runners, so Windows is not automatically re-checked for every release |
| Page frameworks | React / Vue / Angular / vanilla DOM — locating is DOM-based, not framework-based |
| Rich-text editors | Driven through trusted input rather than per-framework code paths |
| Page types | Static and SPA; dynamic updates observable via the tree, `dom_change` / `state_changed` events |

**Honest boundaries (read these first)**

- It is **not a headless browser**: pages really render (that is why background screenshots work), the window just may be hidden; "take a look any time" is a feature, not a defect.
- **No hand-off tool**: there is no `chat` / `ask_user` tool and no one-shot session. When a human is needed, the agent says so in its own reply and waits; the window stays open and you can take over the mouse at any time — zero browser-side machinery.
- **One shared browser, many agents are just clients**: one browser instance per userData / port, isolated by tab groups and named profiles. Do not start one browser per agent. MCP has no quit tool; stopping the whole browser is the explicit human action `bface stop`.
- **First launch prepares a ~110 MB Electron engine**; canvas capture is off by default; reading the tree writes `data-ai-id` into the live DOM and `window.chrome.loadTimes/csi` are empty (known identity gaps).
- Prebuilt installers vary by platform and release; macOS builds are ad-hoc signed and not notarized — follow the [macOS first-launch guide](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md) on first open.

---

<a id="docs"></a>
## Docs & support

| Document | What it covers |
|---|---|
| [docs/README.md](https://github.com/Glittering/BFace/blob/main/docs/README.md) | index of all documentation (single entry point) |
| [docs/STATUS.md](https://github.com/Glittering/BFace/blob/main/docs/STATUS.md) | current version, verification baseline and known limits |
| [docs/SPEC.md](https://github.com/Glittering/BFace/blob/main/docs/SPEC.md) | technical spec (including the full environment-variable table) |
| [docs/AGENT-REFERENCE.md](https://github.com/Glittering/BFace/blob/main/docs/AGENT-REFERENCE.md) | deep agent reference: receipt contracts, `effect_state`, `browse_diff`, `browse_capabilities`, Canvas, read boundaries |
| [docs/DEVELOPMENT.md](https://github.com/Glittering/BFace/blob/main/docs/DEVELOPMENT.md) | development guide and test commands (`npm run verify` is the unified gate) |
| [docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md) | Synology single-instance Docker deployment, credentials, backup and troubleshooting |
| [docs/MACOS-FIRST-LAUNCH.md](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md) | macOS first launch (Gatekeeper) |
| [docs/release-notes/README.md](https://github.com/Glittering/BFace/blob/main/docs/release-notes/README.md) | per-version release notes |
| [examples/](https://github.com/Glittering/BFace/tree/main/examples) | runnable examples (MCP config, raw WS, human hand-off) |
| [llms-install.md](https://github.com/Glittering/BFace/blob/main/llms-install.md) | shortest install guide for agent-driven installs |

The most useful input is not a star — it is **logs**. When something fails, don't just close the window: post `browse_errors` output or reproduction steps to [GitHub Discussions](https://github.com/Glittering/BFace/discussions) or open an issue.

Repo: https://github.com/Glittering/BFace · MIT © Glittering
