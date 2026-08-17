# 空崎日奈 · DSH 会话提醒桌宠

一个以《蔚蓝档案》空崎日奈（风纪委员长）形象制作的桌面宠物，用于自动监视
**DeepSeek Harness** 的会话活动：AI 正在输出时安静待机，每轮回答完成时
跳跃庆祝、弹出气泡、播放日奈的胜利语音并发送 Windows 系统通知。

## 功能

- 🖥️ **透明置顶桌宠**：无边框、始终置顶、JS 拖拽（16ms 节流，不卡鼠标）
- 🧠 **内容级完成判定**：直接解析 DSH 会话文件（`session.jsonl.zstd`），
  检测 **`turn/end` 回合结束标记**——AI 每完成一轮回答立即提醒，不靠猜静默时间
- ✨ **三种状态动画**：
  - 待机（idle）：呼吸浮动 + 随机日奈台词气泡
  - 工作中（working）：轻微晃动 + 状态灯亮黄闪烁
  - 任务完成（celebrate）：跳跃庆祝 + 彩纸粒子 + 气泡"搞定啦！"
- 🖱️ **单击互动**（参考 agent-critter）：点头部=摸头反应，点身体=随机动作+台词
- 🖱️ **双击**：显示当前会话状态
- 📋 **右键菜单**（参考 agent-critter）：立绘切换 / 大小调节 / 语音开关 /
  试听 / 完整设置 / 退出，5 秒自动隐藏（hover 保持）
- 🔊 **胜利语音**：播放日奈的战斗胜利 / 关卡完成日配语音（来自 GameKee 图鉴，
  日配广桥凉）
- ⚙️ **设置面板**（托盘菜单"设置"、右键菜单"完整设置"或点 ⚙ 按钮）：
  - 🔍 **大小**：桌宠缩放 50% ~ 200%
  - 🖼️ **立绘**：原版 / 泳装 / 礼服 一键切换
  - 🔊 **音效**：完成语音开关、音量滑杆、语音组（胜利 / 关卡完成 / 随机）
  - 所有设置即时生效并持久化到 `settings.json`
- 🔔 **系统通知**：完成时弹 Windows 通知
- 🍱 **系统托盘**：状态/会话显示、暂停/恢复、设置、试听语音、打开 DSH、退出

## 使用

### 方式一：安装版（推荐，已打包）

下载 `dist/Hina-Pet Setup 0.1.0.exe`，运行安装。装完自动在桌面和开始菜单创建
**「日奈 · 会话提醒」**快捷方式。设置保存在 `%APPDATA%/Hina-Pet/settings.json`。

### 方式二：源码运行（开发）

```bash
cd D:\技能获取\hina-pet
npm start
```

托盘图标（日奈头像）右键打开菜单；单击托盘图标显示/隐藏桌宠。

### 演示模式（不等待真实会话，直接看完成效果）

```bash
$env:HINA_DEMO = "1"; npm start
```

启动 5 秒后自动触发一次"任务完成"演示（动画 + 语音 + 通知）。

## 构建安装包

```bash
npm install            # 首次
npm run dist           # 产出 dist/Hina-Pet Setup 0.1.0.exe（NSIS 安装版）
npm run dist:dir       # 快速验证：只出解包目录，不生成安装器
```

构建需要联网下载 electron 与 NSIS 工具（首次约 1-3 分钟）。图标源文件在
`assets/skins/hina_default_icon.webp`，构建图标 `build/icon.png`（512×512）。

## 完成判定原理（v2）

DSH 会把每次交互流式写入 `session.jsonl.zstd`（zstd 压缩的 JSONL），每条记录
带 `seq` 序号、`time` 时间戳和 `type` 类型：

| 记录类型 | 含义 | 判定 |
|---|---|---|
| `turn/end` | **回合结束**（AI 完整回答完一轮） | ✅ 判定完成，立即提醒 |
| `assistant/chunk` / `reasoning-chunks` / `tool-call-chunks` / `text-chunks` | AI 正在输出/思考/调工具 | 工作中 |
| `tool/call` / `tool/result` / `step/start` / `step/end` | 工具执行中 | 工作中 |
| `user/message` 等非活动记录 | 等待输入 | 按最近写入时间兜底 |

桌宠每 2 秒解压并解析会话文件尾部记录，检测到**新的** `turn/end`（序号推进）
即触发完成提醒；同一回合的 `turn/end` 不会重复提醒。

## 设置项（settings.json）

| 键 | 默认 | 说明 |
|---|---|---|
| `scale` | 1.0 | 桌宠大小 0.5 ~ 2.0 |
| `volume` | 0.8 | 语音音量 0 ~ 1 |
| `soundEnabled` | true | 完成时是否播放语音 |
| `voiceGroup` | victory | 完成语音组：`victory` / `stage` / `random` |
| `skin` | default | 立绘：`default` / `swimsuit` / `dress` |

`doneAfterMs`（兜底静默阈值，默认 30s）在 `main.js` 顶部 `config` 中配置。

## 素材（已内置）

- **语音** `assets/voice/`：74 条（72 条日配 + 春节/中秋 2 条中配），
  来自 GameKee 日奈图鉴（`gamekee.com/ba/59934`），每条带中文字幕
  （`assets/voice/subtitles.txt` + `manifest.json`）
- **立绘** `assets/skins/`：原版（10004）/ 泳装（10022）/ 礼服（10086）
  三个版本的 portrait / collection / lobby / icon，来自 [SchaleDB](https://github.com/HeartyYF/SchaleDB)

## 测试

```bash
npm test   # 监视逻辑 + 设置模块单元测试（无需启动 Electron）
```

## 项目结构

```
hina-pet/
├── main.js          # 主进程：窗口/托盘/监视调度/通知/设置窗口
├── monitor.js       # 会话监视模块（内容级判定：turn/end，zstd 尾部帧解压）
├── monitor.test.js  # 监视逻辑单元测试（14 项）
├── settings.js      # 设置持久化（userData/settings.json，setPath 可重定向）
├── settings.test.js # 设置模块测试
├── preload.js       # 安全桥接
├── renderer/        # 桌宠界面 + 设置面板（index/pet.* + settings.*）
├── assets/          # 语音 + 立绘素材
├── build/           # electron-builder 构建资源（icon.png）
├── tools/           # 拖拽验证工具（CDP + 真鼠标，产出 tools/debug/）
└── dist/            # 打包输出（安装包）
```

## 已知说明

- 判定基于 DSH 会话文件内容，**每轮回答完成即提醒**；若你的工作流希望"整个
  会话结束才提醒一次"，可在设置中把语音组之外的逻辑后续再加（或反馈需求）。
- 春节/中秋语音只有中配（国服节日语音无日配），其余全部为日配。
- 语音文件为 .ogg（多数）/ .mp3（回忆大厅），Electron 内置 Chromium 均支持播放。
