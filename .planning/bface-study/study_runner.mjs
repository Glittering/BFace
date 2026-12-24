// Watch the bface study tab and help the user complete the 20-hour course plan.
// It only clicks the page's own buttons / follows its own links; it never edits progress.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './bfws.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const TAB = 8;
const LIST_URL = 'https://px.chinabett.com/PrjStudent?prjId=f826659f8b6b4fd3aac5b515010fe144&memberType=0&wgId=285fea59fec2437899eab515013d8b3b';
const TARGETS = [1, 13, 15, 17, 21, 26, 28];
const STATE_PATH = path.join(DIR, 'runner-state.json');
const LOG_PATH = path.join(DIR, 'runner.log');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function nowIso() { return new Date().toISOString(); }
function log(msg) {
  const line = `[${nowIso()}] ${msg}`;
  try { fs.appendFileSync(LOG_PATH, line + '\n'); } catch {}
  console.log(line.replace(/\n/g, ' '));
}

let state;
if (fs.existsSync(STATE_PATH)) {
  state = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
} else {
  state = { startedAt: nowIso(), status: 'running', targets: TARGETS, done: [], current: 1, lastEvent: null };
}
if (state.status === 'finished') { log('already finished per state file'); process.exit(0); }
state.targets = TARGETS;

// Map courseId (the 3rd gpuiBeginCourse argument) to the 1-based list index.
const courses = JSON.parse(fs.readFileSync(path.join(DIR, 'courses_scrape.json'), 'utf8')).rows;
const courseById = new Map();
for (const row of courses) {
  const m = /gpuiBeginCourse\('([^']*)','([^']*)','([^']*)'/.exec(row.onclick || '');
  row.idx = Number(row.idx);
  row.courseId = m ? m[3] : null;
  courseById.set(row.courseId, row);
}
function saveState() {
  fs.writeFileSync(STATE_PATH, JSON.stringify({ ...state, updatedAt: nowIso() }, null, 2));
}

const isVisible = `(e)=>!!e&&e.getClientRects().length>0`;
const SNAP = `(() => {
  const vis = ${isVisible};
  const get = id => { const e=document.getElementById(id); return e ? e.value : ''; };
  const v = document.querySelector('video');
  const proof = document.getElementById('divProof');
  const layers = [...document.querySelectorAll('.layui-layer')].filter(vis).map(l => ({
    cls: l.className,
    text: (l.innerText || '').replace(/\\s+/g, ' ').slice(0, 300),
    buttons: [...l.querySelectorAll('a,button')].filter(vis).map(b => ({ text: (b.innerText || '').trim().slice(0, 30), cls: b.className, id: b.id })),
  }));
  const rows = [];
  for (const tr of document.querySelectorAll('tr')) {
    if (!/开始学习|继续学习|已完成|已学完/.test(tr.innerText)) continue;
    const tds = [...tr.querySelectorAll('td')].map(td => td.innerText.trim());
    const a = tr.querySelector('a');
    rows.push({ idx: Number(tds[0]), hours: tds[4], duration: tds[5], studied: tds[6], link: a ? a.innerText.trim() : '', onclick: a ? (a.getAttribute('onclick') || '') : '' });
  }
  const cp = document.getElementById('course-progress');
  const progressLinks = cp ? [...cp.querySelectorAll('a[href*="/StudyDuration/Index"]')].map(a => ({ href: a.getAttribute('href'), text: (a.innerText || '').trim() })) : [];
  return {
    url: location.href,
    title: document.title,
    ready: document.readyState,
    courseId: get('hidCourseId'),
    courseName: get('hidCourseName'),
    resName: get('hidCourseResourceName'),
    rid: get('hidCourseResourceId'),
    nextUrl: get('hidNextCourseResourceUrl'),
    nextRid: get('hidNextCourseResourceId'),
    hide: typeof hide !== 'undefined' ? hide : null,
    video: v ? { t: v.currentTime, d: v.duration || 0, paused: v.paused, ended: v.ended, rs: v.readyState } : null,
    proofVisible: vis(proof),
    layers,
    isCompleted: window.isCompleted === true,
    replayVisible: vis(document.getElementById('replaybtn')),
    hasPlayer: typeof cc_js_Player !== 'undefined' && !!cc_js_Player,
    rows,
    progressLinks,
    bodySnippet: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200),
  };
})()`;

