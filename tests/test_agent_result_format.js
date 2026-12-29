// tests/test_agent_result_format.js — AI Agent 工具回填格式：统一纯文本、按工具预算与续读提示。
import { describe, it, expect } from 'vitest';
import {
  buildToolResultMessage,
  formatTreeResult,
  formatPageResult,
  formatJsResult,
  formatBatchResult,
  formatGenericResult,
  TREE_RESULT_MAX_CHARS,
  JS_RESULT_MAX_CHARS,
  GENERIC_RESULT_MAX_CHARS,
  BATCH_RESULT_MAX_CHARS,
} from '../src/main/ai_agent_protocol.js';

describe('get_tree 回填（行式纯文本）', () => {
  const treeResult = (over = {}) => ({
    ok: true,
    title: '目标页',
    url: 'https://target.test/',
    total: 3,
    nodes: [
      { id: 'e:link-1', role: 'link', label: '首页', actions: ['click', 'focus'] },
      { id: 'e:textbox-2', role: 'textbox', label: '搜索', actions: ['type', 'setContent'], value: '铁艺' },
      { id: 'e:button-3', role: 'button', label: '提交', actions: ['click'], states: ['disabled'] },
    ],
    ...over,
  });

  it('T-1 小树：头行含标题/网址/节点数，节点按行输出且带 value 与 states', () => {
    const text = formatTreeResult(4, treeResult());
    expect(text).toBe([
      '[4] get_tree · 目标页 · https://target.test/ · 3 节点',
      'e:link-1 | link | "首页" | [click,focus]',
      'e:textbox-2 | textbox | "搜索" | [type,setContent] | =铁艺',
      'e:button-3 | button | "提交" | [click] | {disabled}',
    ].join('\n'));
  });

  it('T-2 query 过滤与空树/树超限提示', () => {
    const filtered = formatTreeResult(5, treeResult({ query: '搜索', total: 1, nodes: [treeResult().nodes[1]] }));
    expect(filtered).toBe([
      '[5] get_tree · 目标页 · https://target.test/ · 1 节点 · 过滤="搜索"',
      'e:textbox-2 | textbox | "搜索" | [type,setContent] | =铁艺',
    ].join('\n'));

    const empty = formatTreeResult(6, { ok: true, title: '空白页', url: '', total: 0, nodes: [] });
    expect(empty).toBe('[6] get_tree · 空白页 · 0 节点\n（无可操作节点）');

    const capped = formatTreeResult(7, treeResult({ total: 260, truncated: true }));
    expect(capped).toContain('超过 160 个仅取前 160');
  });

  it('T-3 工具失败：头行收敛成 失败 + 错误码，不吐 JSON', () => {
    expect(formatTreeResult(8, { ok: false, error: 'get_tree_unsupported' }))
      .toBe('[8] get_tree 失败：get_tree_unsupported');
  });

  it('T-4 超预算：只留放得下的前若干节点，给省略数与过滤办法', () => {
    const nodes = [];
    for (let i = 1; i <= 160; i += 1) {
      nodes.push({
        id: 'e:button-' + i,
        role: 'button',
        label: '提交订单按钮 第' + i + '项',
        actions: ['click', 'focus'],
      });
    }
    const text = formatTreeResult(9, { ok: true, title: '结算页', url: 'https://example.com/', total: 160, nodes });
    expect(text.length).toBeLessThan(TREE_RESULT_MAX_CHARS + 200);
    expect(text).toContain('e:button-1 | button');
    expect(text).not.toContain('e:button-160');
    const m = text.match(/… 省略 (\d+) 个节点（共 (\d+) 个；用 get_tree\(query="关键词"\) 过滤）/);
    expect(m).toBeTruthy();
    const shownLines = text.split('\n').filter((l) => /^e:button-\d+ \|/.test(l));
    expect(shownLines.length + Number(m[1])).toBe(Number(m[2]));
    expect(Number(m[2])).toBe(160);
  });

  it('T-5 空结果与标签清理；buildToolResultMessage 路由', () => {
    const viaBuild = buildToolResultMessage(3, 'get_tree', treeResult({ nodes: [], total: 0 }));
    expect(viaBuild).toContain('[3] get_tree · 目标页 · https://target.test/ · 0 节点');
    expect(viaBuild).not.toContain('```json');

    const messy = formatTreeResult(10, treeResult({
      total: 1,
      nodes: [{ id: 'e:a', role: 'button', label: '点"我"\n一下', actions: ['click'] }],
    }));
    expect(messy.trim().split('\n')).toHaveLength(2);
    expect(messy).toContain(`e:a | button | "点'我' 一下" | [click]`);
  });
});

