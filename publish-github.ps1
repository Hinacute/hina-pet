# publish-github.ps1 — 发布日奈桌宠到 GitHub（公开仓库 + Release + 安装包）
# 用法：$env:GH_TOKEN="<你的PAT>"; .\publish-github.ps1
# 说明：本机 Steam++(Watt Toolkit) 把 github 域名劫持到 127.0.0.1 且对其 443 的
#       .NET 请求返回 503，所以 API 调用用 curl --resolve 直连真实 IP（走梯子 TUN），
#       git 推送用 git 自带协议（已验证可通）。
param(
  [string]$RepoName = "hina-pet",
  [string]$Tag = "v0.1.0"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$token = $env:GH_TOKEN
if (-not $token) { throw "缺少 GH_TOKEN 环境变量（GitHub PAT，repo 权限）" }

# 解析 api.github.com 真实地址（DNS 被梯子 fake-ip 劫持时返回 198.18.x.x，TUN 可路由）
function Get-RealIp([string]$hostname) {
  $ip = $null
  foreach ($srv in @('8.8.8.8', '1.1.1.1')) {
    try {
      $ip = (Resolve-DnsName $hostname -Server $srv -Type A -ErrorAction Stop | Where-Object { $_.IPAddress } | Select-Object -First 1).IPAddress
      if ($ip) { break }
    } catch { }
  }
  if (-not $ip) { $ip = $hostname }  # 解析失败则退回域名（系统解析）
  return $ip
}
$apiIp = Get-RealIp 'api.github.com'
$upIp  = Get-RealIp 'uploads.github.com'
Write-Host "api.github.com -> $apiIp, uploads.github.com -> $upIp"

# curl 封装：请求 GitHub REST API，返回解析后的 JSON
# 注意：PowerShell 5.1 向 curl.exe 传 JSON 参数时引号会被吞（GitHub 返回 "Problems parsing JSON"），
#       所以 body 一律写临时文件用 -d @file 传递。
function GhApi {
  param([string]$Method, [string]$Path, [string]$Body = $null)
  $url = "https://api.github.com$Path"
  $args = @('-s', '--resolve', "api.github.com:443:$apiIp",
    '-X', $Method,
    '-H', "Authorization: Bearer $token",
    '-H', 'Accept: application/vnd.github+json')
  $bodyFile = $null
  if ($Body) {
    $bodyFile = Join-Path $env:TEMP ("gh-body-" + [guid]::NewGuid().ToString('N') + ".json")
    [System.IO.File]::WriteAllText($bodyFile, $Body, [System.Text.UTF8Encoding]::new($false))
    $args += @('-H', 'Content-Type: application/json', '-d', "@$bodyFile")
  }
  $out = & curl.exe @args $url 2>$null
  if ($bodyFile) { Remove-Item $bodyFile -Force -ErrorAction SilentlyContinue }
  if ($LASTEXITCODE -ne 0) { throw "curl 失败($LASTEXITCODE): $($out -join ' ')" }
  if (-not $out) { return $null }
  try { return ($out -join "`n" | ConvertFrom-Json) } catch { throw "API 响应解析失败: $($out -join ' ')" }
}

# 1. 取用户名（注意：/user 端点偶发 503；取不到时从已建仓库列表推断）
$user = $null
try { $user = (GhApi -Method GET -Path '/user').login } catch { }
if (-not $user) {
  $repos = GhApi -Method GET -Path '/user/repos?per_page=5&sort=created'
  if ($repos -and $repos.Count -gt 0) { $user = $repos[0].owner.login }
  elseif ($repos) { $user = $repos.owner.login }
}
if (-not $user) { throw "无法确定 GitHub 用户名（/user 503 且仓库列表为空）" }
Write-Host "GitHub 用户: $user"

# 2. 创建公开仓库（已存在则跳过）
$repoPath = "/repos/$user/$RepoName"
try {
  $null = GhApi -Method GET -Path $repoPath
  Write-Host "仓库已存在: $RepoName"
} catch {
  $body = @{ name = $RepoName; description = "空崎日奈 · DeepSeek Harness 会话完成提醒桌宠（Electron）"; private = $false; auto_init = $false } | ConvertTo-Json -Compress
  $null = GhApi -Method POST -Path '/user/repos' -Body $body
  Write-Host "仓库已创建: $RepoName"
}

# 3. 推送代码（git 协议，已验证可通）
git -C $root remote remove origin 2>$null
git -C $root remote add origin "https://x-access-token:$token@github.com/$user/$RepoName.git"
git -C $root push -u origin HEAD:master 2>&1 | Out-Host
if ($LASTEXITCODE -ne 0) { throw "git push 失败" }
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
} | ConvertTo-Json -Compress

try {
  $rel = GhApi -Method POST -Path "/repos/$user/$RepoName/releases" -Body $relBody
  Write-Host "Release 已创建: $($rel.html_url)"
} catch {
  $rel = GhApi -Method GET -Path "/repos/$user/$RepoName/releases/tags/$Tag"
  Write-Host "Release 已存在，复用: $($rel.html_url)"
}

# 5. 上传安装包（uploads.github.com 也要 --resolve）
$assetName = [uri]::EscapeDataString($installer.Name)
$args = @('-s', '--resolve', "uploads.github.com:443:$upIp",
  '-X', 'POST',
  '-H', "Authorization: Bearer $token",
  '-H', 'Accept: application/vnd.github+json',
  '-H', 'Content-Type: application/octet-stream',
  '--data-binary', "@$($installer.FullName)",
  "https://uploads.github.com/repos/$user/$RepoName/releases/$($rel.id)/assets?name=$assetName")
$assetOut = & curl.exe @args 2>$null
if ($LASTEXITCODE -ne 0) { throw "上传失败($LASTEXITCODE): $($assetOut -join ' ')" }
$asset = ($assetOut -join "`n" | ConvertFrom-Json)
Write-Host "安装包已上传: $($asset.browser_download_url)"
Write-Host "`n全部完成: https://github.com/$user/$RepoName/releases"
