// main.js — 桌宠主进程：透明置顶窗口、托盘、监视调度、设置
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, Notification } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { SessionWatcher } = require('./monitor');
const settings = require('./settings');

const SESSIONS_ROOT = path.join(os.homedir(), '.dsh', 'sessions');
const ASSETS = path.join(__dirname, 'assets');

// ---------- 运行配置 ----------
const config = {
  doneAfterMs: 30000,   // 兜底静默阈值（主判定靠 turn/end）
  intervalMs: 2000,     // 轮询间隔（内容级判定，2s 足够）
};

const BASE_W = 200;   // 紧凑窗口：贴合日奈立绘（200x280）+ 底部状态栏
const BASE_H = 300;

let win = null;
let settingsWin = null;
let tray = null;
let watcher = null;
let lastState = 'idle';
let lastSessionLabel = '';
let isPaused = false;

// 设置持久化路径：打包后 asar 内只读，必须写到 userData
settings.setPath(path.join(app.getPath('userData'), 'settings.json'));
let currentSettings = settings.load();

// 一次性迁移：开发版旧设置（项目根 settings.json）复制到 userData，不丢用户配置
(function migrateLegacySettings() {
  const legacy = path.join(__dirname, 'settings.json');
  try {
    if (!fs.existsSync(settings.getPath()) && fs.existsSync(legacy)) {
      fs.mkdirSync(path.dirname(settings.getPath()), { recursive: true });
      fs.copyFileSync(legacy, settings.getPath());
      console.log('[hina-pet] 已迁移旧设置 ->', settings.getPath());
    }
  } catch (e) {
    console.error('[hina-pet] settings migrate error:', e.message);
  }
})();

function iconImage(name) {
  const p = path.join(ASSETS, 'skins', name);
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : null;
}

function applyScale() {
  if (!win) return;
  const s = currentSettings.scale || 1;
  const w = Math.round(BASE_W * s);
  const h = Math.round(BASE_H * s);
  // 保持窗口中心不变（让内容从中心缩放，UI 不错位）
  const [cx, cy] = getWindowCenter();
  win.setBounds({ x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: w, height: h });
  win.webContents.send('pet:settings', currentSettings);
}

function getWindowCenter() {
  if (!win) return [0, 0];
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  return [x + w / 2, y + h / 2];
}

