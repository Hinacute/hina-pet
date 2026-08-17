// drag-diag.mjs — 真鼠标拖拽诊断：CDP 采样窗口位置 + PowerShell SetCursorPos 驱动
// 用法：node tools/drag-diag.mjs <phase>
//   phase: space | press | sweep | hold | all
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SWEEP_CSV = path.join(__dirname, 'debug', 'sweep.csv');
const SAMPLES_JSON = path.join(__dirname, 'debug', 'samples.json');
const CDP = 'http://127.0.0.1:9223';

const PS_HELPER = `
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern void mouse_event(uint f,uint x,uint y,uint d,uint e);}';
`;

function ps(script, wait = false) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore' });
    p.on('error', reject);
    p.on('exit', (code) => resolve(code));
  });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let page;
async function connect() {
  const browser = await chromium.connectOverCDP(CDP);
  const ctx = browser.contexts()[0];
  for (const pg of ctx.pages()) {
    if (pg.url().includes('index.html')) { page = pg; break; }
  }
  if (!page) { for (const pg of ctx.pages()) { page = pg; break; } }
  if (!page) throw new Error('no page');
  // 渲染层记录器：真实鼠标事件
  await page.evaluate(() => {
    window.__dragDiag = [];
    const rec = (kind) => (e) => {
      window.__dragDiag.push({
        kind, t: performance.now(),
        screenX: e.screenX, screenY: e.screenY,
        clientX: e.clientX, clientY: e.clientY,
        target: e.target && e.target.id,
      });
      if (window.__dragDiag.length > 2000) window.__dragDiag.shift();
    };
    if (!window.__recInstalled) {
      window.__recInstalled = true;
      document.addEventListener('mousedown', rec('down'));
      window.addEventListener('mousemove', rec('move'));
      window.addEventListener('mouseup', rec('up'));
    }
  });
  return browser;
}

async function diag() {
  return JSON.parse(await page.evaluate(() => window.hina.diag()));
}
async function flushRec() {
  return page.evaluate(() => { const a = window.__dragDiag; window.__dragDiag = []; return a; });
}

async function phaseSpace() {
  const d0 = await diag();
  console.log('=== 空间检查 ===');
  console.log('diag:', JSON.stringify(d0, null, 1));
  // 放几个已知点，读回光标，推导 virtual→DIP 映射
  const pts = [[100, 100], [800, 600], [1500, 900]];
  for (const [x, y] of pts) {
    await ps(PS_HELPER + `[M]::SetCursorPos(${x},${y});`);
    await sleep(150);
    const d = await diag();
    console.log(`SetCursorPos(${x},${y}) -> diag.cursor=(${d.cursor.x},${d.cursor.y}) insideWin=${d.cursorInsideWin}`);
  }
}

async function phaseHold() {
  const d0 = await diag();
  console.log('=== 按住不动测试 ===');
  // 在窗口中心按下，保持 2 秒，验证窗口不动
  const px = Math.round(d0.winPos.x + d0.winSize.w / 2);
  const py = Math.round(d0.winPos.y + d0.winSize.h / 2);
  console.log(`按下点: (${px},${py})`);
  await ps(PS_HELPER + `[M]::SetCursorPos(${px},${py}); Start-Sleep -Milliseconds 120; [M]::mouse_event(2,0,0,0,0);`);
  await sleep(2000);
  const d1 = await diag();
  await ps(PS_HELPER + `[M]::mouse_event(4,0,0,0,0);`);
  const moved = d1.winPos.x !== d0.winPos.x || d1.winPos.y !== d0.winPos.y;
  console.log(`按住 2s: 窗口从 (${d0.winPos.x},${d0.winPos.y}) -> (${d1.winPos.x},${d1.winPos.y}) moved=${moved}`);
  if (moved) console.log('!!! 按住不动窗口也动了 —— 异常');
  else console.log('OK 按住不动窗口不动');
}

async function phasePress() {
  const d0 = await diag();
  console.log('=== 按下瞬间窗口是否跳位 ===');
  const px = Math.round(d0.winPos.x + d0.winSize.w / 2);
  const py = Math.round(d0.winPos.y + d0.winSize.h / 2);
  await ps(PS_HELPER + `[M]::SetCursorPos(${px},${py}); Start-Sleep -Milliseconds 120; [M]::mouse_event(2,0,0,0,0);`);
  await sleep(400);
  const d1 = await diag();
  await ps(PS_HELPER + `[M]::mouse_event(4,0,0,0,0);`);
  const dx = d1.winPos.x - d0.winPos.x, dy = d1.winPos.y - d0.winPos.y;
  console.log(`按下后窗口: (${d0.winPos.x},${d0.winPos.y}) -> (${d1.winPos.x},${d1.winPos.y}) 位移=(${dx},${dy})`);
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) console.log(`!!! 按下瞬间窗口跳了 (${dx},${dy})px —— 对应"往上跑"`);
  else console.log('OK 按下瞬间无跳位');
}

