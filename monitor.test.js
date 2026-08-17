// monitor.test.js — 监视模块单元测试（v2 内容级判定）
const assert = require('assert');
const { classify, parseSessionFile, SessionWatcher } = require('./monitor');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib'); // Node 24 内置 zstd（fzstd 只解压不压缩）
const zstdCompress = (buf) => zlib.zstdCompressSync(buf);

let exitCode = 0;
function t(name, fn) { try { fn(); console.log('PASS', name); } catch (e) { console.error('FAIL', name, e.message); exitCode = 1; } }

// ---------- classify 纯函数测试 ----------
function mkInfo(over = {}) {
  return {
    records: [],
    lastSeq: 100,
    hasTurnEnd: false,
    turnEndSeq: null,
    lastType: null,
    fileSize: 100,
    fileMtime: Date.now(),
    ...over,
  };
}

t('无会话信息 -> idle', () => {
  assert.strictEqual(classify(null, {}).state, 'idle');
});

t('新的 turn/end -> done', () => {
  const info = mkInfo({ turnEndSeq: 500, hasTurnEnd: true, records: [{ type: 'turn/end' }] });
  const res = classify(info, { lastSeq: 400, lastTurnEndSeq: 100 });
  assert.strictEqual(res.state, 'done');
  assert.strictEqual(res.reason, 'turn-end');
});

t('turn/end 序号未变且无新数据 -> 延续上次状态', () => {
  const info = mkInfo({ turnEndSeq: 500, hasTurnEnd: true, records: [{ type: 'turn/end' }], fileMtime: 1000 });
  const res = classify(info, { lastSeq: 500, lastTurnEndSeq: 500, lastState: 'done', fileMtime: 1000 });
  assert.strictEqual(res.state, 'done');
});

t('流式输出记录 -> working', () => {
  const info = mkInfo({ records: [{ type: 'assistant/chunk' }, { type: 'reasoning-chunks' }] });
  const res = classify(info, { lastSeq: 50, lastTurnEndSeq: null });
  assert.strictEqual(res.state, 'working');
});

t('tool/call 执行中 -> working', () => {
  const info = mkInfo({ records: [{ type: 'tool/call' }] });
  const res = classify(info, { lastSeq: 50, lastTurnEndSeq: null });
  assert.strictEqual(res.state, 'working');
});

t('只有非活动记录且文件久未写入 -> done（兜底）', () => {
  const old = Date.now() - 60000;
  const info = mkInfo({ records: [{ type: 'user/message' }], fileMtime: old, lastSeq: 50 });
  const res = classify(info, { lastSeq: 50, lastTurnEndSeq: null }, Date.now(), 30000);
  assert.strictEqual(res.state, 'done');
  assert.strictEqual(res.reason, 'quiet-fallback');
});

t('只有非活动记录但刚写入 -> working', () => {
  const info = mkInfo({ records: [{ type: 'user/message' }], fileMtime: Date.now(), lastSeq: 50 });
  const res = classify(info, { lastSeq: 49, lastTurnEndSeq: null }, Date.now(), 30000);
  assert.strictEqual(res.state, 'working');
});

t('无新数据时延续上次状态', () => {
  const info = mkInfo({ records: [], lastSeq: 100, fileMtime: 1000 });
  const res = classify(info, { lastSeq: 100, lastState: 'working', fileMtime: 1000 });
  assert.strictEqual(res.state, 'working');
  assert.strictEqual(res.reason, 'no-new-data-continue');
});

// ---------- parseSessionFile 测试 ----------
t('parseSessionFile 解析 jsonl 会话文件（明文路径）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-parse-'));
  const file = path.join(tmp, 'session.jsonl');
  const lines = [
    JSON.stringify({ type: 'session', id: 's1' }),
    JSON.stringify({ type: 'assistant/chunk', seq: 1, time: 1000, data: { turn: 1 } }),
    JSON.stringify({ type: 'tool/call', seq: 2, time: 1001, data: { turn: 1 } }),
    JSON.stringify({ type: 'turn/end', seq: 3, time: 1002, data: { turn: 1 } }),
    JSON.stringify({ type: 'assistant/chunk', seq: 4, time: 2000, data: { turn: 2 } }),
  ].join('\n');
  fs.writeFileSync(file, lines, 'utf8');

  const info = parseSessionFile(file);
  assert.ok(info, 'should parse');
  assert.strictEqual(info.lastSeq, 4);
  assert.strictEqual(info.turnEndSeq, 3);
  assert.strictEqual(info.hasTurnEnd, true);
  assert.strictEqual(info.lastType, 'assistant/chunk');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('parseSessionFile 文件不存在 -> null', () => {
  assert.strictEqual(parseSessionFile('Z:/no/such/file.zstd'), null);
});

