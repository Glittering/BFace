// tests/test_captcha_scan.js — P4 R4 验证码误报与正证据（B-06）红测
// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';

let scanCaptcha;

function rectOf(el) {
  const raw = el.dataset && el.dataset.rect;
  if (raw) {
    const [x, y, width, height] = raw.split(',').map(Number);
    return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height };
  }
  const w = Number(el.dataset && el.dataset.w != null ? el.dataset.w : 0);
  const h = Number(el.dataset && el.dataset.h != null ? el.dataset.h : 0);
  return { x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h };
}

beforeAll(async () => {
  Element.prototype.getBoundingClientRect = function () { return rectOf(this); };
  const mod = await import('../src/preload/watcher.cjs');
  const ns = mod.default || mod;
  scanCaptcha = ns.scanCaptcha;
});

describe('scanCaptcha 正证据（P4 / B-06）', () => {
  it('CAP-01 桌面式拖拽区域（.click-region.drag-region）不再误报', () => {
    document.body.innerHTML =
      '<div class="click-region drag-region" data-rect="0,0,1920,1080">' +
      '  <div class="slice-panel" data-rect="100,100,200,100"></div>' +
      '  <div class="drag-handle" data-rect="50,50,40,40"></div>' +
      '</div>';
    expect(scanCaptcha()).toEqual([]);
  });

  it('CAP-02 只有 slider/verify 泛词、没有正证据的元素不报', () => {
    document.body.innerHTML =
      '<div class="slider" data-rect="0,0,300,20">音量</div>' +
      '<div class="verify-panel" data-rect="0,30,300,80">安全设置</div>' +
      '<div class="slide-image" data-rect="0,120,300,200">轮播图</div>';
    expect(scanCaptcha()).toEqual([]);
  });

  it('CAP-03 显式验证码节点必须真实可见有面积：display:none / 0×0 不报', () => {
    document.body.innerHTML =
      '<div class="captcha-box" style="display:none" data-rect="0,0,320,180"></div>' +
      '<div class="geetest_panel" data-rect="0,0,0,0"></div>' +
      '<div class="yidun_slider" style="visibility:hidden" data-rect="0,0,320,50"></div>';
    expect(scanCaptcha()).toEqual([]);
  });

  it('CAP-04 真实滑块验证码夹具：一个逻辑挑战只报 1 条（厂商根，不含嵌套画布重复）', () => {
    document.body.innerHTML =
      '<div class="captcha-box" data-rect="10,10,320,220">' +
      '  <div class="captcha-bg"><canvas data-rect="20,20,300,150"></canvas></div>' +
      '  <div class="slider-track" data-rect="20,180,300,32"><div class="slider-handle" role="slider" data-rect="20,180,40,32"></div></div>' +
      '</div>';
    const hits = scanCaptcha();
    expect(hits.length).toBe(1);
    expect(hits[0].bounds).toMatchObject({ x: 10, y: 10, width: 320, height: 220 });
    expect(String(hits[0].cls || '')).toContain('captcha-box');
  });

  it('CAP-05 无厂商类名但结构完整（可见画布/拼图 + 可见 role=slider 把手）→ 1 条', () => {
    document.body.innerHTML =
      '<div class="challenge-wrap" data-rect="0,0,320,220">' +
      '  <canvas data-rect="20,20,280,140"></canvas>' +
      '  <div role="slider" data-rect="20,180,280,32" aria-label="拖动滑块"></div>' +
      '</div>';
    const hits = scanCaptcha();
    expect(hits.length).toBe(1);
    expect(hits[0].bounds).toMatchObject({ x: 0, y: 0, width: 320, height: 220 });
  });

  it('CAP-06 只有角色 slider 没有挑战图/画布（普通滑块控件，如音量/进度）不误报', () => {
    document.body.innerHTML =
      '<div class="player" data-rect="0,0,400,60">' +
      '  <input type="range" role="slider" data-rect="100,10,200,30" aria-label="进度">' +
      '</div>';
    expect(scanCaptcha()).toEqual([]);
  });

  it('CAP-07 显式验证码图片 alt 正证据：可见报 1 条，隐藏不报', () => {
    document.body.innerHTML =
      '<img alt="验证码" src="captcha.png" data-rect="20,20,120,40">' +
      '<img alt="验证码" src="hidden.png" style="display:none" data-rect="20,80,120,40">';
    const hits = scanCaptcha();
    expect(hits.length).toBe(1);
    expect(hits[0].tag).toBe('IMG');
  });
});
