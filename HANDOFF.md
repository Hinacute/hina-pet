# 空崎日奈 · DSH 会话提醒桌宠 —— 全量交接文档（v5）

> 生成：2026-08-17 深夜（**全部完成，已发布 GitHub**）
> 新会话直接说"继续做日奈桌宠，读 D:\技能获取\hina-pet\HANDOFF.md"

## 〇、发布结果（已完成）

- **仓库**：https://github.com/Hinacute/hina-pet（公开，默认分支 master，5 commits）
- **Release v0.1.0**：https://github.com/Hinacute/hina-pet/releases/tag/v0.1.0
- **安装包**：`Hina-Pet.Setup.0.1.0.exe`（102.4MB，下载直链
  https://github.com/Hinacute/hina-pet/releases/download/v0.1.0/Hina-Pet.Setup.0.1.0.exe）
- 本地 git remote 已指向 https://github.com/Hinacute/hina-pet.git（无明文 token）
- 重新发布：`$env:GH_TOKEN="<新PAT>"; .\publish-github.ps1`（脚本已修好：curl --resolve 绕过
  Steam++ hosts 劫持、body 用 -d @file 规避 PS5.1 引号坑、用户名从 /user/repos 推断）

## 一、项目定位

《蔚蓝档案》**空崎日奈（风纪委员长）**形象 Windows 桌面宠物，自动监视
**DeepSeek Harness** 会话，AI 每轮回答完成（turn/end）时触发提醒
（跳跃动画 + 日奈日配语音 + 系统通知）。

