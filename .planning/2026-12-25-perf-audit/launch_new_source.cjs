#!/usr/bin/env node
'use strict';
// Start the fixed BFace source in an isolated Electron instance.
// It never touches the user's BFace (18005 / 9223 / ~/.ai-browser).
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const PORT = Number(process.env.BFACE_TEST_PORT || 9371);
const INSPECT_PORT = Number(process.env.BFACE_TEST_INSPECT_PORT || 9372);
const TEMP_ROOT = path.resolve(process.argv[2] || '');
const USER_DATA = path.join(TEMP_ROOT, 'userdata');
const STATE = path.join(__dirname, 'runtime.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function tryConnect(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => { s.destroy(); resolve(false); });
  });
}
async function waitPort(port, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await tryConnect(port)) return true;
    await sleep(200);
  }
  return false;
}
async function main() {
  if (!process.argv[2]) throw new Error('usage: launch_new_source.cjs <temporary-root>');
  if (!fs.existsSync(USER_DATA)) throw new Error('cloned userdata missing: ' + USER_DATA);
  if (path.resolve(USER_DATA) === path.resolve(process.env.HOME, '.ai-browser')) throw new Error('refuse to use live userData');
  if (fs.existsSync(STATE)) throw new Error('runtime.json already exists; clean up previous test first');
  for (const p of [PORT, INSPECT_PORT]) {
    if (await tryConnect(p)) throw new Error('port ' + p + ' already in use');
  }
  if (PORT === 9223) throw new Error('refuse to bind the live BFace port 9223');
  const electronPath = require(path.join(ROOT, 'node_modules/electron'));
  const env = {
    ...process.env,
    AI_BROWSER_PORT: String(PORT),
    AI_BROWSER_USER_DATA: USER_DATA,
    AI_BROWSER_VIEW_PARTITION: 'persist:ai-browser',
    AI_BROWSER_START_HIDDEN: '1',
    AI_BROWSER_LAUNCHED_BY_AGENT: '1',
    AI_BROWSER_START_URL: '',
    ...(process.env.BFACE_TEST_WORK_MS
      ? { AI_BROWSER_TAB_WORK_MS: process.env.BFACE_TEST_WORK_MS }
      : {}),
    ...(process.env.BFACE_TEST_THROTTLE_POLICY
      ? { AI_BROWSER_TAB_THROTTLE_POLICY: process.env.BFACE_TEST_THROTTLE_POLICY }
      : {}),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.AI_BROWSER_BG_MUTE;
  delete env.AI_BROWSER_PROFILE;
  const logFd = fs.openSync(path.join(__dirname, 'instance.log'), 'a');
  const electronArgs = ['--inspect=127.0.0.1:' + INSPECT_PORT];
  if (process.env.BFACE_TEST_DISABLE_FEATURES) {
    electronArgs.push('--disable-features=' + process.env.BFACE_TEST_DISABLE_FEATURES);
  }
  if (process.env.BFACE_TEST_EXTRA_SWITCHES) {
    electronArgs.push(...process.env.BFACE_TEST_EXTRA_SWITCHES.split('\n').filter(Boolean));
  }
  electronArgs.push('.');
  const child = spawn(electronPath, electronArgs, {
    cwd: ROOT, stdio: ['ignore', logFd, logFd], detached: true, env,
  });
  child.unref();
  const state = {
    mainPid: child.pid, port: PORT, inspectPort: INSPECT_PORT,
    userData: USER_DATA, tempRoot: TEMP_ROOT,
    startedAt: new Date().toISOString(), sourceHead: null,
  };
  try {
    state.sourceHead = require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {}
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + '\n');
  if (!(await waitPort(PORT, 40000))) throw new Error('WS port did not open in 40s');
  const browser = new Browser(PORT);
  await browser.ready(15000);
  const r = await browser.call('ui.server_info', {}, 10000);
  const info = r && r.result;
  if (!info || info.pid !== child.pid) {
    throw new Error('WS instance identity mismatch: ' + JSON.stringify({ expected: child.pid, got: info && info.pid, error: r && r.error }));
  }
  if (info.pid !== child.pid) throw new Error('refuse: connected to a different BFace instance');
  state.serverInfo = { pid: info.pid, version: info.version, ws_port: info.ws_port, started_at: info.started_at };
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + '\n');
  browser.close();
  console.log(JSON.stringify(state, null, 2));
}
main().catch((e) => {
  console.error('FATAL', e && e.stack || e);
  process.exitCode = 1;
});
