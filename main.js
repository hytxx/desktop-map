const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, screen, ipcMain, globalShortcut, Tray, Menu } = require('electron');

const userDataPath = path.join(__dirname, 'data');
const tempPath = path.join(__dirname, 'data', 'temp');
const logFilePath = path.join(__dirname, 'data', 'app.log');

if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
}
if (!fs.existsSync(tempPath)) {
    fs.mkdirSync(tempPath, { recursive: true });
}

app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');

process.env.APPDATA = userDataPath;
process.env.LOCALAPPDATA = userDataPath;
process.env.TEMP = tempPath;
process.env.TMP = tempPath;

let windows = [];
let isInteractive = false;
let tray = null;

let logBuffer = [];
let logFlushTimer = null;
const LOG_FLUSH_INTERVAL = 1000;
const LOG_BUFFER_MAX = 100;

function scheduleLogFlush() {
    if (logFlushTimer) return;
    logFlushTimer = setTimeout(() => {
        logFlushTimer = null;
        flushLogBuffer();
    }, LOG_FLUSH_INTERVAL);
}

function flushLogBuffer() {
    if (logBuffer.length === 0) return;
    const lines = logBuffer.join('');
    logBuffer = [];
    fs.writeFile(logFilePath, lines, { flag: 'a' }, (err) => {
        if (err) {
            console.error('[LOG] 写入日志失败:', err.message);
        }
    });
}

function logToFile(entry) {
    const shouldPrint = entry.type === 'ERROR' || entry.type === 'WARN' || entry.type === 'INFO';
    if (shouldPrint) {
        console.log(`[LOG] ${entry.type}: ${entry.message}`, entry.data || '');
    }

    const logLine = `[${entry.timestamp}] [${entry.type}] ${entry.message}${entry.data ? ' ' + JSON.stringify(entry.data) : ''}\n`;
    logBuffer.push(logLine);

    if (logBuffer.length >= LOG_BUFFER_MAX || entry.type === 'ERROR') {
        flushLogBuffer();
    } else {
        scheduleLogFlush();
    }
}

app.on('before-quit', () => {
    flushLogBuffer();
});

function getDisplays() {
    const displays = screen.getAllDisplays();
    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '检测到屏幕数量', data: { count: displays.length } });
    return displays;
}

// Windows 平台原生窗口置底函数
// 通过 Win32 API SetWindowPos 配合桌面图标窗口实现真正的窗口置底
// Electron 官方没有 setAlwaysOnBottom，这是根本解决方案
// 使用 koffi 调用 user32.dll 的 SetWindowPos 和 FindWindow API
let koffiLib = null;
let setWindowPosFn = null;
let findWindowFn = null;
function initNativeApi() {
    if (process.platform !== 'win32') return false;
    if (setWindowPosFn) return true;
    try {
        koffiLib = require('koffi');
        const user32 = koffiLib.load('user32.dll');
        setWindowPosFn = user32.func('__stdcall', 'SetWindowPos', 'bool', ['void*', 'void*', 'int', 'int', 'int', 'int', 'uint32']);
        findWindowFn = user32.func('__stdcall', 'FindWindowA', 'void*', ['void*', 'void*']);
        return true;
    } catch (e) {
        logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'koffi初始化失败，窗口置底功能不可用', data: { error: e.message } });
        return false;
    }
}

