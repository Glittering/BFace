// tests/test_output_pipe_guard.js — broken stdout/stderr pipes must never become a fatal loop.
import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import guard from '../src/shared/output_pipe_guard.cjs';

const { installOutputPipeGuards, guardStream, isBrokenPipeError } = guard;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('output pipe guard', () => {
  it('recognizes EPIPE and closed-stream errors', () => {
    expect(isBrokenPipeError({ code: 'EPIPE' })).toBe(true);
    expect(isBrokenPipeError(new Error('write EPIPE'))).toBe(true);
    expect(isBrokenPipeError({ code: 'ERR_STREAM_DESTROYED' })).toBe(true);
    expect(isBrokenPipeError(new Error('other'))).toBe(false);
    expect(isBrokenPipeError(null)).toBe(false);
  });

  it('attaches one error listener per stream and records broken state', () => {
    const stream = new EventEmitter();
    const state = installOutputPipeGuards({ stdout: stream, stderr: stream });
    expect(stream.listenerCount('error')).toBe(1);
    expect(guardStream(stream)).toBe(false);
    expect(stream.listenerCount('error')).toBe(1);
    const err = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    // With a listener, emitting 'error' does not throw (without one it throws).
    expect(() => stream.emit('error', err)).not.toThrow();
    expect(state.broken).toBe(true);
    expect(state.errors).toBe(1);
    expect(state.lastCode).toBe('EPIPE');
  });

  it('does not throw from a broken onError hook', () => {
    const stream = new EventEmitter();
    const state = installOutputPipeGuards({
      stdout: stream,
      stderr: null,
      onError: () => { throw new Error('listener failure'); },
    });
    expect(() => stream.emit('error', { code: 'EPIPE' })).not.toThrow();
    expect(state.broken).toBe(true);
  });

  it('main entry installs the guard early and skips EPIPE in uncaughtException', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/main/index.js'), 'utf8');
    const installAt = src.indexOf('outputPipeGuard.installOutputPipeGuards()');
    const fatalAt = src.indexOf("process.on('uncaughtException'");
    expect(installAt).toBeGreaterThan(0);
    expect(fatalAt).toBeGreaterThan(installAt);
    expect(src).toContain('if (outputPipeGuard.isBrokenPipeError(e)) return;');
  });
});
