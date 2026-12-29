// tests/test_file_size_budget.js — src 文件规模预算（2026-12-30 随 S5 静态门禁引入）。
// 目的：防止再长成上帝文件。已登记的大文件只能变小，不能变大；未登记文件默认上限 800 行。
// 拆分 page_manager.js 后把它的上限从 8801 收紧到 6800，并把新模块登记上限。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEW_FILE_DEFAULT = 800;

// 2026-12-30 初始基线（行数 = 当前实测；只允许下降，新增上限需在评审中说明）。
const BUDGETS = {
  'src/main/page_manager.js': 6800,
  'src/main/pm_cdp_lifecycle.js': 1601,
  'src/main/pm_embedded_scripts.js': 816,
  'src/main/pm_snapshot_helpers.js': 731,
  'src/main/index.js': 3600,
  'src/preload/extractor.cjs': 2065,
  'src/main/pm_cdp_input.js': 2031,
  'src/main/ws_server.js': 1812,
  'src/main/app_model_source.js': 1451,
  'src/main/ai_agent.js': 1266,
  'src/main/network_monitor.js': 1045,
  'src/main/system_shell.js': 1000,
  'src/main/group_panel.js': 940,
  'src/preload/ai_agent_ui.cjs': 860,
  'src/main/ai_agent_protocol.js': 855,
  'src/main/canvas_hook_source.js': 790,
  'src/main/axExtractor.js': 765,
  'src/main/pm_paint.js': 710,
  'src/preload/watcher.cjs': 660,
};

function walk(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (/\.(js|cjs|mjs)$/.test(ent.name)) out.push(full);
  }
}

function lineCount(file) {
  const s = fs.readFileSync(file, 'utf8');
  if (!s) return 0;
  return s.split('\n').length - (s.endsWith('\n') ? 1 : 0);
}

describe('src 文件规模预算', () => {
  const files = [];
  walk(path.join(ROOT, 'src'), files);
  const rels = files.map((f) => path.relative(ROOT, f).split(path.sep).join('/')).sort();

  it('所有 src 文件不超过各自预算（未登记文件默认 ≤ 800 行）', () => {
    const over = [];
    for (const rel of rels) {
      const cap = BUDGETS[rel] ?? NEW_FILE_DEFAULT;
      const lines = lineCount(path.join(ROOT, rel));
      if (lines > cap) over.push(`${rel}: ${lines} > ${cap}`);
    }
    expect(over).toEqual([]);
  });

  it('已登记的大文件预算不高于初始基线（只能收紧）', () => {
    const initial = {
      'src/main/page_manager.js': 8801,
      'src/main/index.js': 3600,
      'src/preload/extractor.cjs': 2065,
      'src/main/pm_cdp_input.js': 2031,
      'src/main/ws_server.js': 1812,
      'src/main/app_model_source.js': 1451,
      'src/main/ai_agent.js': 1266,
      'src/main/network_monitor.js': 1045,
      'src/main/system_shell.js': 1000,
      'src/main/group_panel.js': 940,
      'src/preload/ai_agent_ui.cjs': 860,
      'src/main/ai_agent_protocol.js': 855,
      'src/main/canvas_hook_source.js': 790,
      'src/main/axExtractor.js': 765,
      'src/main/pm_paint.js': 710,
      'src/preload/watcher.cjs': 660,
    };
    for (const [rel, cap] of Object.entries(BUDGETS)) {
      if (rel in initial) expect(cap, rel).toBeLessThanOrEqual(initial[rel]);
    }
  });
});
