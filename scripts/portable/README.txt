Qwin Video Downloader | Yandex Browser on Windows x64

1. Extract the entire ZIP. Double-click install.bat.
   Qwin copies the extension, helper, Python and tools into %LOCALAPPDATA%\Qwin\app.
   Setup leaves open tabs alone. You can move or delete the extracted ZIP folder afterwards.
2. In your usual Yandex profile, open browser://extensions if needed.
   Enable Developer mode and select Load unpacked (Upload unpacked extension).
   Choose %LOCALAPPDATA%\Qwin\app\extension, the folder containing manifest.json.
   If Qwin is already installed from this folder, click Reload instead.
   If the old copy points to Downloads, remove that copy first. Removing an
   extension may clear its settings and history. Save anything important first.
3. Open Qwin. Setup waits two minutes for the Yandex extension to confirm a helper reply.
   If you need more time, run verify.bat and open Qwin again.
4. Restart Yandex normally when convenient. Run verify.bat and open Qwin again.
   If Yandex disables local extensions, review its warning before re-enabling Qwin.
   Offline setup cannot guarantee automatic activation on every browser restart.

To repair only the helper, run install.bat --helper-only from Command Prompt.
This mode does not open Yandex or verify the browser connection.
Exit codes: 0 requested check passed, 1 setup error, 2 browser connection unconfirmed.
Host log: %TEMP%\qwin_logs\qwin_host_debug.log
