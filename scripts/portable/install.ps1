# Registers the Qwin native host for Yandex Browser at wherever this folder was unzipped.
# Re-run after moving the folder: the registry stores an absolute path.
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$hostDir = Join-Path $root "src\native_host"

# Files extracted by Explorer carry Mark-of-the-Web; the browser launching a blocked
# .exe/.bat as the native host can fail silently.
Get-ChildItem -LiteralPath $root -Recurse -File | Unblock-File

& (Join-Path $hostDir "register-host.ps1") -Browser yandex `
  -ManifestPath (Join-Path $hostDir "com.qwin.video_downloader.yandex.json") `
  -InstallDir $hostDir

$extDir = Join-Path $root "extension"
$yandexExe = @(
  (Join-Path $env:LOCALAPPDATA "Yandex\YandexBrowser\Application\browser.exe"),
  (Join-Path $env:ProgramFiles "Yandex\YandexBrowser\Application\browser.exe"),
  (Join-Path ${env:ProgramFiles(x86)} "Yandex\YandexBrowser\Application\browser.exe")
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1

if (-not $yandexExe) {
  Write-Warning "Yandex Browser not found in standard locations."
  Write-Output "Native host registered. Load the extension manually in Yandex:"
  Write-Output "  1. Open browser://extensions -> enable Developer mode"
  Write-Output "  2. Load unpacked -> $extDir"
  exit 0
}

# Shortcut keeps --load-extension active on future launches without touching HMAC-protected Preferences.
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "Yandex Browser (Qwin).lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $yandexExe
$shortcut.Arguments = "--load-extension=`"$extDir`""
$shortcut.WorkingDirectory = Split-Path -Parent $yandexExe
$shortcut.IconLocation = "$yandexExe,0"
$shortcut.Save()

# Running browser.exe ignores --load-extension on a second launch; restart it so the flag applies.
Get-Process -Name "browser" -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -eq $yandexExe } |
  Stop-Process -Force
Start-Sleep -Seconds 1

Start-Process -FilePath $yandexExe -ArgumentList @(
  "--load-extension=`"$extDir`"",
  "--no-first-run",
  "--no-default-browser-check"
)

Write-Output ""
Write-Output "Native host registered and Yandex Browser launched with Qwin loaded."
Write-Output "Desktop shortcut created: $shortcutPath"
Write-Output "Use that shortcut to keep Qwin loaded on future launches."