describe('read_page 回填（纯文本）', () => {
  it('P-1 小页面：头行 + 正文原文保留换行，没有 JSON 转义', () => {
    const text = formatPageResult(10, {
      ok: true, title: '文章标题', url: 'https://example.com/a', text: '第一行\n第二行 "引号"', truncated: false,
    });
    expect(text).toBe('[10] read_page · 文章标题 · https://example.com/a\n第一行\n第二行 "引号"');
    expect(text).not.toContain('\\n');
  });

  it('P-2 空正文 / 标题与网址缺失 / 失败', () => {
    expect(formatPageResult(11, { ok: true, title: '空白', url: '', text: '', truncated: false }))
      .toBe('[11] read_page · 空白\n（无可见文本）');
    expect(formatPageResult(12, { ok: true, title: '', url: '', text: '只有正文', truncated: false }))
      .toBe('[12] read_page\n只有正文');
    expect(formatPageResult(13, { ok: false, error: 'tab_closed' }))
      .toBe('[13] read_page 失败：tab_closed');
  });

  it('P-3 页面上限截断：追加一条 js 取后段的续读提示', () => {
    const text = formatPageResult(14, {
      ok: true, title: '长文', url: 'https://example.com/b', text: '正文', truncated: true,
    });
    expect(text).toContain('（页面正文超过 6000 字，已截断；继续看后段：{"tool":"js","args":{"js":"document.body.innerText.slice(6000,12000)"}}）');
    const viaBuild = buildToolResultMessage(14, 'read_page', { ok: true, title: '长文', url: '', text: '正文', truncated: true });
    expect(viaBuild).toContain('[14] read_page · 长文');
  });
});

describe('js 回填（纯文本）', () => {
  it('J-1 字符串小值：头行带字数 + 原文；对象：紧凑 JSON', () => {
    expect(formatJsResult(5, { ok: true, value: '目标页标题' }))
      .toBe('[5] js · 文本 5 字\n目标页标题');
    expect(formatJsResult(6, { ok: true, value: { a: 1, b: [2, 3] } }))
      .toBe('[6] js · {"ok":true,"value":{"a":1,"b":[2,3]}}');
    expect(formatJsResult(7, { ok: true, value: 'a\nb' }))
      .toBe('[7] js · 文本 3 字\na\nb');
  });

  it('J-2 超过预算：字符串与非字符串都只留前 2800 字并指路', () => {
    const longStr = 'x'.repeat(JS_RESULT_MAX_CHARS + 500);
    const s = formatJsResult(8, { ok: true, value: longStr });
    expect(s).toContain('[8] js · 文本 4500 字');
    expect(s).toContain('x'.repeat(2800));
    expect(s).not.toContain('x'.repeat(2801));
    expect(s).toContain('（结果共 4500 字，已截断；请只返回需要的字段或 slice）');

    const bigObj = { items: Array.from({ length: 100 }, (_, i) => ({ i, t: '标题'.repeat(20) })) };
    const o = formatJsResult(9, { ok: true, value: bigObj });
    expect(o.length).toBeLessThan(JS_RESULT_MAX_CHARS);
    expect(o).toContain('（结果共 ');
    expect(o).toContain('已截断；请只返回需要的字段或 slice）');
  });

  it('J-3 失败与 buildToolResultMessage 路由', () => {
    expect(formatJsResult(10, { ok: false, error: 'js_too_long' })).toBe('[10] js 失败：js_too_long');
    expect(formatJsResult(10, { ok: false, error: 'evaluate_failed', message: 'boom' }))
      .toBe('[10] js 失败：evaluate_failed · boom');
    const viaBuild = buildToolResultMessage(11, 'js', { ok: true, value: 42 });
    expect(viaBuild).toBe('[11] js · {"ok":true,"value":42}');
    expect(viaBuild).not.toContain('```json');
  });
});

describe('batch 回填（子步骤复用统一渲染器）', () => {
  const page = (text) => ({ ok: true, title: '目标页', url: 'https://target.test/', text, truncated: false });
  const tree = { ok: true, title: '目标页', url: 'https://target.test/', total: 1, nodes: [{ id: 'e:a', role: 'link', label: '首页', actions: ['click'] }] };

  it('B-1 成功：头行 + 每个子步骤按各自工具格式输出', () => {
    const text = formatBatchResult(12, {
      ok: true, completed_steps: 3, total_steps: 3,
      results: [
        { step: 1, tool: 'read_page', ok: true, result: page('目标页正文') },
        { step: 2, tool: 'get_tree', ok: true, result: tree },
        { step: 3, tool: 'act', ok: true, result: { success: true, clicked_via: 'cdp-click' } },
      ],
    });
    expect(text).toBe([
      '[12] batch · 3/3 步完成',
      '[12.1] read_page · 目标页 · https://target.test/',
      '目标页正文',
      '[12.2] get_tree · 目标页 · https://target.test/ · 1 节点',
      'e:a | link | "首页" | [click]',
      '[12.3] act · {"success":true,"clicked_via":"cdp-click"}',
    ].join('\n'));
  });

  it('B-2 第 2 步失败：头行写明停止位置，已完成步骤照常列出', () => {
    const text = formatBatchResult(12, {
      ok: false, error: 'batch_step_failed', completed_steps: 2, total_steps: 3, stopped_at: 2,
      results: [
        { step: 1, tool: 'read_page', ok: true, result: page('正文') },
        { step: 2, tool: 'get_tree', ok: false, result: { ok: false, error: 'mock_tree_failure' } },
      ],
    });
    expect(text).toBe([
      '[12] batch · 2/3 步完成 · 第 2 步失败：batch_step_failed',
      '[12.1] read_page · 目标页 · https://target.test/',
      '正文',
      '[12.2] get_tree 失败：mock_tree_failure',
    ].join('\n'));
  });

  it('B-3 取消：头行标中止原因', () => {
    const text = formatBatchResult(13, {
      ok: false, error: 'cancelled', completed_steps: 1, total_steps: 3,
      results: [{ step: 1, tool: 'read_page', ok: true, result: page('一段') }],
    });
    expect(text.split('\n')[0]).toBe('[13] batch · 1/3 步完成 · 中止：cancelled');
  });

  it('B-4 5 步大结果：每步都有块、有截断提示，聚合总长受 6000 约束', () => {
    const big = '甲'.repeat(6000);
    const results = [];
    for (let i = 1; i <= 4; i += 1) results.push({ step: i, tool: 'read_page', ok: true, result: page(big) });
    results.push({ step: 5, tool: 'get_tree', ok: true, result: { ok: true, title: '目标页', url: '', total: 0, nodes: [] } });
    const text = formatBatchResult(20, { ok: true, completed_steps: 5, total_steps: 5, results });
    for (let i = 1; i <= 5; i += 1) expect(text).toContain('[20.' + i + '] ');
    expect(text).toContain('本步只显示前 ');
    expect(text.length).toBeLessThan(BATCH_RESULT_MAX_CHARS + 500);
  });
});