function sendWindowToBottom(win) {
    if (process.platform !== 'win32') return;
    if (!win || win.isDestroyed()) return;
    if (!setWindowPosFn && !initNativeApi()) return;
    try {
        const hwndBuffer = win.getNativeWindowHandle();
        if (!hwndBuffer || hwndBuffer.length < 4) {
            logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: '无法获取原生窗口句柄' });
            return;
        }
        // 处理 4 字节 (32 位) 和 8 字节 (64 位) HWND
        let hwndValue;
        if (hwndBuffer.length >= 8) {
            hwndValue = hwndBuffer.readBigUInt64LE(0);
        } else {
            hwndValue = BigInt(hwndBuffer.readUInt32LE(0));
        }
        
        // 首先尝试查找桌面图标窗口（WorkerW 或 Progman）
        let desktopHwnd = 0n;
        if (findWindowFn) {
            // Windows Vista+ 使用 WorkerW 窗口管理桌面图标
            // koffi 会自动处理字符串参数，不需要 address()
            desktopHwnd = findWindowFn('WorkerW', null);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '尝试查找 WorkerW 窗口', data: { found: desktopHwnd !== 0n } });
            
            // 如果找不到 WorkerW，尝试查找 Progman（旧系统）
            if (desktopHwnd === 0n) {
                desktopHwnd = findWindowFn('Progman', null);
                logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '尝试查找 Progman 窗口', data: { found: desktopHwnd !== 0n } });
            }
        }
        
        let result;
        if (desktopHwnd !== 0n) {
            // 找到了桌面图标窗口，将窗口置于其下方
            // SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE = 0x0017
            result = setWindowPosFn(hwndValue, desktopHwnd, 0, 0, 0, 0, 0x0017);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口已置于桌面图标之下', data: { success: result } });
        } else {
            // 找不到桌面图标窗口，使用默认的 HWND_BOTTOM
            // HWND_BOTTOM = (void*)1
            result = setWindowPosFn(hwndValue, 1n, 0, 0, 0, 0, 0x0017);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '使用 HWND_BOTTOM 置底', data: { success: result } });
        }
        
        if (!result) {
            logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'SetWindowPos返回失败' });
        }
    } catch (e) {
        logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'sendWindowToBottom失败', data: { error: e.message } });
    }
}

function createWindowForDisplay(display, index) {
    const { width, height } = display.workAreaSize;
    const { x, y } = display.workArea;

    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '创建窗口', data: { index, width, height, x, y, id: display.id, scale: display.scaleFactor } });

    const win = new BrowserWindow({
        width: width,
        height: height,
        x: x,
        y: y,
        frame: false,
        transparent: true,
        skipTaskbar: true,
        enableLargerThanScreen: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js'),
            webSecurity: false,
            backgroundThrottling: false,
            offscreen: false
        },
        show: false,
        paintWhenInitiallyHidden: false
    });

    win.loadFile('index.html');

    win.once('ready-to-show', () => {
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口 ready-to-show', data: { index } });
        
        if (isInteractive) {
            // 交互模式：窗口置顶 + 接收鼠标事件
            win.setAlwaysOnTop(true);
            win.setIgnoreMouseEvents(false);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口属性设置完成（交互模式）', data: { index } });
        } else {
            // 背景模式：取消置顶 + 鼠标穿透 + 置于桌面图标之下
            win.setAlwaysOnTop(false);
            win.setIgnoreMouseEvents(true, { forward: true });
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口属性设置完成（背景模式）', data: { index } });
        }
        
        win.show();
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口已显示', data: { index, isVisible: win.isVisible() } });
        
        // 背景模式下，延迟一点时间后将窗口置于桌面图标之下
        if (!isInteractive) {
            setTimeout(() => {
                sendWindowToBottom(win);
            }, 300);
        }
    });

    win.webContents.on('did-finish-load', () => {
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '页面加载完成', data: { index } });
        // 如果 ready-to-show 没有触发，在这里强制显示窗口
        if (!win.isVisible()) {
            logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'ready-to-show 未触发，强制显示窗口', data: { index } });
            win.setAlwaysOnTop(true);
            win.show();
            win.setIgnoreMouseEvents(false);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '窗口已强制显示', data: { index, isVisible: win.isVisible() } });
        }
    });

    win.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
        logToFile({ timestamp: new Date().toISOString(), type: 'ERROR', message: '页面加载失败', data: { index, errorCode, errorDescription } });
    });

    win.on('closed', function() {
        const idx = windows.indexOf(win);
        if (idx > -1) {
            windows.splice(idx, 1);
        }
    });

    return win;
}

