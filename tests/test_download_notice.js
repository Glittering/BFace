import { describe, it, expect } from 'vitest';
import noticeUtil from '../src/shared/download_notice.cjs';

const { humanFileSize, downloadFolderLabel, formatDownloadStartNotice, formatDownloadCompleteNotice, DownloadNoticeTracker } = noticeUtil;

describe('下载开始/完成通知', () => {
  it('开始通知在下载刚进入 progressing 时给出，带文件名与保存目录', () => {
    const n = formatDownloadStartNotice({ id: 'dl-1', filename: 'firmware.bin' }, '/Users/me/Downloads');
    expect(n).toMatchObject({ title: '开始下载', path: '' });
    expect(n.desc).toContain('firmware.bin');
    expect(n.desc).toContain('下载');
  });

  it('完成通知带大小与绝对路径，便于点击后定位文件', () => {
    const n = formatDownloadCompleteNotice({
      id: 'dl-1', filename: 'firmware.bin', total_bytes: 2 * 1024 * 1024,
      path: '/Users/me/Downloads/firmware.bin',
    }, '/Users/me/Downloads');
    expect(n.title).toBe('下载完成');
    expect(n.desc).toContain('2.0MB');
    expect(n.path).toBe('/Users/me/Downloads/firmware.bin');
  });

  it('自定义下载目录保留目录名，默认 Downloads 显示为「下载」', () => {
    expect(downloadFolderLabel('/Volumes/USB/installers')).toBe('installers');
    expect(downloadFolderLabel('/Users/me/Downloads')).toBe('下载');
    expect(downloadFolderLabel('')).toBe('下载');
    expect(humanFileSize(512)).toBe('512B');
    expect(humanFileSize(0)).toBe('');
  });

  it('同一任务多次进度更新只发一次开始、一次完成；新任务重新提醒', () => {
    const tracker = new DownloadNoticeTracker();
    const base = { id: 'dl-9', filename: 'a.zip', total_bytes: 100, path: '/Users/me/Downloads/a.zip' };
    expect(tracker.next({ ...base, state: 'progressing' }, '/Users/me/Downloads').title).toBe('开始下载');
    expect(tracker.next({ ...base, state: 'progressing', received_bytes: 40 }, '/Users/me/Downloads')).toBeNull();
    expect(tracker.next({ ...base, state: 'completed' }, '/Users/me/Downloads').title).toBe('下载完成');
    expect(tracker.next({ ...base, state: 'completed' }, '/Users/me/Downloads')).toBeNull();
    expect(tracker.next({ ...base, id: 'dl-10', state: 'progressing' }, '/Users/me/Downloads').title).toBe('开始下载');
  });

  it('历史回放缺少 id 时安静忽略', () => {
    const tracker = new DownloadNoticeTracker();
    expect(tracker.next(null, '/tmp')).toBeNull();
    expect(tracker.next({ state: 'completed' }, '/tmp')).toBeNull();
  });
});
