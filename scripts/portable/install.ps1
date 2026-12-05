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

Write-Output ""
Write-Output "Native host registered. Now load the extension:"
Write-Output "  1. Open browser://extensions in Yandex Browser"
Write-Output "  2. Turn on Developer mode"
Write-Output "  3. Load unpacked -> $(Join-Path $root 'extension')"
Write-Output "  4. Restart Yandex Browser"
