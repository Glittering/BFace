// tests/test_tree_compact.js — S4 语义树紧凑读法（纯函数 + WS 参数透传）
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import WebSocket from 'ws';
import { compactTree, mergeFrameTrees } from '../src/shared/tree_observation_ops.js';
import { startWSServer } from '../src/main/ws_server.js';
import { makePageManager as makeStubPM } from './_page_manager_stub.js';

function sampleTree() {
  return {
    id: 'e:1', role: 'generic', label: '页面',
    states: ['visible'], bounds: { x: 0, y: 0, width: 800, height: 600 },
    attributes: { class: 'root', style: 'display:block' },
    children: [
      {
        id: 'e:2', role: 'button', label: '保存', actions: ['click'],
        states: ['visible', 'focused'], bounds: { x: 10, y: 20, width: 80, height: 30 },
        attributes: { id: 'save', 'data-x': '1' },
        value: '保存草稿', value_truncated: false,
        value_fetch_ref: { target: 'e:2', full: true },
        children: [],
      },
      {
        id: 'e:3', role: 'text', label: '状态',
        states: ['visible'],
        bounds: { x: 0, y: 60, width: 300, height: 20 },
        attributes: { 'data-long': 'x'.repeat(100) },
        value: 'ok',
        children: [],
      },
    ],
  };
}

describe('S4 compactTree 纯函数', () => {
  it('TC-1: 删除 attributes/states/bounds 且保留语义与操作必需字段（递归）', () => {
    const out = compactTree(sampleTree());
    expect(out).toEqual({
      id: 'e:1', role: 'generic', label: '页面',
      children: [
        {
          id: 'e:2', role: 'button', label: '保存', actions: ['click'],
          value: '保存草稿', value_truncated: false,
          value_fetch_ref: { target: 'e:2', full: true },
          children: [],
        },
        {
          id: 'e:3', role: 'text', label: '状态',
          value: 'ok', children: [],
        },
      ],
    });
    const walk = (n) => {
      expect(n).not.toHaveProperty('attributes');
      expect(n).not.toHaveProperty('states');
      expect(n).not.toHaveProperty('bounds');
      for (const c of n.children || []) walk(c);
    };
    walk(out);
  });

  it('TC-2: 不修改输入对象（不可变），输出节点为新对象', () => {
    const input = sampleTree();
    const snapshot = JSON.parse(JSON.stringify(input));
    const out = compactTree(input);
    expect(input).toEqual(snapshot);
    expect(out).not.toBe(input);
    expect(out.children[0]).not.toBe(input.children[0]);
    expect(input.children[0].states).toEqual(['visible', 'focused']);
    expect(input.children[0].bounds).toEqual({ x: 10, y: 20, width: 80, height: 30 });
  });

  it('TC-3: 缺失字段/空树/单节点边界', () => {
    expect(compactTree(null)).toBeNull();
    expect(compactTree(undefined)).toBeUndefined();
    const leaf = { id: 'e:9', role: 'button', label: 'Go', actions: ['click'] };
    expect(compactTree(leaf)).toEqual(leaf);
    expect(compactTree(leaf)).not.toBe(leaf);
    const withEmpty = { id: 'e:8', bounds: { x: 0, y: 0, width: 1, height: 1 }, children: [] };
    expect(compactTree(withEmpty)).toEqual({ id: 'e:8', children: [] });
    const noBounds = { id: 'e:7', role: 'text', children: [{ id: 'e:71', label: 'hi' }] };
    expect(compactTree(noBounds)).toEqual(noBounds);
  });

  it('TC-4: 跨 frame 合成树（mergeFrameTrees 产物）同样生效', () => {
    const main = {
      id: 'e:1', role: 'generic', states: ['visible'], bounds: { x: 0, y: 0, width: 800, height: 600 },
      attributes: { class: 'main' }, children: [],
    };
    const frames = [{
      key: 'f:1', label: '编辑器', src: 'https://frame.example/editor',
      tree: {
        id: 'fx:1', role: 'generic', states: ['visible'], bounds: { x: 0, y: 0, width: 400, height: 300 },
        attributes: { class: 'frame-root' },
        children: [
          { id: 'fx:2', role: 'button', label: '发布', actions: ['click'], states: ['visible'], bounds: { x: 1, y: 2, width: 30, height: 20 }, attributes: { id: 'pub' } },
        ],
      },
    }];
    const merged = mergeFrameTrees(main, frames);
    const snap = JSON.parse(JSON.stringify(merged));
    const out = compactTree(merged);
    expect(merged).toEqual(snap);
    const findNode = (n, id) => {
      if (!n) return null;
      if (n.id === id) return n;
      for (const c of n.children || []) {
        const hit = findNode(c, id);
        if (hit) return hit;
      }
      return null;
    };
    const gate = findNode(out, 'f:1');
    expect(gate).toMatchObject({
      id: 'f:1', role: 'Iframe', label: '编辑器', src: 'https://frame.example/editor',
    });
    const walk = (n) => {
      expect(n).not.toHaveProperty('attributes');
      expect(n).not.toHaveProperty('states');
      expect(n).not.toHaveProperty('bounds');
      for (const c of n.children || []) walk(c);
    };
    walk(out);
    const pub = findNode(gate, 'fx:2');
    expect(pub).toMatchObject({ id: 'fx:2', label: '发布', actions: ['click'] });
  });
});

