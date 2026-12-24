<#
.SYNOPSIS
  Build dist/qwin-portable.zip: a fully offline Yandex install for another Windows x64 PC.

.DESCRIPTION
  The zip holds the built extension, the native host source, the helper tools and an
  embeddable CPython with every pip dependency preinstalled, so the target needs no
  Python, no Node, no clone and no internet. Layout mirrors the repo because
  yt_dlp_dependencies.PROJECT_ROOT resolves tools/ as <root>/tools relative to
  <root>/src/native_host:

    qwin-portable/
      extension/          dist/yandex  (Load unpacked)
      src/native_host/    host source + qwin_video_host.bat
      tools/              aria2c.exe, N_m3u8DL-RE.exe (copied from this machine's tools/)
      python/             embeddable CPython + Lib/site-packages
      install.bat         starts install.py with the embedded interpreter
      verify.bat          checks the installed helper and the Yandex connection

  Embedded Python, not PyInstaller: the host shells out to `sys.executable -m yt_dlp`,
  which a frozen exe cannot do. Run on the build machine, which needs internet once.
#>
param(
  [string]$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path $RootDir).Path
$dist = Join-Path $root "dist"
$stage = Join-Path $dist "qwin-portable"
$zip = Join-Path $dist "qwin-portable.zip"
$cache = Join-Path $dist ".cache"

# Embedded Python must match the interpreter pip resolves wheels for.
$pyInfo = (python -c "import platform,struct;print(platform.python_version(), struct.calcsize('P')*8)").Split(" ")
if ($LASTEXITCODE -ne 0) { throw "python not on PATH" }
$pyVersion = $pyInfo[0]
if ($pyInfo[1] -ne "64") { throw "Need 64-bit Python to build an amd64 bundle (got $($pyInfo[1])-bit)" }

foreach ($tool in @("tools\aria2\aria2c.exe", "tools\n_m3u8dl-re\N_m3u8DL-RE.exe")) {
  if (-not (Test-Path (Join-Path $root $tool))) { throw "Missing $tool - run npm run setup first" }
}

& (Join-Path $PSScriptRoot "build-extension.ps1") -Target yandex -RootDir $root

Remove-Item -LiteralPath $stage, $zip -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $stage, $cache | Out-Null

$ext = Join-Path $stage "extension"
Copy-Item -LiteralPath (Join-Path $dist "yandex") -Destination $ext -Recurse
# Developer builds include machine-specific native messaging files. Only the
# installed helper's generated manifest belongs in a portable release.
foreach ($relative in @("native-host", "src\native_host")) {
  $extra = Join-Path $ext $relative
  if (Test-Path -LiteralPath $extra) { Remove-Item -LiteralPath $extra -Recurse -Force }
}

$hostDest = Join-Path $stage "src\native_host"
New-Item -ItemType Directory -Force -Path (Split-Path $hostDest) | Out-Null
Copy-Item -LiteralPath (Join-Path $root "src\native_host") -Destination $hostDest -Recurse
Get-ChildItem -LiteralPath $hostDest -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force
# Dev-machine manifests point at this checkout; install.py writes a fresh one.
Get-ChildItem -LiteralPath $hostDest -Filter "com.qwin.video_downloader*.json" | Remove-Item -Force

New-Item -ItemType Directory -Force -Path (Join-Path $stage "tools") | Out-Null
foreach ($dir in @("aria2", "n_m3u8dl-re")) {
  $toolDest = Join-Path $stage "tools\$dir"
  New-Item -ItemType Directory -Force -Path $toolDest | Out-Null
  Get-ChildItem -LiteralPath (Join-Path $root "tools\$dir") -Filter "*.exe" | Copy-Item -Destination $toolDest
}

# ── Embeddable CPython ────────────────────────────────────────────────────
$embedZip = Join-Path $cache "python-$pyVersion-embed-amd64.zip"
if (-not (Test-Path $embedZip)) {
  $url = "https://www.python.org/ftp/python/$pyVersion/python-$pyVersion-embed-amd64.zip"
  Write-Output "Downloading $url"
  Invoke-WebRequest -Uri $url -OutFile $embedZip -UseBasicParsing
}
$pyDir = Join-Path $stage "python"
# bsdtar, not Expand-Archive: PS 5.1's Expand-Archive breaks on GitHub's windows-latest runner.
New-Item -ItemType Directory -Force -Path $pyDir | Out-Null
tar -xf $embedZip -C $pyDir
if ($LASTEXITCODE -ne 0) { throw "extracting embeddable Python failed" }

# The ._pth file pins sys.path; add site-packages and enable `import site` (.pth hooks).
$pth = Get-ChildItem -LiteralPath $pyDir -Filter "python*._pth" | Select-Object -First 1
if (-not $pth) { throw "No ._pth in embeddable Python" }
$lines = (Get-Content -LiteralPath $pth.FullName) -replace "^#\s*import site", "import site"
$lines = @($lines | Where-Object { $_ -ne "import site" }) + "Lib\site-packages" + "import site"
[System.IO.File]::WriteAllLines($pth.FullName, $lines)

# Same package set as scripts/install.sh (install_python_packages + install_stream_fallbacks).
$sitePackages = Join-Path $pyDir "Lib\site-packages"
python -m pip install --target $sitePackages --no-compile --no-warn-script-location --disable-pip-version-check `
  "yt-dlp[default,curl-cffi]" imageio-ffmpeg certifi streamlink
if ($LASTEXITCODE -ne 0) { throw "pip install into embedded Python failed" }

# Self-check: the bundled interpreter must import what the host shells out to.
& (Join-Path $pyDir "python.exe") -c "import yt_dlp, imageio_ffmpeg, streamlink.session, certifi; from curl_cffi import requests; from pathlib import Path; assert Path(imageio_ffmpeg.get_ffmpeg_exe()).exists()"
if ($LASTEXITCODE -ne 0) { throw "Embedded Python cannot import the host's dependencies" }

foreach ($file in @("install.bat", "install.py", "verify.bat", "README.txt")) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot "portable\$file") -Destination $stage
}

# bsdtar ships with Windows 10+ and is much faster than Compress-Archive on many small files.
tar -a -c -f $zip -C $dist "qwin-portable"
if ($LASTEXITCODE -ne 0) { throw "zip failed" }
Write-Output "Portable bundle: $zip ($([math]::Round((Get-Item $zip).Length / 1MB)) MB)"
