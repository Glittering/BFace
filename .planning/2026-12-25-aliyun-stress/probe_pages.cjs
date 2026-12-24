#!/usr/bin/env node
'use strict';
// Read-only-on-user-BFace probe: open real Aliyun pages in the isolated fixed
// instance and report whether the cloned login state works.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, 'runtime.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = new Browser(runtime.port);
const call = (m, p = {}, t = 30000) => b.call(m, p, t);
function api(m, p, t) { return call(m, p, t).then((r) => { if (r && r.error) throw new Error(m + ': ' + JSON.stringify(r.error)); return r.result; }); }
const PAGES = [
  { name: 'token-plan(public)', profile: 'public', url: 'https://platform.qianwenai.com/home/analytics/token-plan/individual' },
  { name: 'qianwen-platform-home(public)', profile: 'public', url: 'https://platform.qianwenai.com/home' },
  { name: 'aliyun-home(public)', profile: 'public', url: 'https://www.aliyun.com/' },
  { name: 'aliyun-console(public)', profile: 'public', url: 'https://home.console.aliyun.com/' },
  { name: 'ecs-console(public)', profile: 'public', url: 'https://ecs.console.aliyun.com/' },
  { name: 'bailian-console(public)', profile: 'public', url: 'https://bailian.console.aliyun.com/' },
  { name: 'aliyun-console(aliyun-tx8)', profile: 'aliyun-tx8', url: 'https://home.console.aliyun.com/' },
  { name: 'ecs-console(aliyun-tx8)', profile: 'aliyun-tx8', url: 'https://ecs.console.aliyun.com/' },
];
const probeExpr = `(() => {
  const u = new URL(location.href);
  const text = (document.body && document.body.innerText) || '';
  return {
    url: u.origin + u.pathname, ready: document.readyState, title: document.title,
    bodyLen: text.length, inputs: document.querySelectorAll('input').length,
    passwordInputs: document.querySelectorAll('input[type=password]').length,
    hasLoginText: /登录|sign in|log in/i.test(text.slice(0, 3000)),
    hasConsoleText: /控制台|概述|实例/i.test(text.slice(0, 3000)),
  };
})()`;
(async () => {
  await b.ready(10000);
  const info = await api('ui.server_info', {}, 10000);
  console.log('instance', JSON.stringify({ pid: info.pid, port: info.ws_port, expected: runtime.mainPid }));
  if (info.pid !== runtime.mainPid) throw new Error('wrong instance');
  const before = await api('ui.list_tabs');
  console.log('tabs before', JSON.stringify(before.tabs.map((t) => ({ id: t.id, active: t.active, url: String(t.url || '').split('?')[0].slice(0, 120) }))));
  for (const page of PAGES) {
    let opened;
    try {
      opened = await api('ui.new_tab', { url: page.url, profile: page.profile, show: false }, 30000);
    } catch (e) { console.log('OPEN-FAIL', page.name, String(e.message || e)); continue; }
    const tab = opened.tab;
    let last = null;
    for (let i = 0; i < 45; i++) {
      await sleep(1000);
      const r = await call('ui.evaluate', { tab, js: probeExpr }, 6000);
      if (r && r.result) last = r.result.value;
      if (r && r.error) { last = { error: String(r.error.message || JSON.stringify(r.error)).slice(0, 160) }; break; }
      if (last && last.ready === 'complete' && last.bodyLen > 50) {
        // SPA/login redirects can still be settling; give it a few more seconds.
        await sleep(3000);
        const r2 = await call('ui.evaluate', { tab, js: probeExpr }, 6000);
        if (r2 && r2.result) last = r2.result.value;
        break;
      }
    }
    const tabs = (await api('ui.list_tabs')).tabs;
    const t = tabs.find((x) => x.id === tab);
    const net = await api('ui.network_list', { tab, limit: 3 }).catch((e) => ({ error: String(e.message || e) }));
    console.log(page.name, JSON.stringify({
      tab, profile: t && t.profile, group: t && t.group,
      active: t && t.active, muted: t && t.muted,
      page: last,
      net: net && { records: net.records, dropped: net.dropped_records, has_more: net.has_more },
    }));
  }
  b.close();
})().catch((e) => { console.error('FATAL', e && e.stack || e); try { b.close(); } catch {} process.exitCode = 1; });
