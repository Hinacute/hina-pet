# 进度存档（2026-08-17 深夜 · 全部完成，已发布 GitHub）

## 当前状态一句话
日奈桌宠**全部完成并已发布**：功能 + 拖拽修复 + NSIS 安装版打包 + **GitHub 公开仓库
Hinacute/hina-pet（Release v0.1.0 附安装包）** + 浏览器控制插件全局配置。

## 发布结果
- 仓库：https://github.com/Hinacute/hina-pet （公开，默认分支 master）
- Release：https://github.com/Hinacute/hina-pet/releases/tag/v0.1.0
- 安装包：Hina-Pet.Setup.0.1.0.exe（102.4MB，sha256 4c9b47ee...bc62）

## 发布过程中的坑（已解决，脚本已修复可复用）
1. **Steam++(Watt Toolkit) 劫持 hosts**：github 域名→127.0.0.1，其 443 对 .NET/curl 请求 503
   → 用 `curl --resolve api.github.com:443:<IP>` 直连（IP 用 `Resolve-DnsName -Server 8.8.8.8` 拿，梯子 TUN fake-ip 198.18.x.x 可路由）
2. **GitHub API 偶发 503**（/user 端点）：`/rate_limit` 200 证明 token 有效；取用户名改从
   `/user/repos` 列表推断
3. **PowerShell 5.1 传 JSON 给 curl 引号被吞**（"Problems parsing JSON"）→ body 写临时文件 `-d @file`
4. **中文参数传 curl 编码损坏** → description 用英文或文件传

## 上一轮完成
- NSIS 打包（settings→userData、依赖瘦身、图标）、浏览器控制插件全局配置、发布脚本

## 上一轮（2026-08-17 上午）：拖拽问题已解决
用户反馈："一开始拖动很丝滑，然后中途会卡顿；对话框还是会往上跑"
- **根因**（实测确认，非 DPI）：watcher 每 2 秒在主进程同步全量 fzstd 解压
  （0.66MB 文件 950~1120ms）→ 主进程冻结 → 16ms 拖拽轮询停摆（卡顿）→ 恢复后跳位（往上跑）
- **修复**：① monitor.js 尾部帧解压（1100ms → 4~6ms，约 200 倍）② 拖拽期间暂停 watcher
- **验证**：CDP+SetCursorPos 真鼠标，60 步/180 步拖拽误差 ~1.5px、终点偏差 (0,0)px、无主进程阻塞
- 测试 14（monitor）+ 4（settings）项全过

## 本轮（深夜）：打包 + 浏览器插件 + GitHub 准备
1. **打包为安装版**：electron-builder 26.15.3 → `dist/Hina-Pet Setup 0.1.0.exe`（102.4 MB）
   - settings 持久化改 `%APPDATA%/Hina-Pet/settings.json`（setPath + 旧设置迁移）
   - 运行时依赖瘦身为仅 fzstd（playwright-core/sharp 移 devDependencies）
   - 构建图标 `build/icon.png`（512×512，来自 hina_default_icon.webp）
   - 验证闭环：静默安装 → 桌面+开始菜单快捷方式 ✓ → 启动 ✓ → 卸载清理 ✓
2. **GitHub 发布准备**：git 仓库已建（2 commits）、.gitignore、README 更新、
   `publish-github.ps1`（创建公开仓库 + push + Release v0.1.0 + 上传安装包，token 走环境变量）
3. **浏览器控制插件（全局）**：
   - 工具：`%USERPROFILE%\.dsh\browser-tools\browser.mjs`（playwright-core + 系统 Edge，
     open/shot/text/eval/search/close 全部实测可用）
   - skill：`%USERPROFILE%\.dsh\skills\browser-control\SKILL.md`（已被 DSH 全局收录）
   - 以后任何会话"上网/开网页/截图/搜索"直接调 browser.mjs

## 待办
1. **GitHub 发布**：用户提供 PAT → 跑 `$env:GH_TOKEN="..."; .\publish-github.ps1`
2. 低优先级：语音重名覆盖、monitor.js 简化、Petdex 对照

## 环境备注
- npm 直连 registry.npmjs.org 装 electron-builder 会卡死 → **用 `--registry=https://registry.npmmirror.com`**
- electron-builder 二进制下载：`ELECTRON_BUILDER_BINARIES_MIRROR` / `ELECTRON_MIRROR` 指向 npmmirror

## 完整上下文
**新会话读 `D:\技能获取\hina-pet\HANDOFF.md` 即可无缝继续。**