async function phaseSweep() {
  // 清理残留拖拽状态（上一次测试可能未完全结束轮询）
  await page.evaluate(() => window.hina.dragEnd()).catch(() => {});
  await sleep(1600); // 等残留轮询的空闲自动停止
  const d0 = await diag();
  const steps = parseInt(process.argv[3] || '60', 10);
  const dx = parseInt(process.argv[4] || '2', 10);
  const dy = parseInt(process.argv[5] || '2', 10);
  const stepMs = parseInt(process.argv[6] || '16', 10);
  console.log(`=== 平滑拖拽跟随测试（${steps} 步, 每步 (${dx},${dy})px, ${stepMs}ms）===`);
  const px = Math.round(d0.winPos.x + d0.winSize.w / 2);
  const py = Math.round(d0.winPos.y + d0.winSize.h / 2);
  // 生成 sweep 脚本：steps 步，每步 (dx,dy)px，stepMs 一步，记录时间戳到 CSV
  const lines = ['t_ms,x,y'];
  const code = [];
  code.push(PS_HELPER);
  code.push('$sw = [System.Diagnostics.Stopwatch]::StartNew();');
  code.push(`[M]::SetCursorPos(${px},${py}); Start-Sleep -Milliseconds 150; [M]::mouse_event(2,0,0,0,0); Start-Sleep -Milliseconds 80;`);
  for (let i = 1; i <= steps; i++) {
    code.push(`[M]::SetCursorPos(${px + dx * i},${py + dy * i}); Start-Sleep -Milliseconds ${stepMs}; $t=$sw.ElapsedMilliseconds; Add-Content -Path '${SWEEP_CSV}' -Value "$t,${px + dx * i},${py + dy * i}";`);
  }
  code.push('[M]::mouse_event(4,0,0,0,0);');
  // 清空 CSV
  fs.mkdirSync(path.dirname(SWEEP_CSV), { recursive: true });
  fs.writeFileSync(SWEEP_CSV, lines.join('\n') + '\n');
  // 采样循环（后台并行，跑满整个 sweep）
  const samples = [];
  let samplingDone = false;
  const sampler = (async () => {
    const t0 = Date.now();
    while (!samplingDone) {
      try {
        const d = await diag();
        samples.push({ t: Date.now() - t0, win: d.winPos, cursor: d.cursor });
      } catch { /* ignore */ }
      await sleep(6);
    }
  })();
  await sleep(100);
  await ps(code.join(''), true);
  samplingDone = true;
  await sampler;
  const rec = await flushRec();
  // 读回 CSV 事件
  const events = fs.readFileSync(SWEEP_CSV, 'utf8').split(/\r?\n/).slice(1).filter(Boolean)
    .map(l => { const [t, x, y] = l.split(','); return { t: +t, x: +x, y: +y }; });
  // 分析
  console.log(`窗口采样 ${samples.length} 个, 光标事件 ${events.length} 个, 渲染层事件 ${rec.length} 个`);
  const offset = { ox: d0.winPos.x - d0.cursor.x, oy: d0.winPos.y - d0.cursor.y };
  console.log(`拖拽偏移(按下前): ox=${offset.ox} oy=${offset.oy}`);
  // 1) 增益：取中间 60% 事件，比较 Δwin/Δcursor
  const mid = events.slice(Math.floor(events.length * 0.2), Math.ceil(events.length * 0.8));
  if (mid.length >= 4) {
    const w0 = samples.length ? samples[0].win : null;
    const last = samples[samples.length - 1];
    const cFirst = events[0], cLast = events[events.length - 1];
    const winDelta = last ? { x: last.win.x - w0.x, y: last.win.y - w0.y } : null;
    const curDelta = { x: cLast.x - cFirst.x, y: cLast.y - cFirst.y };
    console.log(`总位移: cursor=(${curDelta.x},${curDelta.y}) window=${winDelta ? `(${winDelta.x},${winDelta.y})` : 'N/A'}  gain=${winDelta && curDelta.x ? (winDelta.x / curDelta.x).toFixed(3) : 'N/A'}`);
    if (winDelta && Math.abs(winDelta.x - curDelta.x) > 4) console.log(`!!! 窗口位移≠光标位移 —— 坐标系增益异常`);
  }
  // 2) 卡顿检测：相邻窗口采样之间位移为 0 而光标在动，或单步跳变过大
  let stuckRuns = 0, bigJumps = 0, maxGap = 0;
  for (let i = 1; i < samples.length; i++) {
    const dt = samples[i].t - samples[i - 1].t;
    const dwx = samples[i].win.x - samples[i - 1].win.x;
    const dwy = samples[i].win.y - samples[i - 1].win.y;
    const dcx = samples[i].cursor.x - samples[i - 1].cursor.x;
    const dcy = samples[i].cursor.y - samples[i - 1].cursor.y;
    if (dt > maxGap) maxGap = dt;
    if (dt > 60 && (Math.abs(dwx) + Math.abs(dwy)) > 0) bigJumps++;
    if ((Math.abs(dcx) + Math.abs(dcy)) > 0 && dwx === 0 && dwy === 0 && dt < 80) stuckRuns++;
  }
  console.log(`采样间隙: 最大 ${maxGap}ms (采样本身间隔) | 窗口停滞(光标动窗口不动) ${stuckRuns} 次 | 大跳变 ${bigJumps} 次`);
  if (stuckRuns > 3) console.log('!!! 检测到窗口跟随停滞 —— 对应"中途卡顿"');
  // 3) 渲染层 screenX vs 主进程 cursor 对照（拖拽期间）
  if (rec.length) {
    const lastRec = rec[rec.length - 1];
    const dNow = await diag();
    console.log(`渲染层最后事件: ${lastRec.kind} screen=(${lastRec.screenX},${lastRec.screenY}) | 主进程 cursor=(${dNow.cursor.x},${dNow.cursor.y})`);
  }
  // 保存原始数据
  fs.writeFileSync(SAMPLES_JSON,
    JSON.stringify({ samples, events, rec, winPos0: d0.winPos, cursor0: d0.cursor }, null, 1));
  console.log('原始数据 -> tools/debug/samples.json');
}

const phase = process.argv[2] || 'all';
const browser = await connect();
try {
  if (phase === 'space' || phase === 'all') await phaseSpace();
  if (phase === 'press' || phase === 'all') await phasePress();
  if (phase === 'hold' || phase === 'all') await phaseHold();
  if (phase === 'sweep' || phase === 'all') await phaseSweep();
} finally {
  await browser.close();
  console.log('done');
}
