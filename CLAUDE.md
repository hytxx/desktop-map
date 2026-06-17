# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**satmap (桌面卫星地图)** — An Electron-based desktop satellite map wallpaper application. It runs frameless, transparent windows across all monitors, displaying AutoNavi (高德) map tiles as a dynamic desktop wallpaper. Supports satellite, hybrid (satellite + labels), and normal map modes.

## Commands

```bash
npm start          # Launch the app (electron .)
npm run start:dev  # Launch with --disable-gpu flag
npm run build      # Package with electron-builder
```

Or double-click `启动地图.bat` on Windows to launch with GPU disabled.

## Architecture

### Process model (Electron)

- **`main.js`** — Electron main process. Creates one frameless BrowserWindow per monitor, positioned at each display's `workArea`. Windows are `alwaysOnBottom`, `skipTaskbar`, transparent, and ignore mouse events by default. Handles global shortcuts (F9 toggles interactive mode, Escape exits it, F12 opens DevTools, Ctrl+Q quits). Reacts to display hotplug events. Disables GPU via command-line switch.

- **`preload.js`** — Preload script using `contextIsolation: true`. Exposes a `window.electronAPI` bridge with:
  - `enterInteractiveMode()` / `exitInteractiveMode()` — toggles whether windows accept mouse events
  - `onToggleInteractive()` / `onExitInteractive()` — listens for main-process IPC messages
  - `log(type, message, data)` — buffered logging sent to main process via IPC

- **`index.html`** — Renderer process. Uses Leaflet.js (vendored in `lib/`) to render map tiles. Includes:
  - Three tile layers from AutoNavi: satellite (`style=6`), normal (`style=7`), label overlay (`style=8`)
  - Subdomain template: `https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}` where `{s}` → `1,2,3,4`
  - Interactive mode: enables map dragging/scroll-wheel zoom/double-click zoom, shows control overlay
  - Background mode: map ignores mouse events (wallpaper behavior)
  - Coordinates and zoom level displayed in top-left info panel

### Data flow

- Main process logging → `data/app.log` (buffered, flushed on interval or at capacity)
- Renderer logging → preload IPC → main process → `data/app.log`
- Electron runtime data (caches, localStorage, blob storage) → `data/` directory

### Key patterns

- **Multi-monitor**: `screen.getAllDisplays()` → one `BrowserWindow` per display, positioned at workArea x/y. Windows are recreated (old ones closed with delay) on display change events (debounced 1s).
- **Interactive toggle**: IPC `enter-interactive` → `win.setIgnoreMouseEvents(false)` + `win.setAlwaysOnBottom(false)`. Exiting interactive mode also hides/shows windows with delay to force them to the bottom.
- **No build step**: Plain HTML/JS, no bundler or transpiler. Leaflet.js is vendored in `lib/`.
- **GPU disabled**: `app.commandLine.appendSwitch('disable-gpu')` and `disable-software-rasterizer` for wallpaper use case.

## File structure

```
desktop-map/
├── main.js              # Electron main process
├── preload.js           # Preload script (context bridge)
├── index.html           # Renderer (Leaflet map + UI)
├── lib/
│   ├── leaflet.js       # Leaflet library (vendored)
│   └── leaflet.css      # Leaflet styles
├── data/                # Runtime data (logs, caches, localStorage)
├── 启动地图.bat          # Windows launcher batch file
└── package.json
```