function createTray() {
    try {
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '开始创建系统托盘' });

        if (tray) {
            tray.destroy();
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '销毁旧的托盘图标' });
        }

        const iconPath = path.join(__dirname, 'assets', 'icon.png');
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '检查图标文件', data: { iconPath } });

        // 检查图标文件是否存在
        if (fs.existsSync(iconPath)) {
            // 使用自定义图标
            tray = new Tray(iconPath);
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '系统托盘创建成功（使用自定义图标）' });
        } else {
            // 使用 Electron 的默认图标（通过 app 的图标）
            try {
                const defaultIconPath = path.join(__dirname, 'node_modules', 'electron', 'dist', 'resources', 'default_app.asar', 'assets', 'icon.png');
                logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '尝试使用默认图标', data: { defaultIconPath } });
                tray = new Tray(defaultIconPath);
                logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: '自定义图标不存在，使用默认图标' });
            } catch (e) {
                // 如果默认图标也不存在，使用一个空的 Tray（Electron 会使用默认图标）
                logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: '默认图标加载失败，使用临时图标文件', data: { error: e.message } });
                tray = new Tray(path.join(__dirname, 'package.json'));
                logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: '使用临时图标文件' });
            }
        }

        // 更新托盘菜单
        updateTrayMenu();

        // 点击托盘图标时切换交互模式
        tray.on('click', () => {
            isInteractive = !isInteractive;
            const message = isInteractive ? 'enter-interactive' : 'exit-interactive';
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '托盘点击：' + (isInteractive ? '进入' : '退出') + '交互模式' });

            applyInteractiveToWindows(isInteractive).then(() => {
                if (!isInteractive) {
                    setTimeout(() => {
                        sendAllWindowsToBottom();
                    }, 150);
                }
                sendToAllWindows(message);
                updateTrayMenu();
            });
        });

        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '系统托盘创建完成' });
    } catch (error) {
        logToFile({ timestamp: new Date().toISOString(), type: 'ERROR', message: '创建系统托盘失败', data: { error: error.message, stack: error.stack } });
    }
}

function updateTrayMenu() {
    if (!tray) return;

    const contextMenu = Menu.buildFromTemplate([
        {
            label: isInteractive ? '退出交互模式 (F9)' : '进入交互模式 (F9)',
            click: () => {
                isInteractive = !isInteractive;
                const message = isInteractive ? 'enter-interactive' : 'exit-interactive';
                logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '托盘菜单：' + (isInteractive ? '进入' : '退出') + '交互模式' });

                applyInteractiveToWindows(isInteractive).then(() => {
                    if (!isInteractive) {
                        setTimeout(() => {
                            sendAllWindowsToBottom();
                        }, 150);
                    }
                    sendToAllWindows(message);
                    updateTrayMenu();
                });
            }
        },
        { type: 'separator' },
        {
            label: '退出应用 (Ctrl+Q)',
            click: () => {
                logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '托盘菜单：退出应用' });
                app.quit();
            }
        }
    ]);

    tray.setContextMenu(contextMenu);
    tray.setToolTip(`桌面卫星地图 - ${isInteractive ? '交互模式' : '背景模式'}`);
}

function createAllWindows() {
    const displays = getDisplays();
    const oldWindows = windows.slice();
    windows = [];

    displays.forEach((display, index) => {
        const win = createWindowForDisplay(display, index);
        windows.push(win);
    });

    setTimeout(() => {
        oldWindows.forEach(win => {
            try {
                if (!win.isDestroyed()) {
                    win.close();
                }
            } catch (e) {}
        });
    }, 100);

    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '所有窗口创建完成', data: { count: windows.length } });
}

function applyInteractiveToWindows(interactive) {
    // 使用我们自己跟踪的 windows 数组，避免影响 DevTools 等其他窗口
    const promises = windows.map((win) => {
        return new Promise((resolve) => {
            if (win.isDestroyed()) {
                resolve();
                return;
            }
            try {
                if (interactive) {
                    // 进入交互模式：窗口置顶 + 接收鼠标事件
                    win.setAlwaysOnTop(true);
                    win.setIgnoreMouseEvents(false);
                } else {
                    // 退出交互模式：取消置顶 + 鼠标穿透
                    win.setAlwaysOnTop(false);
                    win.setIgnoreMouseEvents(true, { forward: true });
                }
                resolve();
            } catch (e) {
                logToFile({ timestamp: new Date().toISOString(), type: 'ERROR', message: '窗口设置失败', data: { error: e.message } });
                resolve();
            }
        });
    });
    return Promise.all(promises);
}

// 向所有地图窗口发送 IPC 消息
function sendToAllWindows(message) {
    windows.forEach((win) => {
        if (!win.isDestroyed()) {
            win.webContents.send(message);
        }
    });
}

// 将所有地图窗口置底
function sendAllWindowsToBottom() {
    windows.forEach((win) => {
        if (!win.isDestroyed()) {
            sendWindowToBottom(win);
        }
    });
}