async function snap() {
  const r = await evaluate(TAB, SNAP);
  if (!r || r.error) throw new Error('snapshot error: ' + JSON.stringify(r));
  return r.value;
}
async function js(code) {
  const r = await evaluate(TAB, code);
  if (!r || r.error) throw new Error('evaluate error: ' + JSON.stringify(r));
  return r.value;
}

let lastProgressMinute = -1;
let lastProgressLogAt = 0;
let lastProofAt = 0;
let lastConfirmAt = 0;
let lastEndNavAt = 0;
let endedSince = 0;
let endedFallbackAt = 0;
let startClickedFor = null;
let startClickedAt = 0;
let navigatingAt = 0;
let lastUnknownLogAt = 0;
let lastListWaitLog = 0;

function setEvent(msg) {
  state.lastEvent = { at: nowIso(), msg };
  saveState();
}

log('runner starting: targets=' + JSON.stringify(TARGETS) + ' done=' + JSON.stringify(state.done));

while (true) {
  let s;
  try {
    s = await snap();
  } catch (e) {
    log('snapshot failed: ' + String(e.message || e).slice(0, 200));
    await sleep(3000);
    continue;
  }

  // A short grace period after asking the page to navigate; avoids acting on the old document twice.
  if (navigatingAt && Date.now() - navigatingAt < 12000 && !s.url.includes('/StudyDuration/Index') && s.rows.length > 0) {
    await sleep(1500);
    continue;
  }

  if (s.url.includes('/StudyDuration/Index')) {
    navigatingAt = 0;
    if (s.courseId && state.current !== courseById.get(s.courseId)?.idx) {
      const idx = courseById.get(s.courseId)?.idx;
      if (idx && TARGETS.includes(idx)) {
        state.current = idx;
        saveState();
        log(`studying course idx=${idx} cid=${s.courseId} "${s.courseName}" -> resource "${s.resName}" rid=${s.rid}`);
        setEvent('studying ' + idx + ' ' + s.resName);
      }
    }

    // 1) The anti-idle "您还在吗？" layer from ProofLayer.js.
    if (s.proofVisible) {
      if (Date.now() - lastProofAt > 8000) {
        try {
          const r = await js(`(() => { const b=document.querySelector('#divProof .btn-ProofOk'); if (!b) return 'no-button'; b.click(); return 'clicked'; })()`);
          lastProofAt = Date.now();
          log(`PROOF layer visible; clicked 我在 -> ${r}; t=${s.video?.t?.toFixed?.(1)}/${s.video?.d}`);
          setEvent('proof clicked');
        } catch (e) { log('proof click error: ' + String(e.message || e).slice(0, 200)); }
      }
      await sleep(1500);
      continue;
    }

    // 2) Any page-layer generated by the courseware, chiefly the end-of-video confirm.
    const endLayer = s.layers.find((l) => /观看完该视频|是否要观看下一个/.test(l.text));
    if (endLayer) {
      if (s.isCompleted && Date.now() - lastConfirmAt > 4000) {
        try {
          const r = await js(`(() => { const l=[...document.querySelectorAll('.layui-layer')].find(x=>x.getClientRects().length>0 && /观看完该视频/.test(x.innerText)); if (!l) return 'no-layer'; const b=l.querySelector('.layui-layer-btn0'); if (!b) return 'no-btn0'; b.click(); return 'clicked'; })()`);
          lastConfirmAt = Date.now();
          log(`video ended; confirm 是 -> ${r}; next=${s.nextUrl ? s.nextRid : '(none)'}`);
          setEvent('next video confirm');
        } catch (e) { log('confirm click error: ' + String(e.message || e).slice(0, 200)); }
      } else {
        log('end-of-video confirm layer present, waiting for save success (isCompleted=' + s.isCompleted + ')');
      }
      endedSince = 0;
      await sleep(1500);
      continue;
    }
    // Other unexpected visible layers: record them, but don't blindly click unknown alerts.

    const v = s.video;
    if (!v) {
      if (Date.now() - lastUnknownLogAt > 10000) { log('study page has no <video> yet: ' + s.bodySnippet); lastUnknownLogAt = Date.now(); }
      await sleep(2000);
      continue;
    }

    const atEnd = v.ended || (v.d > 0 && v.t >= v.d - 0.25);
    if (atEnd) {
      if (s.isCompleted) {
        // saveHistory() has succeeded. The site's own nextCourseware() then throws because the
        // template no longer contains a #time_<rid> element, so its confirmation layer never opens.
        // Follow the page-provided next resource link directly (or finish the course when there is none).
        if (s.nextUrl) {
          if (lastEndNavAt && Date.now() - lastEndNavAt < 8000) { await sleep(1500); continue; }
          lastEndNavAt = Date.now();
          log(`video ended and saved; built-in confirm did not open; heading to page-provided next resource ${s.nextRid}`);
          try { await js(`location.href=${JSON.stringify(s.nextUrl)}; 'navigating'`); } catch (e) { log('next-resource nav error (likely fine): ' + String(e.message || e).slice(0, 160)); }
          await sleep(2000);
          continue;
        }
        const idx = courseById.get(s.courseId)?.idx || state.current;
        if (!state.done.includes(idx)) {
          state.done.push(idx);
          state.current = idx;
          log(`COURSE DONE idx=${idx} "${s.courseName}" at ${nowIso()} (isCompleted=true, no next resource)`);
          setEvent('course done ' + idx);
          saveState();
        }
        log('navigating to course list to continue; done=' + JSON.stringify(state.done));
        navigatingAt = Date.now();
        try { await js(`location.href=${JSON.stringify(LIST_URL)}; 'navigating'`); } catch (e) { log('nav error (likely fine): ' + String(e.message || e).slice(0, 160)); }
        await sleep(2000);
        continue;
      }
      // The video has ended but the save request has not come back successfully yet.
      if (!endedSince) endedSince = Date.now();
      if (Date.now() - endedSince > 15000 && Date.now() - endedFallbackAt > 8000) {
        endedFallbackAt = Date.now();
        log('video ended but isCompleted is still false after 15s; calling saveHistory() to retry');
        try { await js(`(typeof saveHistory === 'function') ? (saveHistory(), 'called') : 'no-fn'`); } catch (e) { log('save retry error: ' + String(e.message || e).slice(0, 160)); }
      }
      if (Date.now() - lastUnknownLogAt > 30000) { log(`waiting at ended video for save: isCompleted=${s.isCompleted}, next=${s.nextRid}`); lastUnknownLogAt = Date.now(); }
    } else {
      endedSince = 0;
      endedFallbackAt = 0;
      const minute = Math.floor(v.t / 60);
      const significant = minute !== lastProgressMinute || Date.now() - lastProgressLogAt > 5 * 60 * 1000;
      if (significant) {
        lastProgressMinute = minute;
        lastProgressLogAt = Date.now();
        log(`progress course=${state.current} "${s.courseName}" res="${s.resName}" t=${v.t.toFixed(1)}/${v.d.toFixed(1)} paused=${v.paused} hide=${s.hide}`);
        saveState();
      }
      if (v.paused) {
        if (Date.now() - lastUnknownLogAt > 5000) {
          try {
            const r = await js(`(() => { if (typeof resumeVedio === 'function') { resumeVedio(); return 'resumeVedio()'; } const b=document.getElementById('replaybtn'); if (b) { b.click(); return 'replay click'; } return 'no-resumer'; })()`);
            log(`video is paused at ${v.t.toFixed(1)}; resumed via ${r}`);
            setEvent('resumed paused video');
          } catch (e) { log('resume error: ' + String(e.message || e).slice(0, 160)); }
          lastUnknownLogAt = Date.now();
        }
      }
    }
    if (s.layers.length) {
      // e.g. an alert/notice layer. Record only when it changes.
      const sig = JSON.stringify(s.layers);
      if (sig !== globalThis.lastLayerSig) {
        globalThis.lastLayerSig = sig;
        log('visible layer(s): ' + sig.slice(0, 500));
      }
    }
    await sleep(2000);
    continue;
  }

  if (s.url.includes('/PrjStudent') && s.rows.length > 0) {
    endedSince = 0;
    // If our own course-row click is being processed, look for the progress dialog it opens.
    if (startClickedFor && Date.now() - startClickedAt < 25000) {
      if (s.progressLinks.length > 0) {
        const link = s.progressLinks.find((l) => /继续学习|开始学习/.test(l.text)) || s.progressLinks[0];
        log(`course progress dialog for idx=${startClickedFor} has ${s.progressLinks.length} resource link(s); opening first: "${link.text}"`);
        startClickedFor = null;
        navigatingAt = Date.now();
        try { await js(`location.href=${JSON.stringify(link.href)}; 'navigating'`); } catch (e) { log('open resource nav error (likely fine): ' + String(e.message || e).slice(0, 160)); }
        await sleep(1500);
        continue;
      }
      const layer = s.layers[0];
      if (layer && Date.now() - lastListWaitLog > 5000) {
        lastListWaitLog = Date.now();
        log(`waiting for course progress dialog: ${layer.text.slice(0, 120)} buttons=${JSON.stringify(layer.buttons)}`);
      }
      if (Date.now() - startClickedAt > 25000) { log('course progress dialog did not appear within 25s; resetting row click'); startClickedFor = null; }
      await sleep(1500);
      continue;
    }

    // If a leftover progress layer is open, use its resource link rather than clicking the row again.
    if (s.progressLinks.length > 0) {
      const link = s.progressLinks.find((l) => /继续学习|开始学习/.test(l.text)) || s.progressLinks[0];
      log('found an already-open course progress dialog; opening resource: ' + link.href);
      navigatingAt = Date.now();
      try { await js(`location.href=${JSON.stringify(link.href)}; 'navigating'`); } catch (e) {}
      await sleep(1500);
      continue;
    }

    const next = TARGETS.find((t) => !state.done.includes(t));
    if (!next) {
      state.status = 'finished';
      state.finishedAt = nowIso();
      setEvent('all target courses marked done');
      log('ALL TARGET COURSES MARKED DONE: ' + JSON.stringify(state.done));
      fs.writeFileSync(path.join(DIR, 'runner-final.json'), JSON.stringify(s, null, 2));
      break;
    }
    const row = s.rows.find((r) => r.idx === next);
    if (!row) {
      if (Date.now() - lastUnknownLogAt > 15000) { log(`next target idx=${next} not found in current list rows (${s.rows.length} rows)`); lastUnknownLogAt = Date.now(); }
      await sleep(2000);
      continue;
    }
    if (/已完成|已学完/.test(row.link)) {
      log(`target idx=${next} already shows ${row.link}; adding to done and continuing`);
      state.done.push(next); setEvent('already done ' + next); saveState();
      continue;
    }
    if (Date.now() - lastUnknownLogAt > 15000) {
      log(`list ready; next target idx=${next} "${row.link}" studied=${row.studied}; clicking course row`);
      lastUnknownLogAt = Date.now();
    }
    try {
      const r = await js(`(() => { const idx=${next}; for (const tr of document.querySelectorAll('tr')) { if (!/开始学习|继续学习/.test(tr.innerText)) continue; const tds=[...tr.querySelectorAll('td')]; if (Number(tds[0]?.innerText.trim()) !== idx) continue; const a=tr.querySelector('a'); if (!a) return 'no-link'; a.click(); return 'clicked idx '+idx+' text='+a.innerText.trim(); } return 'row-not-found'; })()`);
      log('course row click -> ' + r);
      if (r && r.startsWith('clicked')) { startClickedFor = next; startClickedAt = Date.now(); state.current = next; saveState(); }
    } catch (e) { log('row click error: ' + String(e.message || e).slice(0, 200)); }
    await sleep(1500);
    continue;
  }

  // Unknown page (or still loading).
  if (Date.now() - lastUnknownLogAt > 15000) {
    log('waiting/unknown page: ' + s.url + ' title=' + s.title + ' ready=' + s.ready + ' rows=' + s.rows.length + ' text=' + s.bodySnippet.slice(0, 120));
    lastUnknownLogAt = Date.now();
  }
  await sleep(2500);
}
log('runner exited: status=' + state.status + ' done=' + JSON.stringify(state.done));