**技术栈**：Electron（主进程 main.js + 渲染层 renderer/）+ Node v24
**项目根**：`D:\技能获取\hina-pet\`
**启动**：`npm start` ｜ 演示 `$env:HINA_DEMO="1"; npm start` ｜ 测试 `npm test`
**安装版**：`dist/Hina-Pet Setup 0.1.0.exe`（NSIS，含桌面/开始菜单快捷方式，设置存 `%APPDATA%/Hina-Pet/`）

## 二、文件结构（全部就位，测试全过）

| 文件 | 作用 |
|---|---|
| `main.js`（356行） | 主进程：透明置顶窗口、托盘、监视调度、通知、设置窗口、拖拽轮询、pet:diag 诊断 |
| `monitor.js`（321行） | 会话监视 v2：解析 session.jsonl.zstd（**尾部帧解压**），turn/end 内容级判定 |
| `monitor.test.js` | **14 项**单测全过（含 zstd 多帧/半帧容错、watcher pause/resume） |
| `settings.js` + `settings.test.js` | 设置持久化（**setPath 可重定向，打包写 userData**），4 项测试全过 |
| `preload.js` | contextBridge 桥接 |
| `renderer/pet.js`（237行） | 渲染层：状态机/气泡/动画/语音/交互/拖拽启停 |
| `renderer/pet.css`（241行） | 紧凑布局 + CSS 变量缩放（--pet-scale 只缩立绘）+ 动画 |
| `renderer/settings.html`+`settings.js` | 设置面板：实时预览/大小/立绘/音量/音效 |
| `assets/voice/` | 74 条语音（72 日配 + 春节/中秋中配），manifest.json + subtitles.txt |
| `assets/skins/` | 3 套皮肤 × 4 尺寸（原版10004/泳装10022/礼服10086） |
| `agent-critter-ref/` | 参考源码（Rust 桌宠，webview.rs/daemon.rs/state.rs） |
| `petdex-dsh-ref/` | Petdex 官方 DSH 集成源码（dsh-normalize.js/sprite.zig） |
| `tools/drag-diag.mjs` | 拖拽验证工具：CDP 连 9223 + PowerShell 真鼠标，产出 tools/debug/ |
| `build/icon.png` | 构建图标（512×512，electron-builder 用） |
| `publish-github.ps1` | GitHub 发布脚本（建仓库/推送/Release/上传安装包，token 走 GH_TOKEN） |

## 三、判定逻辑（已验证可靠，无需再动）

- DSH 会话文件：`C:\Users\Hina\.dsh\sessions\<工作区>\<会话ID>\session.jsonl.zstd`
- fzstd 解压 → 解析尾部 60 条 → 看 type：
  - `turn/end`（seq 推进）→ **done 完成**，触发提醒
  - `assistant/chunk`/`reasoning-chunks`/`tool/*`/`step/*` → working
  - 无会话 → idle；兜底静默 30s
- `tool-call-chunks` 用 seq0、其他用 seq（都要兼容）
- done 防重复：同 turnEndSeq 只报一次，30s 内不重报

## 四、设置功能（已验证）

- 入口：右下角 ⚙ 按钮 / 底部状态栏点击 / 托盘"设置" / **右键日奈直接开设置窗口**
- 设置项：scale(0.5-2.0)/volume/soundEnabled/voiceGroup(victory|stage|random)/skin
- 持久化 settings.json，改动即时生效
- 设置窗口有**实时预览**（立绘随 scale/skin 变化）

## 五、拖拽问题（✅ 已解决，2026-08-17）

### 用户反馈（2026-08-16 深夜）
> "一开始拖动很丝滑，然后中途会卡顿；对话框还是会往上跑"

### 根因（实测确认，与 DPI 无关！）
**watcher 每 2 秒在主进程同步做全量 fzstd 解压**（DSH 会话文件逐条追加 zstd 帧，2500+
小帧，纯 JS 解压器对 0.66MB 文件要 **950~1120ms**）。期间主进程事件循环冻结 → 16ms 拖拽轮询
`setInterval` 停摆 → 窗口停住（"卡顿一下"）→ 恢复后按当前光标位置一次补跳（"往上跑"/跳位）。
CDP+SetCursorPos 实测到采样间隙 689ms 的主进程阻塞，与症状吻合。排查过的假说：
DPI 坐标系不一致（实测 gain≈1.0、按下无跳位，**排除**）、轮询节拍冲突（次要）。

### 修复（两处，互不依赖）
1. **monitor.js 尾部帧解压**：`decompressTail()` 只解压文件尾部 ~64KB 窗口内最后几个
   完整 zstd 帧（半帧/误命中跳过，失败回退全量解压）。**1100ms → 4~6ms（约 200 倍）**。
   `findTailFrameStarts` 从末尾向前扫 magic(0x28B52FFD)。
2. **main.js 拖拽期间暂停 watcher**：`startDragPolling` → `watcher.pause()`（isRunning 才停），
   `stopDragPolling` → `watcher.resume()`（用户手动暂停监视 `isPaused` 时不误恢复）。双保险。

### 实测验证（tools/drag-diag.mjs）
- 启动：`npx electron . --remote-debugging-port=9223`，脚本 CDP 连 9223 + PowerShell 真鼠标
- 60 步拖拽：跟随误差平均 1.49px / 最大 4px，终点偏差 (0,0)px，无停滞段
- 180 步向上长拖拽（watcher 运行 + DSH 文件实时增长）：gain 1.006，误差平均 1.10px，
  终点偏差 (0,0)px，采样间隙最大 25ms（原 689ms）
- 按下瞬间无跳位；按住不动窗口不动
- 用法：`node tools/drag-diag.mjs space|press|hold|sweep [steps dx dy stepMs]`

### 结论
v3~v5 的"卡顿 + 跳位"同一根因（主进程阻塞），现已消除；抓取点偏移全程精确保持。
当前方案保留：主进程 16ms 轮询 + 坐标变化才 setPosition + 静止 1.2s 自动停。
不再需要 CSS `-webkit-app-region: drag`（会吞点击事件，且实测轮询已足够顺滑）。

## 六、其他待办（低优先级）

1. **语音重名覆盖**：`战斗_战斗喊叫`×3、`战斗_特殊载具`×2 命名冲突只存了 1 个，
   manifest 74 条但 jp 目录 69 文件（4 个 mp3 + 65 个 ogg）。修复需重抓 gamekee。
2. Petdex 桌面应用（备用对照）：`petdex-setup.exe` 双击运行，hook 在 127.0.0.1:7777；
   自制日奈精灵在 `~/.petdex/pets/hina/`（1536×2288 V2），active_pet 已设 hina。
3. monitor.js classify 有历史遗留分支（no-new-data-continue 等），可简化。
4. 可选项：watcher 改用 worker_thread（当前尾部解压已 4~6ms，非必需）。

## 六·五、浏览器控制插件（全局，2026-08-17 已配置）

用户此前会话下载的"控制浏览器的插件"= **playwright-core**（DSH 环境已可全局使用）：
- **工具**：`%USERPROFILE%\.dsh\browser-tools\browser.mjs`（playwright-core + 系统 Edge，
  open/shot/text/eval/search/close 全部实测可用；`BROWSER_HEADLESS=1` 可切无头）
- **Skill**：`%USERPROFILE%\.dsh\skills\browser-control\SKILL.md`（已被 DSH 全局收录，
  任何会话"上网/开网页/截图/搜索"自动加载）
- 用途：需要打开网页/截图/读页面/在线搜索时直接调 browser.mjs，无需再下载浏览器

## 七、环境备注（2026-08-17 实测更新）

- **实际 DPI = 150%（scaleFactor 1.5）**，非旧记的 115%；显示 2560×1600（1707×1067 DIP）
- **坐标系实测一致**：`screen.getCursorScreenPoint()` / `win.getPosition()` / `setPosition`
  都是 DIP，PowerShell SetCursorPos（非 DPI 感知进程）的虚拟坐标与 DIP 1:1 映射
- **npm 装 electron-builder 会卡死（直连官方源）**：必须 `--registry=https://registry.npmmirror.com`
- electron-builder 二进制下载：`ELECTRON_BUILDER_BINARIES_MIRROR` / `ELECTRON_MIRROR` 指向 npmmirror
- 7-Zip：`C:\Program Files\7-Zip\7z.exe`
- 桌面截图：hina_pet_v5.png（紧凑布局）、hina_settings_v3.png、petdex_hina.png
- 依赖：playwright-core / fzstd / sharp / electron / electron-builder（都在 node_modules）
- DSH Web 在 http://127.0.0.1:3080；会话存储 C:\Users\Hina\.dsh\sessions
- 调试启动：`npx electron . --remote-debugging-port=9223`（CDP 供 tools/drag-diag.mjs 用）
- main.js 有 `pet:diag` IPC（主进程坐标/DPI 快照），preload 暴露 `window.hina.diag()`
