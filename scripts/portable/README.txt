Qwin Video Downloader - portable install (Windows x64, Yandex Browser)

1. Unzip this folder somewhere permanent, e.g. %LOCALAPPDATA%\Qwin.
   Do not move it afterwards (or re-run step 2 if you do).
2. Right-click install.ps1 -> Run with PowerShell
   (or: powershell -ExecutionPolicy Bypass -File install.ps1)
3. In Yandex: browser://extensions -> Developer mode -> Load unpacked -> the "extension" folder.
4. Restart Yandex. The popup header should show the helper as connected.

Nothing is downloaded: Python, yt-dlp, ffmpeg, aria2c and N_m3u8DL-RE are all inside.
Host log: %TEMP%\qwin_logs\qwin_host_debug.log
