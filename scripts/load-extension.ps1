# Open the developer build for manual loading. Keep the running profile and tabs intact.
$ErrorActionPreference = "Stop"
$extPath = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\dist\yandex")).Path
$browser = @($env:LOCALAPPDATA, $env:ProgramFiles, [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")) |
  Where-Object { $_ } |
  ForEach-Object { Join-Path $_ "Yandex\YandexBrowser\Application\browser.exe" } |
  Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
  Select-Object -First 1
if (-not $browser) { throw "Yandex Browser not found. Open browser://extensions manually and load $extPath." }
Write-Output "In browser://extensions, enable Developer mode and choose Load unpacked > $extPath."
Write-Output "If this build is already installed, click Reload on Qwin."
Start-Process -FilePath $browser -ArgumentList "chrome://extensions/"
Start-Process -FilePath "$env:SystemRoot\explorer.exe" -ArgumentList ('/select,"{0}"' -f $extPath)
