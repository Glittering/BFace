// tests/test_content_model.js — P3 R2 内容/对象模型契约（红测）
// @vitest-environment jsdom
//
// 不变量（PLAN-v2 I2）：每个可见文字/对象恰好属于一个节点——要么是控件的名字，
// 要么是内容块——不重复、不漏。文字归属不再由「可点容器」猜测。
import { describe, it, expect, beforeAll } from 'vitest';
import { pruneInteractiveTree } from '../src/shared/tree_observation_ops.js';

let extractTree;

function rectOf(el) {
  const w = Number(el.dataset && el.dataset.w != null ? el.dataset.w : 100);
  const h = Number(el.dataset && el.dataset.h != null ? el.dataset.h : 40);
  const x = Number(el.dataset && el.dataset.x != null ? el.dataset.x : 0);
  const y = Number(el.dataset && el.dataset.y != null ? el.dataset.y : 0);
  return { x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
}

beforeAll(async () => {
  Element.prototype.getBoundingClientRect = function () { return rectOf(this); };
  const mod = await import('../src/preload/extractor.cjs');
  const ns = mod.default || mod;
  extractTree = ns.extractTree;
});

function flatten(n, out = []) {
  if (!n) return out;
  out.push(n);
  (n.children || []).forEach((c) => flatten(c, out));
  return out;
}
function findById(tree, id) {
  return flatten(tree).find((n) => n.id === id) || null;
}
function labelsContaining(tree, s) {
  return flatten(tree).filter((n) => n !== tree && String(n.label || '').includes(s));
}

describe('内容/对象模型（P3 / R2）', () => {
  it('CM-01 单个文本叶子没有兄弟也进树：role=text 内容块，label 摘要 + value 全文 + get_value', () => {
    document.body.innerHTML = '<div id="tree-wrap"><span id="single-note">唯一说明</span></div>';
    const tree = extractTree();
    const note = findById(tree, 'single-note');
    expect(note, '没有兄弟的可见文本叶子必须成为内容块').toBeTruthy();
    expect(note).toMatchObject({
      role: 'text',
      label: '唯一说明',
      value: '唯一说明',
      actions: ['get_value'],
    });
    // 非语义包装壳不应凭空产生聚合节点
    expect(findById(tree, 'tree-wrap')).toBeNull();
  });

  it('CM-02 可点容器不再吞后代文字（B-02 文件管理侧栏项）', () => {
    document.body.innerHTML =
      '<div id="menu-list" style="cursor:pointer" data-w="240" data-h="200">' +
      '  <div id="child-a" style="cursor:pointer" data-w="220" data-h="36"><span id="item-a" style="cursor:pointer" data-w="200" data-h="24">系统管理</span></div>' +
      '  <div id="child-b" style="cursor:pointer" data-w="220" data-h="36"><span id="item-b" style="cursor:pointer" data-w="200" data-h="24">网络设置</span></div>' +
      '</div>';
    const tree = extractTree();
    expect(findById(tree, 'item-a')).toMatchObject({ role: 'text', label: '系统管理', value: '系统管理' });
    expect(findById(tree, 'item-b')).toMatchObject({ role: 'text', label: '网络设置', value: '网络设置' });
    // 不存在把多个分类名聚合在一条 label 里的 pointer 容器节点
    expect(labelsContaining(tree, '系统管理').some((n) => String(n.label).includes('网络设置'))).toBe(false);
    // 祖先链只有 pointer 信号、没有自身直接文字/语义的包装不产生空壳节点
    expect(findById(tree, 'menu-list')).toBeNull();
    expect(findById(tree, 'child-a')).toBeNull();
  });

  it('CM-03 应用卡片：文字区各自成内容块，按钮仍为按钮（B-03），卡片不聚合', () => {
    document.body.innerHTML =
      '<div id="app-card" style="cursor:pointer" data-w="320" data-h="96">' +
      '  <div class="left-info" style="cursor:pointer" data-w="220" data-h="96">' +
      '    <div id="app-name" style="cursor:pointer" data-w="200" data-h="24">Hermes</div>' +
      '    <div id="app-desc" style="cursor:pointer" data-w="200" data-h="20">AI 助手</div>' +
      '  </div>' +
      '  <button id="app-open">打开</button>' +
      '</div>';
    const tree = extractTree();
    expect(findById(tree, 'app-name')).toMatchObject({ role: 'text', label: 'Hermes', value: 'Hermes' });
    expect(findById(tree, 'app-desc')).toMatchObject({ role: 'text', label: 'AI 助手', value: 'AI 助手' });
    expect(findById(tree, 'app-open')).toMatchObject({ role: 'button', label: '打开' });
    expect(labelsContaining(tree, 'Hermes').some((n) => String(n.label).includes('AI 助手'))).toBe(false);
    expect(findById(tree, 'app-card')).toBeNull();
  });

  it('CM-04 混合内容：容器自身直接文字单独成块，绝不聚合子节点文字', () => {
    document.body.innerHTML =
      '<div id="mixed" style="cursor:pointer" data-w="400" data-h="300">整张卡片都能点' +
      '<a id="more" href="/more" style="cursor:pointer" data-w="80" data-h="20">详情</a></div>';
    const tree = extractTree();
    const mixed = findById(tree, 'mixed');
    expect(mixed, '自身直接文字必须有归属节点').toBeTruthy();
    expect(mixed.role).toBe('text');
    expect(mixed.label).toBe('整张卡片都能点');
    expect(mixed.value).toBe('整张卡片都能点');
    expect(mixed.label).not.toContain('详情');
    expect(mixed.actions).toContain('get_value');
    const more = findById(tree, 'more');
    expect(more).toMatchObject({ role: 'link', label: '详情' });
    expect((mixed.children || []).some((c) => c.id === 'more')).toBe(true);
  });

  it('CM-05 语义容器产出子节点后 label 只取自身/可访问名，不再聚合子树文字', () => {
    document.body.innerHTML =
      '<div id="dlg" role="dialog" aria-label="设置">' +
      '  <div id="t1">基本设置</div><div id="d1">修改设备名称</div>' +
      '  <button id="b1">保存</button>' +
      '</div>' +
      '<div id="grp" role="group">' +
      '  <div id="g1">alpha</div><div id="g2">beta</div><button id="gb">OK</button>' +
      '</div>';
    const tree = extractTree();
    const dlg = findById(tree, 'dlg');
    expect(dlg.label).toBe('设置');
    expect(dlg.label_kind).toBe('aria');
    expect(findById(tree, 't1')).toMatchObject({ role: 'text', label: '基本设置', value: '基本设置' });
    expect(findById(tree, 'd1')).toMatchObject({ role: 'text', label: '修改设备名称', value: '修改设备名称' });
    expect(findById(tree, 'b1')).toMatchObject({ role: 'button', label: '保存' });
    expect((dlg.children || []).length).toBe(3);

    const grp = findById(tree, 'grp');
    expect(grp.label).toBe('');
    expect(findById(tree, 'g1')).toMatchObject({ role: 'text', label: 'alpha' });
    expect(findById(tree, 'g2')).toMatchObject({ role: 'text', label: 'beta' });
    expect(findById(tree, 'gb')).toMatchObject({ role: 'button', label: 'OK' });
    expect((grp.children || []).length).toBe(3);
  });

  it('CM-06 长文本内容块：label 摘要 ≤60 留省略号，value 截断 ≤200 码点并带取全文线索', () => {
    const raw = 'E'.repeat(30) + '日志正文行' + 'F'.repeat(40) + 'G'.repeat(250);
    document.body.innerHTML = '<div id="long-leaf">' + raw + '</div>';
    const tree = extractTree();
    const block = findById(tree, 'long-leaf');
    expect(block).toBeTruthy();
    expect(block.role).toBe('text');
    expect(Array.from(block.label).length).toBeLessThanOrEqual(60);
    expect(block.label.endsWith('\u2026')).toBe(true);
    expect(block.label).toBe(raw.slice(0, 59) + '\u2026');
    expect(Array.from(block.value).length).toBe(200);
    expect(block.value).toBe(raw.slice(0, 200));
    expect(block.value_truncated).toBe(true);
    expect(block.value_full_length).toBe(Array.from(raw).length);
    expect(block.value_length_unit).toBe('unicode_code_point');
    expect(block.value_fetch_ref).toEqual({ action: 'get_value', target: 'long-leaf' });
    expect(block.actions).toEqual(['get_value']);
  });

  it('CM-07 无法控件的纯文本大子树折叠成一个内容块（表格/日志，B-04）', () => {
    let rows = '';
    for (let i = 0; i < 12; i++) {
      rows += '<tr><td>PID-' + i + '</td><td>进程名称' + i + '</td><td>状态运行中' + i + '</td></tr>';
    }
    document.body.innerHTML =
      '<table id="proctable"><thead><tr><th>进程号</th><th>名称</th><th>状态</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div id="logs">' + Array.from({ length: 20 }, (_, i) => '<div id="line-' + i + '">第' + i + '行 服务启动日志内容</div>').join('') + '</div>';
    const tree = extractTree();
    const flat = flatten(tree);
    const tableBlock = findById(tree, 'proctable');
    expect(tableBlock, '大表格必须作为内容块进树').toBeTruthy();
    expect(tableBlock.role).toBe('text');
    expect(tableBlock.actions).toEqual(['get_value']);
    expect(tableBlock.value).toContain('PID-0');
    expect(tableBlock.value).toContain('进程名称11');
    expect(tableBlock.children).toBeUndefined();
    expect(flat.some((n) => /^line-\d+$/.test(String(n.id)))).toBe(false);

    const logsBlock = findById(tree, 'logs');
    expect(logsBlock).toBeTruthy();
    expect(logsBlock.role).toBe('text');
    expect(logsBlock.actions).toEqual(['get_value']);
    expect(logsBlock.value_truncated).toBe(true);
    expect(logsBlock.value_fetch_ref).toEqual({ action: 'get_value', target: 'logs' });
    expect(logsBlock.value_full_length).toBeGreaterThan(200);
    expect(logsBlock.children).toBeUndefined();
    expect(flat.filter((n) => n.role === 'text' && String(n.value || '').includes('服务启动日志内容')).length).toBe(1);
  });

  it('CM-07b 大文本子树里只要有一个交互控件就不折叠成内容块，控件照常保留', () => {
    let rows = '';
    for (let i = 0; i < 12; i++) {
      rows += '<tr><td>超长描述文字填充内容' + i + '说明说明说明</td><td>另一列很长的文字内容' + i + '</td></tr>';
    }
    document.body.innerHTML =
      '<table id="actable">' + rows + '<tr><td>操作列</td><td><button id="actbtn">执行操作</button></td></tr></table>';
    const tree = extractTree();
    const btn = findById(tree, 'actbtn');
    expect(btn).toMatchObject({ role: 'button', label: '执行操作' });
    const folded = findById(tree, 'actable');
    expect(folded && folded.role === 'text' && folded.value !== undefined).toBe(false);
  });

  it('CM-08 内容块自带 get_value，默认 interactive 剪枝自然保留（B-04 不再被剪没）', () => {
    document.body.innerHTML =
      '<div id="static-panel"><div id="static-title">系统状态说明</div><div id="static-body">一切运行正常，无需操作。</div></div>';
    const tree = extractTree();
    const pruned = pruneInteractiveTree(tree);
    expect(pruned).toBeTruthy();
    const kept = flatten(pruned);
    expect(kept.some((n) => n.label === '系统状态说明' && n.role === 'text')).toBe(true);
    expect(kept.some((n) => n.label === '一切运行正常，无需操作。' && n.role === 'text')).toBe(true);
  });

  it('CM-09 无文字可归的纯图标手型控件仍作为对象保留；无名空手型壳不进树', () => {
    document.body.innerHTML =
      '<div id="icon-only" style="cursor:pointer" data-w="40" data-h="40"><svg width="16" height="16"></svg></div>' +
      '<div id="ghost-pointer" style="cursor:pointer" data-w="40" data-h="40"></div>';
    const tree = extractTree();
    const icon = findById(tree, 'icon-only');
    expect(icon, '纯图标按钮没有文字块可代它进入树，必须保留为对象').toBeTruthy();
    expect(icon.actions || []).toContain('click');
    expect(findById(tree, 'ghost-pointer')).toBeNull();
  });
});

describe('内容/对象模型回归（UGOS 复测）', () => {
  it('CM-10 结构化文字容器(td/p/h/li)内的嵌套 span 文字不能漏：每个文本块恰好一条', () => {
    document.body.innerHTML =
      '<table id="doctable"><tbody><tr id="row">' +
      '<td id="cell"><img id="docicon" alt=""><span id="name">new(3)</span><span id="suffix">.docx</span></td>' +
      '<td id="date">2026-12-31 15:59</td>' +
      '</tr></tbody></table>' +
      '<p id="para"><span id="lead">说明</span>正文</p>' +
      '<h2 id="head"><span id="ht">标题</span></h2>' +
      '<ul><li id="item"><span id="it">条目</span></li></ul>';
    const tree = extractTree();
    const flat = flatten(tree);
    const texts = flat.filter((n) => n !== tree);
    const hits = (needle) => texts.filter((n) => String(n.label || '').includes(needle) || String(n.value || '').includes(needle));
    for (const needle of ['new(3)', '.docx', '2026-12-31 15:59', '说明', '正文', '标题', '条目']) {
      expect(hits(needle).length, `文字「${needle}」必须在树中恰好出现一次`).toBe(1);
    }
  });

  it('CM-11 原子控件文字外包 span 且有图标子节点时 label 不能丢（新建/打开按钮）', () => {
    document.body.innerHTML =
      '<button id="newbtn"><span id="newlabel">新建</span><i id="newicon"></i></button>' +
      '<a id="openlink" href="#open"><span id="openlabel">打开</span><i id="openicon"></i></a>';
    const tree = extractTree();
    const flat = flatten(tree);
    const btn = findById(tree, 'newbtn');
    const link = findById(tree, 'openlink');
    expect(btn).toBeTruthy();
    expect(btn.label).toBe('新建');
    expect(link).toBeTruthy();
    expect(link.label).toBe('打开');
    const texts = flat.filter((n) => n !== tree);
    const hits = (needle) => texts.filter((n) => String(n.label || '').includes(needle) || String(n.value || '').includes(needle));
    expect(hits('新建').length, '新建只能出现一次').toBe(1);
    expect(hits('打开').length, '打开只能出现一次').toBe(1);
  });

  it('CM-12 淡入淡出轮播的 opacity:0 非活动页不进入语义树（影视描述遮挡）', () => {
    document.body.innerHTML =
      '<div id="poster" data-w="1200" data-h="532">' +
      '<div id="slide-a" class="swiper-slide swiper-slide-active" data-w="1200" data-h="532">' +
      '<span id="desc-a" style="pointer-events:auto">当前影片描述</span>' +
      '</div>' +
      '<div id="slide-b" class="swiper-slide" style="opacity:0" data-w="1200" data-h="532">' +
      '<span id="desc-b" style="pointer-events:none">隐藏影片描述</span>' +
      '</div>' +
      '<div id="ghost-wrap" style="opacity:0" data-w="200" data-h="80">' +
      '<button id="ghost-btn">幽灵按钮</button>' +
      '</div>' +
      '</div>';
    const tree = extractTree();
    expect(findById(tree, 'desc-a')).toBeTruthy();
    expect(findById(tree, 'desc-b'), 'opacity:0 的轮播隐藏页不能作为可点内容块').toBeNull();
    expect(findById(tree, 'ghost-btn'), '祖先 opacity:0 内的按钮不可见，不能进树').toBeNull();
  });
});
