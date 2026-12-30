// shared/output_pipe_guard.cjs — stdout/stderr broken-pipe guard.
//
// When BFace is started from a terminal / npx / child process whose parent exits
// and closes the stderr pipe, subsequent console.* writes emit `error` (EPIPE)
// on process.stderr/process.stdout. Without stream error listeners that event
// becomes uncaughtException; the fatal handler then logs to stderr again, which
// emits EPIPE again -> infinite fatal loop, error-banner spam and 100% CPU.
//
// The guard treats diagnostic stream errors as non-fatal: attach once to each
// stream, swallow stream errors, and expose the broken state for callers.

const BROKEN_CODES = new Set(['EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END']);

function isBrokenPipeError(err) {
  if (!err) return false;
  if (BROKEN_CODES.has(String(err.code || ''))) return true;
  return /EPIPE|broken pipe/i.test(String(err.message || ''));
}

function guardStream(stream, onBroken) {
  if (!stream || typeof stream.on !== 'function' || stream.__bfacePipeGuarded) return false;
  try {
    Object.defineProperty(stream, '__bfacePipeGuarded', {
      value: true, enumerable: false, configurable: true,
    });
  } catch (_) {
    stream.__bfacePipeGuarded = true;
  }
  stream.on('error', (err) => {
    // Never let diagnostic-output failure throw from an error listener.
    if (typeof onBroken === 'function') {
      try { onBroken(err); } catch (_) {}
    }
  });
  return true;
}

function installOutputPipeGuards(options) {
  const opts = options || {};
  const state = { broken: false, errors: 0, lastCode: null };
  const onBroken = (err) => {
    state.broken = true;
    state.errors += 1;
    state.lastCode = (err && (err.code || err.message)) || null;
    if (typeof opts.onError === 'function') opts.onError(err);
  };
  const stdout = Object.prototype.hasOwnProperty.call(opts, 'stdout') ? opts.stdout : process.stdout;
  const stderr = Object.prototype.hasOwnProperty.call(opts, 'stderr') ? opts.stderr : process.stderr;
  guardStream(stdout, onBroken);
  guardStream(stderr, onBroken);
  return state;
}

module.exports = { installOutputPipeGuards, guardStream, isBrokenPipeError };
