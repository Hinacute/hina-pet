// monitor.js — 监视 DeepSeek Harness 会话文件，判定 AI 会话状态
// v2：内容级判定。DSH 会话文件是 zstd 压缩的 JSONL 流，每条记录带 seq + time。
//   判定规则：
//     - 出现新的 turn/end 记录（回合结束标记）→ 'done'
//     - 最新记录是流式输出类（assistant/chunk、reasoning-chunks、tool/*、step/* 等）→ 'working'
//     - 无会话 / 无记录 → 'idle'

const fs = require('fs');
const path = require('path');
const { decompress } = require('fzstd');

// ---------- zstd 尾部帧解压 ----------
// DSH 的 session.jsonl.zstd 是"逐条记录追加 zstd 帧"的流式文件（一条记录 = 一帧）。
// 全量解压一个数百 KB~数 MB 的文件在纯 JS fzstd 下要 1s+，会冻结主进程事件循环
// （拖拽轮询 setInterval 因此停摆 → "卡顿一下"+恢复后跳位）。
// 解法：只解压文件尾部 ~64KB 窗口内最后几个完整帧 —— 最新记录/回合标记都在尾部，
// 耗时从 ~1100ms 降到 ~5ms；解压失败（写入中半帧）时逐帧回退，最后退回全量。
const ZSTD_MAGIC = 0xFD2FB528; // 0x28 0xB5 0x2F 0xFD 小端

function findTailFrameStarts(buf, maxBytes = 64 * 1024, maxFrames = 4) {
  const starts = [];
  const from = Math.max(0, buf.length - maxBytes);
  for (let i = buf.length - 4; i >= from; i--) {
    if (buf.readUInt32LE(i) === ZSTD_MAGIC) {
      starts.push(i);
      if (starts.length >= maxFrames) break;
    }
  }
  return starts.reverse(); // 升序：最早的帧在前（数据最多）
}

function decompressTail(buf) {
  const starts = findTailFrameStarts(buf);
  // 从最晚的帧往前逐帧隔离解压（每帧只到下一帧起点），半帧/误命中直接跳过，
  // 保证末尾有写入中截断的半帧时，之前的完整帧仍能解析出数据。
  const texts = [];
  for (let i = starts.length - 1; i >= 0; i--) {
    const end = i + 1 < starts.length ? starts[i + 1] : buf.length;
    try {
      const out = decompress(buf.subarray(starts[i], end));
      texts.push(Buffer.from(out).toString('utf8'));
    } catch (e) {
      continue; // 该帧不完整：跳过
    }
  }
  if (!texts.length) return null;
  texts.reverse(); // 时间序：最老的帧在前
  return { text: texts.join('\n'), frameCount: texts.length };
}

// 表示"AI 正在干活"的记录类型（出现这些 = 工作中）
const ACTIVE_TYPES = new Set([
  'assistant/chunk',
  'reasoning-chunks',
  'tool-call-chunks',
  'text-chunks',
  'tool/call',
  'tool/result',
  'step/start',
  'step/end',
  'turn/start',
  'session/title-llm-request',
  'web/deepseek-search-llm-request',
]);

// 明确的回合结束标记
const DONE_TYPE = 'turn/end';

/**
 * 在 DSH 会话根目录下查找所有工作区目录。
 */
function listWorkspaces(sessionsRoot) {
  if (!fs.existsSync(sessionsRoot)) return [];
  return fs.readdirSync(sessionsRoot, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => path.join(sessionsRoot, d.name));
}

/**
 * 在工作区内查找所有会话目录。
 */
function listSessions(workspaceDir) {
  if (!fs.existsSync(workspaceDir)) return [];
  return fs.readdirSync(workspaceDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name.startsWith('session-'))
    .map(d => {
      const dir = path.join(workspaceDir, d.name);
      return { dir, mtime: fs.statSync(dir).mtimeMs };
    });
}

/**
 * 找到最新活跃的会话。
 */
function findLatestSession(sessionsRoot) {
  let best = null;
  for (const ws of listWorkspaces(sessionsRoot)) {
    for (const s of listSessions(ws)) {
      if (!best || s.mtime > best.mtime) {
        best = { workspace: path.basename(ws), dir: s.dir, mtime: s.mtime };
      }
    }
  }
  return best;
}

/**
 * 定位会话文件路径（优先 zstd，其次 jsonl）。
 */
