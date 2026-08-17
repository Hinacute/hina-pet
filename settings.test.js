// 验证 settings 模块
const settings = require('./settings');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// setPath：切换到临时目录，验证读写隔离（打包后 settings 写到 userData）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hina-settings-'));
const tmpFile = path.join(tmp, 'settings.json');
settings.setPath(tmpFile);

// 先恢复默认，保证测试幂等（不依赖 settings.json 当前内容）
settings.save({ scale: 1.0, volume: 0.8, soundEnabled: true, voiceGroup: 'victory', skin: 'default' });

// 默认值
const d = settings.load();
assert.strictEqual(d.scale, 1.0);
assert.strictEqual(d.volume, 0.8);
assert.strictEqual(d.soundEnabled, true);
assert.strictEqual(d.voiceGroup, 'victory');
assert.strictEqual(d.skin, 'default');
console.log('PASS 默认值');

// 保存
const s1 = settings.save({ scale: 1.5, volume: 0.5, skin: 'swimsuit' });
assert.strictEqual(s1.scale, 1.5);
assert.strictEqual(s1.volume, 0.5);
assert.strictEqual(s1.skin, 'swimsuit');
assert.strictEqual(s1.soundEnabled, true); // 未改的保留
console.log('PASS 保存并合并');

// 重新加载（持久化）
const s2 = settings.load();
assert.strictEqual(s2.scale, 1.5);
assert.strictEqual(s2.voiceGroup, 'victory');
console.log('PASS 持久化');

// 恢复默认
settings.save({ scale: 1.0, volume: 0.8, skin: 'default', soundEnabled: true, voiceGroup: 'victory' });

// setPath 持久化到指定文件
assert.ok(fs.existsSync(tmpFile), 'setPath 后应写入指定文件');
const raw = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
assert.strictEqual(raw.scale, 1.0);
console.log('PASS setPath 写入指定路径');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('全部通过');
