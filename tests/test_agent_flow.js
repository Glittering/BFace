// tests/test_agent_flow.js — 联合验收：真实工具执行 → 统一回填格式 → 续读指令真的可用。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, realpathSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildToolResultMessage,
  formatBatchResult,
} from '../src/main/ai_agent_protocol.js';
import { executeAgentTool, readAgentTree } from '../src/main/ai_agent_tools.js';
import { createAgentShellPool } from '../src/main/system_shell.js';

describe('AI Agent 工具链联合验收', () => {
  let root;
  let spool;
  const posix = process.platform !== 'win32';
  const q = (s) => '"' + String(s).replace(/"/g, '\\"') + '"';

  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'bface-flow-')));
    spool = path.join(root, '.spool');
    mkdirSync(spool);
    mkdirSync(path.join(root, 'proj'));
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('FLOW-1 shell：常驻池 cd 跨调用生效 → 大输出落盘 → 超预算 fail-closed 不暴露路径 → 拆小查询重查', async () => {
    if (!posix) return;
    const proj = path.join(root, 'proj');
    const pool = createAgentShellPool();
    try {

    const r1 = await executeAgentTool(null, null, {
      name: 'shell', args: { command: 'cd ' + q(proj) + ' && pwd' },
    }, { shellPool: pool, outputFile: path.join(spool, '1.out') });
    expect(r1.ok).toBe(true);
    expect(r1.exit_code).toBe(0);
    expect(r1.cwd).toBe(proj);
    const m1 = buildToolResultMessage(1, 'shell', r1);
    expect(m1).toBe('[1] shell · exit=0 · cwd=' + proj + '\n' + proj);

    const r2 = await executeAgentTool(null, null, {
      name: 'shell', args: { command: 'seq 1 2000' },
    }, { shellPool: pool, outputFile: path.join(spool, '2.out') });
    expect(r2.ok).toBe(true);
    expect(r2.lines).toBe(2000);
    expect(typeof r2.output_file).toBe('string');
    const m2 = buildToolResultMessage(2, 'shell', r2);
    expect(m2.startsWith('[2] shell · exit=0 · cwd=' + proj)).toBe(true);
    expect(m2).toContain('（输出超过回填预算：共 2000 行 / ');
    expect(m2).toContain('上限 4000 字，本次未返回正文');
    expect(m2).toContain('请缩小查询范围或加过滤后重跑');
    expect(m2).not.toContain('\n1\n');
    expect(m2).not.toContain('\n1000\n');
    expect(m2).not.toContain('… 省略 ');
    expect(m2).not.toContain('完整：');
    expect(m2).not.toContain('继续看：');
    expect(m2).not.toContain(r2.output_file);
    expect(m2.length).toBeLessThan(500);

    const r3 = await executeAgentTool(null, null, {
      name: 'shell', args: { command: 'seq 100 159', shell: 'dev' },
    }, { shellPool: pool, outputFile: path.join(spool, '3.out') });
    expect(r3.exit_code).toBe(0);
    const lines = r3.stdout.trim().split('\n');
    expect(lines.length).toBe(60);
    expect(lines[0]).toBe('100');
    const m3 = buildToolResultMessage(3, 'shell', r3);
    expect(m3.startsWith('[3] shell[dev] · exit=0 · cwd=' + os.homedir())).toBe(true);
    expect(m3).toContain(lines[0] + '\n');
    expect(m3).toContain(lines[lines.length - 1]);
    } finally {
      pool.dispose();
    }
  }, 30000);

  it('FLOW-2 浏览器工具：真实 readAgentTree→行式回填、js 大值截断、batch 混合聚合', async () => {
    const tree = await readAgentTree({
      getTree: async () => ({
        tree: {
          id: 'root', role: 'document', states: ['visible'],
          children: [
            { id: 'e:link-1', role: 'link', label: '首页', actions: ['click'], states: ['visible'] },
            { id: 'e:text-1', role: 'textbox', label: '搜索', value: '铁艺', actions: ['type', 'setContent'], states: ['visible'] },
            { id: 'e:hidden', role: 'button', label: '隐藏', actions: ['click'], states: ['screen_reader_only'] },
          ],
        },
        context: { title: '测试页', url: 'https://t.test/' },
      }),
    }, 1, {});
    const treeMsg = buildToolResultMessage(4, 'get_tree', tree);
    expect(treeMsg).toBe([
      '[4] get_tree · 测试页 · https://t.test/ · 2 节点',
      'e:link-1 | link | "首页" | [click]',
      'e:text-1 | textbox | "搜索" | [type,setContent] | =铁艺',
    ].join('\n'));

    const jsRes = await executeAgentTool({
      evaluate: async () => Array.from({ length: 300 }, (_, i) => ({ i, label: '项目'.repeat(10) })),
    }, 1, { name: 'evaluate', args: { js: 'window.__data' } });
    const jsMsg = buildToolResultMessage(5, 'js', jsRes);
    expect(jsMsg.startsWith('[5] js · ')).toBe(true);
    expect(jsMsg).toContain('已截断；请只返回需要的字段或 slice');
    expect(jsMsg.length).toBeLessThan(4200);

    const batchMsg = formatBatchResult(6, {
      ok: true, completed_steps: 3, total_steps: 3,
      results: [
        { step: 1, tool: 'get_tree', ok: true, result: tree },
        { step: 2, tool: 'read_page', ok: true, result: { ok: true, title: '测试页', url: 'https://t.test/', text: '正文第一行\n正文第二行', truncated: false } },
        { step: 3, tool: 'act', ok: true, result: { success: true, clicked_via: 'cdp-click' } },
      ],
    });
    expect(batchMsg).toContain('[6] batch · 3/3 步完成');
    expect(batchMsg).toContain('[6.1] get_tree · 测试页 · https://t.test/ · 2 节点');
    expect(batchMsg).toContain('e:link-1 | link | "首页" | [click]');
    expect(batchMsg).toContain('[6.2] read_page · 测试页 · https://t.test/\n正文第一行\n正文第二行');
    expect(batchMsg).toContain('[6.3] act · {"success":true,"clicked_via":"cdp-click"}');
    expect(batchMsg.length).toBeLessThan(6500);
  });
});