function getSessionFile(sessionDir) {
  for (const f of ['session.jsonl.zstd', 'session.jsonl']) {
    const p = path.join(sessionDir, f);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 解压并解析会话文件，返回记录信息。
 * 性能：只取最后 maxRecords 条解析，避免全量 JSON.parse。
 * @param {string} file
 * @param {number} maxRecords 最多解析尾部多少条（默认 60）
 * @returns {{records: object[], lastSeq: number|null, hasTurnEnd: boolean, turnEndSeq: number|null, lastType: string|null, fileSize: number, fileMtime: number}|null}
 */
function parseSessionFile(file, maxRecords = 60) {
  if (!file || !fs.existsSync(file)) return null;
  const st = fs.statSync(file);
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    return null;
  }

  let text;
  if (file.endsWith('.zstd')) {
    try {
      // 优先只解压尾部帧（~5ms）；失败则回退全量解压（旧行为）
      const tail = decompressTail(buf);
      if (tail) {
        text = tail.text;
      } else {
        const out = decompress(buf);
        text = Buffer.from(out).toString('utf8');
      }
    } catch (e) {
      // 解压失败（可能写入中截断）：退回目录 mtime 作为粗糙信号
      return { records: [], lastSeq: null, hasTurnEnd: false, turnEndSeq: null, lastType: null, fileSize: st.size, fileMtime: st.mtimeMs, error: e.message };
    }
  } else {
    text = buf.toString('utf8');
  }

  const lines = text.split('\n').filter(l => l.trim());
  const tail = lines.slice(-maxRecords);
  const records = [];
  let lastSeq = null;
  let turnEndSeq = null;
  let lastType = null;

  for (const l of tail) {
    try {
      const o = JSON.parse(l);
      if (!o || typeof o !== 'object') continue;
      const seq = o.seq !== undefined ? o.seq : (o.seq0 !== undefined ? o.seq0 : null);
      if (seq !== null && (lastSeq === null || seq > lastSeq)) lastSeq = seq;
      if (o.type === DONE_TYPE && seq !== null && (turnEndSeq === null || seq > turnEndSeq)) turnEndSeq = seq;
      if (o.type) lastType = o.type;
      records.push(o);
    } catch (e) { /* 跳过无法解析的行 */ }
  }

  return {
    records,
    lastSeq,
    hasTurnEnd: turnEndSeq !== null,
    turnEndSeq,
    lastType,
    fileSize: st.size,
    fileMtime: st.mtimeMs,
  };
}

/**
 * 纯函数：根据解析结果判定状态。
 * @param {object} info parseSessionFile 的结果
 * @param {object} prev { lastSeq, lastTurnEndSeq, lastState } 上次判定的记忆
 * @param {number} nowMs
 * @param {number} doneAfterMs 兜底静默阈值（无 turn/end 信号时用）
 * @returns {{state: 'idle'|'working'|'done', reason: string, turnEndSeq: number|null, lastSeq: number|null}}
 */
function classify(info, prev, nowMs = Date.now(), doneAfterMs = 30000) {
  const p = prev || {};
  const prevSeq = p.lastSeq ?? null;
  const prevTurnEnd = p.lastTurnEndSeq ?? null;
  const lastFileMtime = p.fileMtime ?? null;

  if (!info) return { state: 'idle', reason: 'no-file', turnEndSeq: null, lastSeq: null };

  // 1. 明确的回合结束：本次解析到 turn/end 且序号比上次看到的更大
  if (info.turnEndSeq !== null && (prevTurnEnd === null || info.turnEndSeq > prevTurnEnd)) {
    return { state: 'done', reason: 'turn-end', turnEndSeq: info.turnEndSeq, lastSeq: info.lastSeq };
  }

  // 2. 没有新内容（文件 mtime 未变且序号未推进）：
  //    - 若上次就是 done，保持 done（防止闪烁），但要兜底：文件一直没动可能会话彻底结束
  //    - 若上次是 working，沿用上次状态（信息不足时不乱判）
  const noNewData = info.fileMtime === lastFileMtime || info.lastSeq === prevSeq;
  if (noNewData && prevStateContinues(p)) {
    return { state: p.lastState, reason: 'no-new-data-continue', turnEndSeq: info.turnEndSeq, lastSeq: info.lastSeq };
  }

  // 3. 有流式输出记录 → 工作中
  if (info.records.some(r => r.type && ACTIVE_TYPES.has(r.type))) {
    return { state: 'working', reason: 'active-records', turnEndSeq: info.turnEndSeq, lastSeq: info.lastSeq };
  }

  // 4. 有记录但都是非活动类型（如 user/message、permission/*）：看最近一次写入距今
  if (info.lastSeq !== null || info.fileMtime) {
    const lastWrite = info.fileMtime || 0;
    const age = nowMs - lastWrite;
    if (age >= doneAfterMs) {
      return { state: 'done', reason: 'quiet-fallback', turnEndSeq: info.turnEndSeq, lastSeq: info.lastSeq };
    }
    return { state: 'working', reason: 'recent-write', turnEndSeq: info.turnEndSeq, lastSeq: info.lastSeq };
  }

  return { state: 'idle', reason: 'no-records', turnEndSeq: null, lastSeq: null };
}

// 内部：上次状态是否值得延续（避免无新数据时在 done/working 间抖动）
function prevStateContinues(p) {
  return p.lastState === 'working' || p.lastState === 'done';
}

/**
 * 监听器：轮询监视 DSH 会话，基于内容判定触发回调。
 */
class SessionWatcher {
  /**
   * @param {object} opts
   * @param {string} opts.sessionsRoot DSH sessions 根目录
   * @param {number} opts.intervalMs 轮询间隔（默认 2000）
   * @param {number} opts.doneAfterMs 兜底静默阈值（默认 30000）
   * @param {Function} opts.onState (state, info) => void
   * @param {Function} opts.onError
   */
  constructor(opts) {
    this.sessionsRoot = opts.sessionsRoot;
    this.intervalMs = opts.intervalMs || 2000;
    this.doneAfterMs = opts.doneAfterMs || 30000;
    this.onState = opts.onState || (() => {});
    this.onError = opts.onError || (e => console.error('[hina-pet] watcher error:', e));
    this.timer = null;
    this.currentSession = null; // {workspace, dir, file}
    this.memory = null;          // {lastSeq, lastTurnEndSeq, lastState, fileMtime}
    this.lastDoneAt = null;
  }

  start() {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  isRunning() {
    return !!this.timer;
  }

  // 临时挂起/恢复（拖拽期间主进程不能让位给 watcher，保证轮询不被打断）
  pause() {
    this.stop();
  }

  resume() {
    this.start();
  }

  tick() {
    try {
      const latest = findLatestSession(this.sessionsRoot);
      if (!latest) {
        this.currentSession = null;
        this.memory = null;
        this.onState('idle', { reason: 'no-session' });
        return;
      }

      const file = getSessionFile(latest.dir);
      const key = latest.dir;

      // 会话切换：重置记忆
      if (!this.currentSession || this.currentSession.dir !== key) {
        this.currentSession = { workspace: latest.workspace, dir: key, file };
        this.memory = { lastSeq: null, lastTurnEndSeq: null, lastState: null, fileMtime: null };
      }

      const info = parseSessionFile(file || latest.dir);
      if (!info) {
        this.onState('idle', { reason: 'no-file', session: this.currentSession });
        return;
      }

      const res = classify(info, this.memory, Date.now(), this.doneAfterMs);

      // 更新记忆（done 已上报的 turn/end 记住，避免重复）
      const newMem = {
        lastSeq: info.lastSeq !== null ? info.lastSeq : (this.memory && this.memory.lastSeq),
        lastTurnEndSeq: info.turnEndSeq !== null ? info.turnEndSeq : (this.memory && this.memory.lastTurnEndSeq),
        lastState: res.state,
        fileMtime: info.fileMtime,
      };

      // done 去重：同一 turnEndSeq 只报一次；30 秒内不重复报
      const now = Date.now();
      if (res.state === 'done') {
        const sameTurn = res.turnEndSeq !== null && this.memory && this.memory.lastTurnEndSeq === res.turnEndSeq;
        if (sameTurn || (this.lastDoneAt !== null && now - this.lastDoneAt < 30000)) {
          newMem.lastState = 'working'; // 不重复报 done，回到工作中观感
          this.memory = newMem;
          this.onState('working', { reason: 'done-already-reported', session: this.currentSession });
          return;
        }
        this.lastDoneAt = now;
      }

      this.memory = newMem;
      this.onState(res.state, {
        reason: res.reason,
        session: this.currentSession,
        turnEndSeq: res.turnEndSeq,
        lastSeq: res.lastSeq,
        lastWriteMs: info.fileMtime,
      });
    } catch (e) {
      this.onError(e);
    }
  }
}

module.exports = {
  listWorkspaces,
  listSessions,
  findLatestSession,
  getSessionFile,
  parseSessionFile,
  classify,
  SessionWatcher,
};
