// shared/download_notice.cjs — 下载开始/完成通知的纯逻辑（主进程与单测共用）。
//
// 浏览器下载必须让人当场知道两件事：开始下载了、下载完成了。只在完成时弹一条
// 容易让大文件下载期间看起来毫无反应；进度事件很多，又要按下载 id 去重，避免
// 同一个任务反复弹「开始下载」。这里不碰 Electron，只产出通知文案与去重结果。
'use strict';

function humanFileSize(n) {
  const v0 = Number(n);
  if (!Number.isFinite(v0) || v0 <= 0) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = v0, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return (i === 0 ? Math.round(v) : (v >= 100 ? v.toFixed(0) : v.toFixed(1))) + u[i];
}

function downloadFolderLabel(dir) {
  let folder = '';
  try {
    const p = require('node:path');
    folder = p.basename(String(dir || ''));
  } catch (_) { folder = ''; }
  if (!folder || /^(downloads?|下载)$/i.test(folder)) return '下载';
  return folder;
}

function downloadName(dl) {
  return String(dl && dl.filename || '文件');
}

/** 下载一开始就发；此时文件尚未落盘，不提供可点击的 path。 */
function formatDownloadStartNotice(dl, dir) {
  return {
    kind: 'download',
    title: '开始下载',
    desc: downloadName(dl) + ' · 正在保存到「' + downloadFolderLabel(dir) + '」',
    path: '',
  };
}

/** 下载完成后发；点通知在文件夹中定位文件。 */
function formatDownloadCompleteNotice(dl, dir) {
  const size = humanFileSize(dl && dl.total_bytes);
  return {
    kind: 'download',
    title: '下载完成',
    desc: downloadName(dl) + (size ? ' · ' + size : '') + ' · 已保存到「' + downloadFolderLabel(dir) + '」',
    path: String(dl && dl.path || ''),
  };
}

class DownloadNoticeTracker {
  constructor(max = 500) {
    this._max = max;
    this._started = new Set();
    this._completed = new Set();
  }

  _remember(set, id) {
    set.add(id);
    if (set.size > this._max) set.delete(set.values().next().value);
  }

  /** 进度事件可以很多次；每个 id 的开始与完成各只返回一次通知。 */
  next(dl, dir) {
    if (!dl || !dl.id) return null;
    const id = String(dl.id);
    if (dl.state === 'progressing' && !this._started.has(id)) {
      this._remember(this._started, id);
      return formatDownloadStartNotice(dl, dir);
    }
    if (dl.state === 'completed' && !this._completed.has(id)) {
      this._remember(this._completed, id);
      return formatDownloadCompleteNotice(dl, dir);
    }
    return null;
  }
}

module.exports = {
  humanFileSize,
  downloadFolderLabel,
  formatDownloadStartNotice,
  formatDownloadCompleteNotice,
  DownloadNoticeTracker,
};
