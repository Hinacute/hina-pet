# publish-github.ps1 — 发布日奈桌宠到 GitHub（公开仓库 + Release + 安装包）
# 用法：$env:GH_TOKEN="<你的PAT>"; .\publish-github.ps1
# 需要：git、网络。仓库名 hina-pet（公开），Release v0.1.0 附 NSIS 安装包。
param(
  [string]$RepoName = "hina-pet",
  [string]$Tag = "v0.1.0"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$token = $env:GH_TOKEN
if (-not $token) { throw "缺少 GH_TOKEN 环境变量（GitHub PAT，repo 权限）" }

$headers = @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json" }
$api = "https://api.github.com"

# 1. 取用户名
$user = (Invoke-RestMethod -Uri "$api/user" -Headers $headers).login
Write-Host "GitHub 用户: $user"

# 2. 创建公开仓库（已存在则跳过）
$repoUrl = "$api/repos/$user/$RepoName"
try {
  $null = Invoke-RestMethod -Uri $repoUrl -Headers $headers
  Write-Host "仓库已存在: $RepoName"
} catch {
  $body = @{ name = $RepoName; description = "空崎日奈 · DeepSeek Harness 会话完成提醒桌宠（Electron）"; private = $false; auto_init = $false } | ConvertTo-Json
  $null = Invoke-RestMethod -Method Post -Uri "$api/user/repos" -Headers $headers -Body $body
  Write-Host "仓库已创建: $RepoName"
}

# 3. 推送代码（用 token 内联，不写进 remote 配置明文）
git -C $root remote remove origin 2>$null
git -C $root remote add origin "https://x-access-token:$token@github.com/$user/$RepoName.git"
git -C $root push -u origin HEAD:master 2>&1 | Out-Host
git -C $root remote set-url origin "https://github.com/$user/$RepoName.git"  # 去掉明文 token
Write-Host "代码已推送: https://github.com/$user/$RepoName"

# 4. 创建 Release v0.1.0
$installer = Get-ChildItem "$root\dist" -Filter "*.exe" | Where-Object { $_.Name -notmatch 'uninstaller' } | Select-Object -First 1
if (-not $installer) { throw "dist 下没找到安装包" }
Write-Host "安装包: $($installer.Name) ($([math]::Round($installer.Length/1MB,1)) MB)"

$relBody = @{
  tag_name = $Tag
  name = "Hina-Pet $Tag"
  body = @"
# 空崎日奈 · DSH 会话提醒桌宠 $Tag

《蔚蓝档案》空崎日奈（风纪委员长）形象的 Windows 桌面宠物，监视 DeepSeek Harness 会话，AI 每轮回答完成时跳跃庆祝 + 日奈日配语音 + 系统通知。

## 安装
下载 Hina-Pet Setup $($Tag.TrimStart('v')).exe 运行，装完自动创建桌面/开始菜单快捷方式「日奈 · 会话提醒」。

## 功能
- 透明置顶桌宠，可拖拽（已修复拖拽卡顿/跳位）
- 内容级完成判定（解析 session.jsonl.zstd 的 turn/end，不靠猜静默时间）
- 单击互动 / 右键设置 / 托盘常驻
- 3 套立绘（原版/泳装/礼服）+ 74 条日配语音
- 设置即时生效（大小/音量/语音组/皮肤）

## 开发
npm start 源码运行；npm run dist 重新打包；npm test 跑测试。
"@
} | ConvertTo-Json
try {
  $rel = Invoke-RestMethod -Method Post -Uri "$api/repos/$user/$RepoName/releases" -Headers $headers -Body $relBody
  Write-Host "Release 已创建: $($rel.html_url)"
} catch {
  # tag 已存在则复用
  $rel = Invoke-RestMethod -Uri "$api/repos/$user/$RepoName/releases/tags/$Tag" -Headers $headers
  Write-Host "Release 已存在，复用: $($rel.html_url)"
}

# 5. 上传安装包
$uploadUrl = "https://uploads.github.com/repos/$user/$RepoName/releases/$($rel.id)/assets?name=$([uri]::EscapeDataString($installer.Name))"
$asset = Invoke-RestMethod -Method Post -Uri $uploadUrl -Headers @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json" } -ContentType "application/octet-stream" -InFile $installer.FullName
Write-Host "安装包已上传: $($asset.browser_download_url)"
Write-Host "`n全部完成: https://github.com/$user/$RepoName/releases"
