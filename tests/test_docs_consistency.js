// tests/test_docs_consistency.js — 文档事实与代码一致性的守门测试（纯 Node，读本地文件，不联网）。
// 2026-12-30 新增：防止 README/SPEC/DEVELOPMENT 再次漂移（工具数、Node engines、过期说法、本地链接、引擎版本）。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function toolNames() {
  const src = read('src/main/mcp_tools.js');
  const names = [...src.matchAll(/\bname:\s*['"](browse_[a-z0-9_]+)['"]/g)].map((m) => m[1]);
  return [...new Set(names)];
}

function versionFromEngines(range) {
  const m = /^>=\s*(\d+\.\d+\.\d+)$/.exec(String(range).trim());
  return m ? m[1] : null;
}

function nodeRequirements(text) {
  return [...String(text).replace(/\*\*/g, '').matchAll(/Node(?:\.js)?\s*≥\s*(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
}

function localMarkdownLinks(fileRel) {
  const text = read(fileRel);
  const dir = path.dirname(path.join(ROOT, fileRel));
  const out = [];
  for (const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = m[1].trim();
    if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
    target = target.split(/\s+/)[0]; // strip optional title
    if (/^(https?:|mailto:|#|data:)/i.test(target)) continue;
    const clean = target.split('#')[0].split('?')[0];
    if (!clean || clean.startsWith('/')) continue;
    out.push({ target, full: path.resolve(dir, clean) });
  }
  return out;
}

describe('文档一致性：MCP 工具数', () => {
  it('mcp_tools.js 实际工具名唯一且数量 > 0', () => {
    const names = toolNames();
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBe(new Set(names).size);
  });

  it('README-CN 的工具总数与 mcp_tools.js 一致', () => {
    const n = toolNames().length;
    const text = read('README-CN.md');
    expect(text).toContain(`共 ${n} 个`);
    expect(text).toContain(`## ${n} 个 MCP 工具`);
    for (const m of text.matchAll(/(\d+)\s*个 MCP 工具/g)) {
      expect(Number(m[1]), `README-CN 出现 ${m[0]}`).toBe(n);
    }
  });

  it('README.md 的工具总数与 mcp_tools.js 一致', () => {
    const n = toolNames().length;
    const text = read('README.md');
    expect(text).toContain(`(${n} \`browse_*\` tools)`);
    expect(text).toContain(`(${n} tools in total)`);
    expect(text).toMatch(new RegExp(`There are ${n} —`));
    for (const m of text.matchAll(/\((\d+) tools in total\)/g)) {
      expect(Number(m[1]), `README 出现 ${m[0]}`).toBe(n);
    }
  });
});

describe('文档一致性：禁止过期说法', () => {
  it('README / README-CN 不再声称内核落后或 CI 只在 macOS', () => {
    const en = read('README.md');
    const cn = read('README-CN.md');
    expect(en).not.toMatch(/26 majors behind/i);
    expect(en).not.toMatch(/CI runs unit tests on macOS only/i);
    expect(cn).not.toMatch(/内核落后 26 个大版本/);
    expect(cn).not.toMatch(/CI 目前只在 macOS/);
  });

  it('SPEC 不再保留旧定位、旧基线或当前实现的 BrowserView 描述', () => {
    const spec = read('docs/SPEC.md');
    expect(spec).not.toMatch(/不截图、不做 OCR/);
    expect(spec).not.toMatch(/还没重测/);
    expect(spec).not.toMatch(/v2\.5\.1 基线/);
    expect(spec).not.toMatch(/100 文件 \/ 1324 条/);
    expect(spec).not.toMatch(/27 套件 \/ 831 断言/);
    expect(spec).not.toMatch(/PageManager ──► BrowserView/);
    expect(spec).not.toMatch(/BrowserView 必须 `sandbox:false`/);
    expect(spec).toContain('WebContentsView（每标签一个）');
    expect(spec).toContain('WebContentsView 必须 `sandbox:false`');
    expect(spec).toContain('最近实测：');
    expect(spec).toContain('npx vitest run');
  });

  it('README / README-CN / SPEC 的 CI 描述基于 Ubuntu runner', () => {
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toContain('ubuntu-latest');
    expect(ci).toContain('node-version: 22');
    expect(read('README.md')).toMatch(/Ubuntu \(xvfb\)/);
    expect(read('README-CN.md')).toMatch(/Ubuntu runner/);
  });
});

describe('文档一致性：Node engines 与引擎版本', () => {
  it('package.json 与 package-lock 根 engines 一致（>=22.12.0）', () => {
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    expect(pkg.engines?.node).toBe('>=22.12.0');
    expect(lock.packages?.['']?.engines?.node).toBe(pkg.engines.node);
    expect(versionFromEngines(pkg.engines.node)).toBe('22.12.0');
  });

  it('README / README-CN / llms-install 的 Node 要求与 package.json 一致', () => {
    const pkg = JSON.parse(read('package.json'));
    const expected = versionFromEngines(pkg.engines.node);
    for (const file of ['README.md', 'README-CN.md', 'llms-install.md', 'docs/DEVELOPMENT.md']) {
      const reqs = nodeRequirements(read(file));
      expect(reqs.length, `${file} 缺少 Node ≥ ${expected} 表述`).toBeGreaterThan(0);
      for (const v of reqs) expect(v, `${file} 的 Node 要求过期`).toBe(expected);
    }
  });

  it('README / README-CN / SPEC 的 Electron/Chromium 版本一致且与 package.json 主版本一致', () => {
    const pkg = JSON.parse(read('package.json'));
    const major = /^\D*(\d+)/.exec(pkg.dependencies.electron)?.[1];
    expect(major).toBe('45');
    expect(read('README.md')).toContain(`Electron ${major} (Chromium 156)`);
    expect(read('README-CN.md')).toContain(`Electron ${major}（Chromium 156）`);
    expect(read('docs/SPEC.md')).toContain(`Electron ${major}（Chromium 156）`);
  });
});

describe('文档一致性：本地链接', () => {
  for (const file of ['README.md', 'README-CN.md', 'docs/SPEC.md', 'docs/DEVELOPMENT.md']) {
    it(`${file} 的本地 Markdown 链接都指向存在的文件/目录`, () => {
      const links = localMarkdownLinks(file);
      // README / README-CN 打包到 npm 后相对路径会指向 npm 页面不存在的路径，
      // 已统一改绝对 GitHub URL（由 tests/test_doc_links.js 校验目标存在）；这里不再要求本地链接。
      if (file === 'docs/DEVELOPMENT.md') expect(links.length, `${file} 应包含本地链接`).toBeGreaterThan(0);
      if (file === 'README.md' || file === 'README-CN.md') expect(links, `${file} 不应再有本地相对链接`).toEqual([]);
      const broken = links.filter((l) => !fs.existsSync(l.full));
      expect(broken.map((b) => `${b.target} -> ${b.full}`)).toEqual([]);
    });
  }
});

describe('文档一致性：skills/examples 无过期版本/工具数说法', () => {
  it('skills/bface 与 examples/AGENT_INSTRUCTIONS.md 不包含已废弃的 Node/内核描述', () => {
    const files = [
      'skills/bface/SKILL.md',
      ...fs.readdirSync(path.join(ROOT, 'skills/bface/references')).map((f) => `skills/bface/references/${f}`),
      'examples/AGENT_INSTRUCTIONS.md',
    ];
    for (const f of files) {
      const text = read(f);
      expect(text, f).not.toMatch(/Node(?:\.js)?\s*(?:≥|>=)\s*18/);
      expect(text, f).not.toMatch(/Chrome\/130|内核落后|26 majors behind/);
    }
  });
});
