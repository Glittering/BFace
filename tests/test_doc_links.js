// tests/test_doc_links.js — 文档入口覆盖与链接可达性（S7）。
// 纯 Node 读本地文件，不联网：
//   1) docs/README.md 必须覆盖 docs/**/*.md 全部文件，且状态字段合法；
//   2) README/README-CN/llms-install 与打包进 npm 的技能/示例文档不得残留相对路径，
//      指向本仓库的 GitHub 绝对 URL 必须对应本地真实存在的文件/目录；
//   3) docs/README.md 的本地链接必须可达；
//   4) package.json files 必须包含这些随包发布的文档。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile()) out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
  }
  return out;
}

function extractUrls(text) {
  const urls = [];
  for (const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let u = m[1].trim();
    if (u.startsWith('<') && u.includes('>')) u = u.slice(1, u.indexOf('>'));
    u = u.split(/\s+/)[0];
    if (u) urls.push(u);
  }
  for (const m of text.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) urls.push(m[1].trim());
  return urls;
}

const isExternal = (u) => /^(https?:|mailto:|data:|#)/i.test(u);

function repoPathFromGithubUrl(u) {
  let m = /^https:\/\/github\.com\/Glittering\/BFace\/(?:blob|tree|raw)\/main\/([^#?]+)/.exec(u);
  if (!m) m = /^https:\/\/raw\.githubusercontent\.com\/Glittering\/BFace\/main\/([^#?]+)/.exec(u);
  return m ? decodeURIComponent(m[1]).replace(/\/+$/, '') : null;
}

const PACKAGED_DOCS = [
  'llms-install.md',
  'examples/AGENT_INSTRUCTIONS.md',
  ...walk(path.join(ROOT, 'skills')).filter((f) => f.endsWith('.md')),
];

describe('S7 文档入口：docs/README.md 覆盖全部 docs md', () => {
  const allDocs = walk(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).sort();
  const index = read('docs/README.md');

  it('索引覆盖 docs/**/*.md 每一个文件（含本索引自身）', () => {
    const missing = allDocs.filter((f) => !index.includes(f));
    expect(missing).toEqual([]);
    expect(allDocs.length).toBeGreaterThan(100);
  });

  it('每行都带合法状态与核对日期，且五份当前权威文档被明确标注', () => {
    const rows = index.split('\n').filter((l) => /^\| \[docs\/[^\]]+\]\([^)]+\) \|/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(allDocs.length);
    for (const row of rows) {
      expect(row, row).toMatch(/\| (当前权威|参考|历史归档) \| \d{4}-\d{2}-\d{2} \|$/);
    }
    for (const name of ['docs/DEVELOPMENT.md', 'docs/STATUS.md', 'docs/BACKLOG.md', 'docs/SPEC.md', 'docs/TEST_SPEC.md']) {
      expect(index).toMatch(new RegExp(`\\[${name.replace(/[.]/g, '\\.')}\\]\\([^)]+\\) \\| [^|]+ \\| 当前权威 \\|`));
    }
  });

  it('docs/README.md 的本地链接全部指向存在的文件', () => {
    const dir = path.join(ROOT, 'docs');
    const broken = extractUrls(index)
      .filter((u) => !isExternal(u))
      .map((u) => u.split('#')[0].split('?')[0])
      .filter(Boolean)
      .filter((p) => !fs.existsSync(path.resolve(dir, p)));
    expect(broken).toEqual([]);
  });
});

describe('S7 npm 手册可达性：随包文档不留相对链接', () => {
  for (const file of ['README.md', 'README-CN.md', 'llms-install.md', ...PACKAGED_DOCS.slice(1)]) {
    it(`${file} 所有链接为绝对 URL/锚点，且 GitHub 链接目标存在`, () => {
      const urls = extractUrls(read(file));
      const relative = urls.filter((u) => !isExternal(u));
      expect(relative, `${file} 仍有相对链接`).toEqual([]);
      const broken = [];
      for (const u of urls) {
        const p = repoPathFromGithubUrl(u);
        if (p && !fs.existsSync(path.join(ROOT, p))) broken.push(`${u} -> ${p}`);
      }
      expect(broken).toEqual([]);
    });
  }

  it('README.md / README-CN.md 都链接到 docs/README.md 总索引', () => {
    for (const f of ['README.md', 'README-CN.md']) {
      expect(read(f)).toContain('https://github.com/Glittering/BFace/blob/main/docs/README.md');
    }
  });

  it('package.json files 包含随包发布的文档与示例', () => {
    const files = JSON.parse(read('package.json')).files || [];
    for (const need of ['skills', 'llms-install.md', 'examples/AGENT_INSTRUCTIONS.md', 'examples/mcp-config.json']) {
      expect(files).toContain(need);
    }
  });
});