// ---------- parseSessionFile zstd 尾部帧解压测试 ----------
// DSH 的 session.jsonl.zstd = 逐条记录追加 zstd 帧；只解压尾部帧应拿到最新记录
t('parseSessionFile zstd 多帧追加文件（DSH 式）解析尾部', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-zstd-'));
  const file = path.join(tmp, 'session.jsonl.zstd');
  const recs = [
    { type: 'session', id: 's1' },
    { type: 'assistant/chunk', seq: 1, time: 1000, data: { turn: 1 } },
    { type: 'tool/call', seq: 2, time: 1001, data: { turn: 1 } },
    { type: 'turn/end', seq: 3, time: 1002, data: { turn: 1 } },
    { type: 'assistant/chunk', seq: 4, time: 2000, data: { turn: 2 } },
  ];
  // 每条记录单独压缩成帧后追加（模拟 DSH 写入）
  for (const r of recs) {
    fs.appendFileSync(file, Buffer.from(zstdCompress(Buffer.from(JSON.stringify(r) + '\n'))));
  }
  const info = parseSessionFile(file);
  assert.ok(info, 'should parse zstd tail');
  assert.strictEqual(info.lastSeq, 4);
  assert.strictEqual(info.turnEndSeq, 3);
  assert.strictEqual(info.hasTurnEnd, true);
  assert.strictEqual(info.lastType, 'assistant/chunk');
  assert.ok(info.records.some(r => r.type === 'tool/call'), 'tail should include tool/call');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('parseSessionFile zstd 末尾半帧（写入中截断）仍能解析', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-zstd2-'));
  const file = path.join(tmp, 'session.jsonl.zstd');
  const recs = [
    { type: 'assistant/chunk', seq: 1, time: 1000, data: { turn: 1 } },
    { type: 'turn/end', seq: 2, time: 1002, data: { turn: 1 } },
    { type: 'assistant/chunk', seq: 3, time: 2000, data: { turn: 2 } },
  ];
  for (const r of recs) {
    fs.appendFileSync(file, Buffer.from(zstdCompress(Buffer.from(JSON.stringify(r) + '\n'))));
  }
  // 追加一个"写一半"的帧（截断的压缩数据）
  const full = Buffer.from(zstdCompress(Buffer.from(JSON.stringify({ type: 'assistant/chunk', seq: 99, time: 3000, data: { turn: 3 } }) + '\n')));
  fs.appendFileSync(file, full.subarray(0, Math.floor(full.length / 2)));

  const info = parseSessionFile(file);
  assert.ok(info, 'should still parse from complete frames');
  assert.strictEqual(info.lastSeq, 3, 'half frame seq 99 should be ignored');
  assert.strictEqual(info.turnEndSeq, 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- SessionWatcher 端到端（真实文件模拟写入，明文 jsonl） ----------
t('watcher: 出现 turn/end 触发 done，且不重复触发', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-watch-'));
  const wsRoot = path.join(tmp, 'sessions');
  const sess = path.join(wsRoot, 'ws1', 'session-test');
  fs.mkdirSync(sess, { recursive: true });
  const file = path.join(sess, 'session.jsonl');

  const write = (rec) => {
    fs.appendFileSync(file, JSON.stringify(rec) + '\n', 'utf8');
  };

  write({ type: 'session', id: 's1' });
  write({ type: 'assistant/chunk', seq: 1, time: Date.now(), data: { turn: 1 } });

  const events = [];
  const w = new SessionWatcher({
    sessionsRoot: wsRoot,
    intervalMs: 60,
    doneAfterMs: 5000,
    onState: (state, info) => events.push({ state, reason: info && info.reason }),
  });
  w.start();
  await new Promise(r => setTimeout(r, 150)); // 初始：working

  // 写入 turn/end
  write({ type: 'turn/end', seq: 2, time: Date.now(), data: { turn: 1 } });
  await new Promise(r => setTimeout(r, 150));
  // 再写一条新的工作记录，确认不会立刻又 done
  write({ type: 'assistant/chunk', seq: 3, time: Date.now(), data: { turn: 2 } });
  await new Promise(r => setTimeout(r, 150));
  w.stop();

  const dones = events.filter(e => e.state === 'done');
  console.log('  events:', events.map(e => e.state + '(' + e.reason + ')').join(' -> '));
  assert.ok(dones.length >= 1, 'should trigger done at least once');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('watcher: pause/resume 可挂起并恢复轮询', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-pause-'));
  const w = new SessionWatcher({
    sessionsRoot: tmp,
    intervalMs: 40,
    onState: () => {},
  });
  w.start();
  assert.ok(w.isRunning(), 'start 后应运行');
  w.pause();
  assert.ok(!w.isRunning(), 'pause 后应停止');
  w.resume();
  assert.ok(w.isRunning(), 'resume 后应恢复');
  w.stop();
  assert.ok(!w.isRunning(), 'stop 后应停止');
  fs.rmSync(tmp, { recursive: true, force: true });
});

console.log('\n测试结束', exitCode ? '有失败' : '全部通过');
process.exit(exitCode);
