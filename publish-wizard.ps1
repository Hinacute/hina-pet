# publish-wizard.ps1 — GitHub 发布向导（交互式，token 只在本地输入，不进聊天记录）
# 用法：powershell -ExecutionPolicy Bypass -File .\publish-wizard.ps1
# 步骤：打开 token 创建页 -> 输入 token（隐藏输入）-> 校验 -> 执行发布（publish-github.ps1）
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host '============ 日奈桌宠 · GitHub 发布向导 ============' -ForegroundColor Cyan
Write-Host '将创建公开仓库 hina-pet 并发布 Release v0.1.0（附安装包 102MB）。'
Write-Host ''

Write-Host '【第 1/3 步】创建 GitHub Token' -ForegroundColor Yellow
Write-Host '马上会打开 GitHub 的 token 创建页面，请按下面步骤操作：'
Write-Host '  1. 如果未登录，先登录你的 GitHub 账号'
Write-Host '  2. Note（备注）随便填，如 hina-pet-publish'
Write-Host '  3. Expiration 有效期选 7 days 或自定义'
Write-Host '  4. 勾选 repo 权限（必选）'
Write-Host '  5. 点页面底部绿色按钮 Generate token'
Write-Host '  6. 复制生成的 ghp_ 开头的 token（注意：只显示这一次！）'
$null = Read-Host '`n按回车打开页面...'
Start-Process 'https://github.com/settings/tokens/new'

Write-Host ''
Write-Host '【第 2/3 步】输入 Token（输入时不显示，安全）' -ForegroundColor Yellow
$sec = Read-Host '粘贴 token' -AsSecureString
$token = [System.Net.NetworkCredential]::new('', $sec).Password
if ([string]::IsNullOrWhiteSpace($token)) { throw 'token 不能为空' }

Write-Host '正在校验 token...'
$headers = @{ Authorization = "Bearer $token"; Accept = 'application/vnd.github+json' }
try {
  $user = (Invoke-RestMethod -Uri 'https://api.github.com/user' -Headers $headers -TimeoutSec 15).login
  Write-Host ("验证通过：GitHub 用户 " + $user) -ForegroundColor Green
} catch {
  throw "token 无效或网络问题：$($_.Exception.Message)"
}

Write-Host ''
Write-Host '【第 3/3 步】确认并发布' -ForegroundColor Yellow
$ans = Read-Host '确认发布到【公开】仓库 hina-pet？(y/N)'
if ($ans -notin @('y', 'Y', 'yes', 'YES')) { Write-Host '已取消，未做任何改动。'; exit 0 }

$env:GH_TOKEN = $token
& (Join-Path $root 'publish-github.ps1')
$env:GH_TOKEN = ''
Write-Host ''
Write-Host '============ 发布完成 ============' -ForegroundColor Green