describe('S4 WS ui.get_tree compact 透传', () => {
  let server;
  let client;
  let calls = [];
  let axCalls = [];
  const baseline = sampleTree();

  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = Date.now() + Math.random();
    const onMsg = (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id === id) {
        wsOff(onMsg);
        resolve(msg);
      }
    };
    const wsOff = (fn) => client.off('message', fn);
    client.on('message', onMsg);
    client.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    setTimeout(() => { wsOff(onMsg); reject(new Error('rpc timeout')); }, 4000);
  });

  beforeAll(async () => {
    const pm = makeStubPM({
      getTree: async (focused, tab, opts) => {
        calls.push({ focused, tab, opts });
        return { tree: JSON.parse(JSON.stringify(baseline)), context: {} };
      },
      getTreeViaAx: async (tab, opts) => {
        axCalls.push({ tab, opts });
        return { tree: JSON.parse(JSON.stringify(baseline)), context: {} };
      },
    });
    server = startWSServer(pm, 0);
    await server.ready;
    client = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${server.port}`);
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
    });
  });

  afterAll(() => {
    if (client) client.close();
    if (server) server.close();
  });

  it('TC-WS-1: ui.get_tree {compact:true} 将 compact 透传到 DOM/AX 读树入口', async () => {
    calls = [];
    axCalls = [];
    const r1 = await rpc('ui.get_tree', { tab: 7, compact: true });
    expect(r1.error).toBeUndefined();
    expect(calls[0].opts).toMatchObject({ compact: true });
    const r2 = await rpc('ui.get_tree', { tab: 7, compact: true, ax: true });
    expect(r2.error).toBeUndefined();
    expect(axCalls[0].opts).toMatchObject({ compact: true });
  });

  it('TC-WS-2: 不传 compact / compact:false 时输出与基线逐字节一致，不启用紧凑', async () => {
    calls = [];
    const baselineBytes = JSON.stringify({ tree: baseline, context: {} });
    const r1 = await rpc('ui.get_tree', { tab: 7 });
    expect(r1.error).toBeUndefined();
    expect(calls[0].opts.compact).not.toBe(true);
    expect(JSON.stringify(r1.result)).toBe(baselineBytes);
    calls = [];
    const r2 = await rpc('ui.get_tree', { tab: 7, compact: false });
    expect(r2.error).toBeUndefined();
    expect(calls[0].opts.compact).not.toBe(true);
    expect(JSON.stringify(r2.result)).toBe(baselineBytes);
  });
});
