# PodRec — Screenshot & Screen Recorder (no Electron)

Built with **Tauri 2** (Rust + the system webview): small installers, real native apps.

## What you get from GitHub
| Platform | Files | Installs as |
|---|---|---|
| Windows | `PodRec_..._x64-setup.exe` (installer) and `.msi` | Start Menu + Apps & features entry |
| Linux | `.deb` (Debian/Ubuntu) and `.AppImage` (any distro) | App launcher entry (.deb) / portable app (.AppImage) |
| Android | `.apk` | Normal app on the home screen / app drawer |

## Build it
1. Create a GitHub repo and upload everything here (keep the hidden `.github` folder).
2. **Actions → Build PodRec → Run workflow** — download the files from the run's **Artifacts**.
3. To publish downloads on the Releases page, push a tag like `v1.0.0`; the workflow attaches all files automatically.

## Using it
- PodRec runs in its own window (title bar, taskbar entry, resizable). Closing the window sends it to the
  background so **Shift+Ctrl+X** can bring it back to the top of the screen; **Quit** exits fully.
- While recording, Shift+Ctrl+X stops the recording and shows the player.
- **Android has no shortcut** — it's compiled for desktop only. Open the app from your home screen.
- Screenshot, screen recording with mic + webcam bubble, pause/resume, MP4 or WebM, playback, Save-as.

## Run locally
    npm install
    npx tauri icon app-icon.png
    npm run dev
Needs Rust (https://rustup.rs). Linux also needs libwebkit2gtk-4.1-dev libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev build-essential.

## Limits
- MP4 needs a webview that supports it (Windows WebView2 does); otherwise it falls back to WebM.
- Android records camera + mic only (screen capture needs a native MediaProjection plugin).
- Linux screen capture depends on WebKitGTK/PipeWire; the shortcut may be restricted on Wayland.
- Windows Store (MSIX) packages aren't produced by Tauri; the .exe/.msi install like any Windows app.