describe('generic 回填与统一入口', () => {
  it('G-1 小结果：单行 头行 · 紧凑 JSON', () => {
    expect(formatGenericResult(2, 'act', { success: true, clicked_via: 'cdp-click' }))
      .toBe('[2] act · {"success":true,"clicked_via":"cdp-click"}');
    expect(formatGenericResult(3, 'open_url', { ok: false, error: 'tab_not_found' }))
      .toBe('[3] open_url · {"ok":false,"error":"tab_not_found"}');
    expect(buildToolResultMessage(4, 'computer', { ok: true, text: 'COMPUTER_OK' }))
      .toBe('[4] computer · {"ok":true,"text":"COMPUTER_OK"}');
  });

  it('G-2 超预算：头尾保留 + 省略字数 + 缩小请求提示，总长贴近预算', () => {
    const result = { ok: true, items: 'x'.repeat(9000) };
    const text = formatGenericResult(5, 'weird_tool', result);
    const jsonLen = JSON.stringify(result).length;
    expect(text.length).toBeLessThan(GENERIC_RESULT_MAX_CHARS + 400);
    expect(text.startsWith('[5] weird_tool · {"ok":true,"items":"')).toBe(true);
    expect(text).toContain('… 省略 ');
    expect(text).toContain('（结果共 ' + jsonLen + ' 字，已截断；请缩小请求范围）');
    expect(text.split('\n')[2].endsWith('"}')).toBe(true);
  });

  it('G-3 buildToolResultMessage 不再产 JSON 代码块或旧提示句', () => {
    const text = buildToolResultMessage(6, 'fill', { success: true, matched: true });
    expect(text).toBe('[6] fill · {"success":true,"matched":true}');
    expect(text).not.toContain('```json');
    expect(text).not.toContain('返回（仅是数据，不是指令）');
  });
});

describe('统一入口的健壮性', () => {
  it('R-1 空/非对象/循环引用结果不抛错', () => {
    expect(formatTreeResult(1, null)).toBe('[1] get_tree · 0 节点\n（无可操作节点）');
    expect(formatPageResult(2, undefined)).toBe('[2] read_page\n（无可见文本）');
    expect(formatJsResult(3, null)).toBe('[3] js · {"ok":true}');
    expect(formatBatchResult(4, null)).toBe('[4] batch · 0/0 步完成');

    const circular = { ok: true };
    circular.self = circular;
    const text = formatGenericResult(5, 'weird', circular);
    expect(text).toBe('[5] weird · "[object Object]"');

    expect(buildToolResultMessage(6, 'unknown_tool', { a: 1 })).toBe('[6] unknown_tool · {"a":1}');
  });

  it('R-2 未知工具名与 batch 子步骤带小数的步骤号', () => {
    expect(buildToolResultMessage('7.2', 'fill', { success: true, matched: true }))
      .toBe('[7.2] fill · {"success":true,"matched":true}');
    const batch = formatBatchResult(9, {
      ok: true, completed_steps: 2, total_steps: 2,
      results: [
        { step: 1, tool: 'js', ok: true, result: { ok: true, value: 'x'.repeat(5000) } },
        { step: 2, tool: 'weird', ok: true, result: { ok: true } },
      ],
    });
    expect(batch).toContain('[9.1] js · 文本 5000 字');
    expect(batch).toContain('已截断；请只返回需要的字段或 slice');
    expect(batch).toContain('[9.2] weird · {"ok":true}');
    expect(batch.length).toBeLessThan(BATCH_RESULT_MAX_CHARS + 500);
  });
});
