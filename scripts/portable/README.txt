Qwin Video Downloader - portable install (Windows x64, Yandex Browser)

1. Unzip this folder somewhere permanent, e.g. %LOCALAPPDATA%\Qwin.
   Do not move it afterwards (or re-run step 2 if you do).
2. Double-click install.bat
   (if Windows SmartScreen warns, click "More info" -> "Run anyway")
   This registers the native host, creates a "Yandex Browser (Qwin)" Desktop
   shortcut with --load-extension, and launches Yandex with Qwin loaded.
3. Use the "Yandex Browser (Qwin)" Desktop shortcut on future launches so the
   unpacked extension stays loaded (or load "extension" once via
   browser://extensions -> Developer mode -> Load unpacked).

Nothing is downloaded: Python, yt-dlp, ffmpeg, aria2c and N_m3u8DL-RE are all inside.
Host log: %TEMP%\qwin_logs\qwin_host_debug.log
