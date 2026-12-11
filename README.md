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
- Press **Shift+Ctrl+X** anywhere: a small always-on-top **quick-capture bar** appears at the top of the screen.
  - **Screenshot** / **Record**
  - **Screen** = pick a whole screen or a window, **Area** = drag a box over just the part you want
  - 🎤 microphone and 📷 camera-bubble toggles
- While recording, the bar shows the timer, Pause and Stop. Shortcut again (or Stop) ends the recording.
- When you finish, PodRec's normal window opens with playback, **Download** (MP4/WebM or PNG) and Copy image.
- The bar and the PodRec window never appear in your recordings or screenshots.
- Closing the main window sends PodRec to the background so the shortcut keeps working; **Quit** exits fully.
- **Android has no shortcut or bar** (compiled for desktop only) - open it from the home screen.

## Run locally
    npm install
    npx tauri icon app-icon.png
    npm run dev
Needs Rust (https://rustup.rs). Linux also needs libwebkit2gtk-4.1-dev libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev build-essential.

## Limits
- MP4 needs a webview that supports it (Windows WebView2 does); otherwise it falls back to WebM.
- Android records camera + mic only (screen capture needs a native MediaProjection plugin).
- Linux screen capture depends on WebKitGTK/PipeWire; on Wayland the shortcut may be restricted and the
  area-selector window may not be transparent or positioned correctly.
- Screen/Area capture shows your system's screen picker once per capture - choose the same screen you selected the area on.
- Windows Store (MSIX) packages aren't produced by Tauri; the .exe/.msi install like any Windows app.