function createWindow() {
  win = new BrowserWindow({
    width: BASE_W,
    height: BASE_H,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.on('console-message', (event) => {
    const { level, message, lineNumber, sourceId } = event;
    if (level === 'error' || level === 3) console.log(`[renderer] ${message} (${sourceId}:${lineNumber})`);
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.error('[renderer gone]', details.reason);
  });

  win.once('ready-to-show', () => {
    const { screen } = require('electron');
    const wa = screen.getPrimaryDisplay().workArea;
    const [w, h] = win.getSize();
    win.setPosition(wa.x + wa.width - w - 24, wa.y + wa.height - h - 24);
    win.show();
    applyScale();
  });

  win.on('closed', () => { win = null; });
}

function createSettingsWindow() {
  if (settingsWin) { settingsWin.focus(); return; }
  console.log('[hina-pet] 打开设置窗口');
  const sw = new BrowserWindow({
    width: 440,
    height: 640,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: '日奈 · 设置',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin = sw;
  console.log('[hina-pet] 设置窗口 BrowserWindow 已创建, id=', sw.id);
  sw.loadFile(path.join(__dirname, 'renderer', 'settings.html'))
    .then(() => console.log('[hina-pet] 设置页面 loadFile 完成'))
    .catch(e => console.error('[hina-pet] 设置页面加载失败:', e));
  sw.webContents.on('did-finish-load', () => console.log('[hina-pet] 设置页面 did-finish-load'));
  sw.webContents.on('console-message', (event) => {
    const { level, message, lineNumber, sourceId } = event;
    if (level === 'error' || level === 3) console.log(`[settings-renderer] ${message} (${sourceId}:${lineNumber})`);
  });
  sw.on('closed', () => { settingsWin = null; console.log('[hina-pet] 设置窗口已关闭'); });
  sw.show();
  sw.focus();
}

function createTray() {
  const img = iconImage('hina_default_icon.webp');
  tray = new Tray(img || nativeImage.createEmpty());
  tray.setToolTip('日奈 · DSH 会话提醒');
  rebuildTrayMenu();
  tray.on('click', () => {
    if (win) {
      if (win.isVisible()) win.hide(); else win.show();
    }
  });
}

function rebuildTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: '日奈 · 会话提醒桌宠', enabled: false },
    { type: 'separator' },
    { label: '状态：' + stateLabel(lastState), enabled: false },
    { label: '会话：' + (lastSessionLabel || '无'), enabled: false },
    { type: 'separator' },
    { label: isPaused ? '▶ 恢复监视' : '⏸ 暂停监视', click: () => togglePause() },
    { label: '⚙️ 设置…', click: () => createSettingsWindow() },
    { label: '🎤 试听完成语音', click: () => win && win.webContents.send('pet:action', 'celebrate') },
    { type: 'separator' },
    { label: '打开 DSH 网页', click: () => shell.openExternal('http://127.0.0.1:3080') },
    { label: '退出', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

function stateLabel(s) {
  return { idle: '等待会话…', working: '会话进行中', done: '任务完成！' }[s] || s;
}

function togglePause() {
  isPaused = !isPaused;
  if (isPaused) watcher && watcher.stop();
  else watcher && watcher.start();
  rebuildTrayMenu();
}

function sendToRenderer(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function onWatcherState(state, info) {
  if (isPaused) return;
  lastState = state;
  if (info && info.session) {
    lastSessionLabel = path.basename(info.session.dir).replace(/^session-/, '').slice(0, 8);
  }
  rebuildTrayMenu();

  if (state === 'done') {
    console.log('[hina-pet] 判定回合完成，触发提醒 (', info && info.reason, ')');
    sendToRenderer('pet:state', { state: 'celebrate' });
    if (Notification.isSupported()) {
      new Notification({
        title: '空崎日奈 · 任务完成啦！',
        body: 'AI 这一轮已经完成了，快去查看结果吧～',
        icon: iconImage('hina_default_icon.webp') || undefined,
        silent: true,
      }).show();
    }
  } else if (state === 'working') {
    sendToRenderer('pet:state', { state: 'working', reason: info && info.reason });
  } else if (state === 'idle') {
    sendToRenderer('pet:state', { state: 'idle' });
  }
}

function startWatcher() {
  watcher = new SessionWatcher({
    sessionsRoot: SESSIONS_ROOT,
    intervalMs: config.intervalMs,
    doneAfterMs: config.doneAfterMs,
    onState: onWatcherState,
    onError: e => console.error('[hina-pet] watcher error:', e),
  });
  watcher.start();
  console.log('[hina-pet] 开始监视', SESSIONS_ROOT, '（内容级判定，turn/end 触发完成）');

  if (process.env.HINA_DEMO === '1') {
    console.log('[hina-pet] 演示模式：5 秒后模拟任务完成');
    setTimeout(() => {
      sendToRenderer('pet:state', { state: 'celebrate', demo: true });
      if (Notification.isSupported()) {
        new Notification({
          title: '空崎日奈 · 任务完成啦！（演示）',
          body: '这是完成提醒效果演示',
          icon: iconImage('hina_default_icon.webp') || undefined,
          silent: true,
        }).show();
      }
    }, 5000);
  }
}

// ---------- IPC ----------
ipcMain.on('pet:drag', (e, { x, y }) => {
  if (win) win.setPosition(Math.round(x), Math.round(y));
});
// 绝对定位拖拽：渲染层 mousemove 驱动（鼠标动了才调用）
// 主进程轮询兜底：drag-start 后每 16ms 采样鼠标，只在坐标变化时 setPosition
// （保证即使渲染层事件丢帧，窗口也平滑跟随；静止 1.2s 自动停止防跑飞）
let dragPolling = null;
let dragOffset = null;       // {ox, oy} 鼠标相对窗口偏移
let dragLastPos = null;
let dragIdleTicks = 0;
let dragWatcherPaused = false; // 拖拽期间临时挂起 watcher（避免其 2s 同步 tick 阻塞主进程）
function startDragPolling() {
  if (dragPolling || !win) return;
  // watcher 的同步 tick 会冻结主进程（zstd 解压），拖拽时先挂起它
  if (watcher && watcher.isRunning() && !dragWatcherPaused) {
    watcher.pause();
    dragWatcherPaused = true;
  }
  const { screen } = require('electron');
  const [wx, wy] = win.getPosition();
  const cur = screen.getCursorScreenPoint();
  dragOffset = { ox: wx - cur.x, oy: wy - cur.y };
  dragLastPos = null;
  dragIdleTicks = 0;
  dragPolling = setInterval(() => {
    if (!win) { stopDragPolling(); return; }
    const c = screen.getCursorScreenPoint();
    // 静止超时：鼠标连续 1.2s 未动 → 停止（防止 mouseup 丢失后窗口跑飞）
    if (dragLastPos && c.x === dragLastPos.x && c.y === dragLastPos.y) {
      dragIdleTicks++;
      if (dragIdleTicks >= 75) { stopDragPolling(); return; }
    } else {
      dragIdleTicks = 0;
    }
    dragLastPos = c;
    // 只在坐标变化时设置窗口位置（避免无谓 setPosition 开销）
    const tx = c.x + dragOffset.ox;
    const ty = c.y + dragOffset.oy;
    const [cx, cy] = win.getPosition();
    if (tx !== cx || ty !== cy) win.setPosition(tx, ty);
  }, 16);
  if (dragPolling.unref) dragPolling.unref();
}
function stopDragPolling() {
  if (dragPolling) { clearInterval(dragPolling); dragPolling = null; }
  dragOffset = null;
  dragLastPos = null;
  dragIdleTicks = 0;
  // 恢复 watcher（仅当用户未手动暂停监视时）
  if (dragWatcherPaused && watcher && !isPaused) {
    watcher.resume();
  }
  dragWatcherPaused = false;
}
ipcMain.on('pet:drag-start', startDragPolling);
ipcMain.on('pet:drag-end', stopDragPolling);
// 渲染层事件驱动路径：直接设位置（主进程轮询会覆盖，两者效果一致）
ipcMain.on('pet:drag-to', (e, { x, y }) => {
  if (win) win.setPosition(Math.round(x), Math.round(y));
});
ipcMain.handle('pet:get-window-pos', () => {
  if (!win) return { x: 0, y: 0 };
  const [x, y] = win.getPosition();
  return { x, y };
});
// 拖拽诊断：一次性快照主进程坐标系（排查 DPI/空间不一致）
ipcMain.handle('pet:diag', () => {
  if (!win) return JSON.stringify(null);
  const { screen } = require('electron');
  const cursor = screen.getCursorScreenPoint();
  const pos = win.getPosition();
  const size = win.getSize();
  const dm = screen.getDisplayMatching({ x: cursor.x, y: cursor.y, width: 1, height: 1 });
  const out = {
    cursor: { x: cursor.x, y: cursor.y },
    winPos: { x: pos[0], y: pos[1] },
    winSize: { w: size[0], h: size[1] },
    cursorInsideWin:
      cursor.x >= pos[0] && cursor.x < pos[0] + size[0] &&
      cursor.y >= pos[1] && cursor.y < pos[1] + size[1],
    displays: screen.getAllDisplays().map(d => ({
      id: d.id,
      bounds: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
      workArea: { x: d.workArea.x, y: d.workArea.y, width: d.workArea.width, height: d.workArea.height },
      scaleFactor: d.scaleFactor,
    })),
    cursorDisplayScale: dm ? dm.scaleFactor : null,
    primaryScale: screen.getPrimaryDisplay().scaleFactor,
    zoom: win.webContents.getZoomFactor(),
  };
  return JSON.stringify(out);
});
ipcMain.on('pet:hide', () => win && win.hide());
ipcMain.on('pet:quit', () => app.quit());
ipcMain.on('pet:open-settings', () => createSettingsWindow());

ipcMain.handle('pet:get-config', () => ({
  sessionsRoot: SESSIONS_ROOT,
  doneAfterMs: config.doneAfterMs,
  hasVoice: fs.existsSync(path.join(ASSETS, 'voice', 'jp')),
  settings: currentSettings,
}));

ipcMain.handle('pet:get-settings', () => currentSettings);
ipcMain.handle('pet:save-settings', (e, partial) => {
  currentSettings = settings.save(partial);
  applyScale();            // 尺寸变化即时生效
  if (win) win.webContents.send('pet:settings', currentSettings);
  if (settingsWin) settingsWin.webContents.send('pet:settings', currentSettings);
  return currentSettings;
});

// 渲染层请求播放语音（从 assets/voice 白名单内）
ipcMain.handle('pet:voice-list', () => {
  const jpDir = path.join(ASSETS, 'voice', 'jp');
  if (!fs.existsSync(jpDir)) return [];
  return fs.readdirSync(jpDir)
    .filter(f => /\.(ogg|mp3)$/i.test(f))
    .sort();
});

// ---------- 生命周期 ----------
app.whenReady().then(() => {
  createWindow();
  createTray();
  startWatcher();

  // 调试辅助：HINA_OPEN_SETTINGS=1 时启动即打开设置窗口
  if (process.env.HINA_OPEN_SETTINGS === '1') {
    setTimeout(() => createSettingsWindow(), 2000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // 常驻：不退出
});
