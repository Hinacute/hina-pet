// settings.js — 设置持久化（settings.json）
// 默认写在模块目录（开发模式）；打包后 asar 内只读，必须由 main.js 调用 setPath()
// 指向 userData（app.getPath('userData')/settings.json）。
const fs = require('fs');
const path = require('path');

let settingsFile = path.join(__dirname, 'settings.json');

function setPath(file) {
  settingsFile = file;
}

function getPath() {
  return settingsFile;
}

const DEFAULTS = {
  scale: 1.0,          // 立绘/窗口缩放 0.5 ~ 2.0
  volume: 0.8,         // 语音音量 0 ~ 1
  soundEnabled: true,  // 音效开关
  voiceGroup: 'victory', // 完成语音组：victory | stage | random
  skin: 'default',     // 立绘：default | swimsuit | dress
};

function load() {
  try {
    if (fs.existsSync(settingsFile)) {
      const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      return { ...DEFAULTS, ...raw };
    }
  } catch (e) {
    console.error('[hina-pet] settings load error:', e.message);
  }
  return { ...DEFAULTS };
}

function save(partial) {
  const cur = load();
  const next = { ...cur, ...partial };
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(next, null, 2), 'utf8');
  } catch (e) {
    console.error('[hina-pet] settings save error:', e.message);
  }
  return next;
}

module.exports = { load, save, setPath, getPath, DEFAULTS, SETTINGS_FILE: settingsFile };