app.whenReady().then(() => {
    app.setPath('userData', userDataPath);
    app.setPath('appData', userDataPath);
    app.setPath('temp', tempPath);

    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '应用启动', data: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node } });
    createAllWindows();
    createTray();

    app.on('activate', function() {
        if (windows.length === 0) {
            createAllWindows();
        }
    });

    let displayChangeTimer = null;
    function onDisplayChange(event) {
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '屏幕配置变化', data: { event } });
        if (displayChangeTimer) {
            clearTimeout(displayChangeTimer);
        }
        displayChangeTimer = setTimeout(() => {
            displayChangeTimer = null;
            createAllWindows();
        }, 1000);
    }

    screen.on('display-added', () => onDisplayChange('display-added'));
    screen.on('display-removed', () => onDisplayChange('display-removed'));
    screen.on('display-metrics-changed', () => onDisplayChange('display-metrics-changed'));

    globalShortcutHandler();
});

ipcMain.handle('log', (event, entry) => {
    logToFile(entry);
});

ipcMain.handle('log-batch', (event, entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const lines = entries.map((entry) => {
        return `[${entry.timestamp}] [${entry.type}] ${entry.message}${entry.data ? ' ' + JSON.stringify(entry.data) : ''}\n`;
    });
    logBuffer.push(...lines);
    if (logBuffer.length >= LOG_BUFFER_MAX) {
        flushLogBuffer();
    } else {
        scheduleLogFlush();
    }
});

// 渲染进程发起的交互模式请求（如点击触发按钮）
// 由主进程统一处理：改变窗口属性，然后向所有渲染进程发送消息
ipcMain.handle('enter-interactive', async () => {
    if (isInteractive) return;
    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '收到渲染进程请求：进入交互模式' });
    isInteractive = true;
    await applyInteractiveToWindows(true);
    sendToAllWindows('enter-interactive');
    updateTrayMenu();
});

ipcMain.handle('exit-interactive', async () => {
    if (!isInteractive) return;
    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '收到渲染进程请求：退出交互模式' });
    isInteractive = false;
    await applyInteractiveToWindows(false);
    setTimeout(() => {
        sendAllWindowsToBottom();
    }, 150);
    sendToAllWindows('exit-interactive');
    updateTrayMenu();
});

function globalShortcutHandler() {
    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '注册全局快捷键' });

    // 全局防抖：防止 F9 短时间内重复触发
    let f9LastTime = 0;
    const F9_DEBOUNCE = 500;

    async function handleF9Press() {
        const now = Date.now();
        if (now - f9LastTime < F9_DEBOUNCE) {
            logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: 'F9 防抖忽略' });
            return;
        }
        f9LastTime = now;

        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '按下 F9' });

        // 主进程统一管理 isInteractive 状态，并直接改变窗口属性
        isInteractive = !isInteractive;
        const message = isInteractive ? 'enter-interactive' : 'exit-interactive';
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: (isInteractive ? '进入' : '退出') + '交互模式' });

        // 1. 先在主进程改变窗口属性
        await applyInteractiveToWindows(isInteractive);

        // 2. 退出时将窗口置底（有延迟确保 Windows 完成属性变更）
        if (!isInteractive) {
            setTimeout(() => {
                sendAllWindowsToBottom();
            }, 150);
        }

        // 3. 向所有窗口发送通知，仅更新 UI 和地图交互状态
        sendToAllWindows(message);

        // 4. 更新托盘菜单
        updateTrayMenu();
    }

    let f9Registered = globalShortcut.register('F9', handleF9Press);

    if (!f9Registered) {
        logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'F9 快捷键注册失败，尝试强制注册' });
        globalShortcut.unregister('F9');
        f9Registered = globalShortcut.register('F9', handleF9Press);
    }

    logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: 'F9 快捷键注册', data: { success: f9Registered } });

    if (!f9Registered) {
        logToFile({ timestamp: new Date().toISOString(), type: 'WARN', message: 'F9 仍注册失败，启用 Alt+F9 备用' });
        globalShortcut.register('Alt+F9', handleF9Press);
    }

    globalShortcut.register('Escape', async () => {
        if (!isInteractive) return;
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '按下 ESC' });
        isInteractive = false;
        await applyInteractiveToWindows(false);
        setTimeout(() => {
            sendAllWindowsToBottom();
        }, 150);
        sendToAllWindows('exit-interactive');
        updateTrayMenu();
    });

    globalShortcut.register('F12', () => {
        if (windows.length > 0) {
            windows[0].webContents.toggleDevTools();
        }
    });

    globalShortcut.register('Ctrl+Q', () => {
        logToFile({ timestamp: new Date().toISOString(), type: 'INFO', message: '退出应用' });
        app.quit();
    });
}

app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    flushLogBuffer();
});

app.on('window-all-closed', function() {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
