# 桌面卫星地图 (SatMap)

桌面卫星地图壁纸应用，基于 Electron + Leaflet 构建，在 Windows 桌面上显示卫星地图作为背景壁纸，同时不影响正常的桌面操作。

## 1. 技术栈

### 核心框架

| 框架 | 版本 | 用途 |
|------|------|------|
| **Electron** | 28.x | 跨平台桌面应用框架 |
| **Node.js** | 18.x | 运行时环境 |
| **Leaflet** | 1.x | 地图渲染库 |

### 打包工具

| 工具 | 版本 | 用途 |
|------|------|------|
| **electron-builder** | 24.x | 应用打包与分发 |

### 第三方服务

| 服务 | 用途 | 访问方式 |
|------|------|----------|
| **高德地图瓦片服务** | 卫星图、普通图、标注层 | 无需 API Key |

## 2. 项目架构

```
desktop-map/
├── main.js           # Electron 主进程
├── preload.js        # 预加载脚本（主进程与渲染进程通信桥梁）
├── index.html        # 渲染进程页面（地图界面）
├── package.json      # 项目配置
├── start.bat         # Windows 启动脚本
├── lib/
│   ├── leaflet.js    # Leaflet 库
│   └── leaflet.css   # Leaflet 样式
└── data/             # 运行时数据目录
    ├── app.log       # 应用日志
    └── temp/         # 临时文件
```

## 3. 模块说明

### 3.1 主进程 (main.js)

**职责**：窗口管理、快捷键注册、屏幕检测、IPC 通信处理

**核心功能**：

| 功能 | 函数 | 说明 |
|------|------|------|
| 多屏幕支持 | `getDisplays()` | 使用 `screen.getAllDisplays()` 检测所有屏幕 |
| 窗口创建 | `createWindowForDisplay()` | 为每个屏幕创建独立窗口 |
| 交互模式切换 | `applyInteractiveToWindows()` | 控制窗口层级和鼠标穿透 |
| 快捷键注册 | `globalShortcutHandler()` | F9/Alt+F9/Escape/Ctrl+Q/F12 |
| 日志系统 | `logToFile()` | 缓冲式异步日志写入 |

**窗口配置**：

```javascript
{
  frame: false,                   // 无边框窗口
  transparent: true,              // 透明背景
  alwaysOnBottom: true,           // 窗口置底（背景模式）
  skipTaskbar: true,              // 隐藏任务栏图标
  enableLargerThanScreen: true,   // 允许窗口大于屏幕
  resizable: false,               // 禁止调整大小
  movable: false,                 // 禁止移动
  minimizable: false,             // 禁止最小化
  maximizable: false,             // 禁止最大化
  fullscreenable: false,          // 禁止全屏
  show: false,                    // 初始隐藏，等待 ready-to-show
  paintWhenInitiallyHidden: false,// 隐藏时不绘制
  webPreferences: {
    contextIsolation: true,       // 启用上下文隔离
    nodeIntegration: false,       // 禁用 Node.js 集成
    enableRemoteModule: false,    // 禁用 remote 模块
    preload: './preload.js',      // 预加载脚本
    webSecurity: false,           // 禁用 web 安全（允许跨域瓦片）
    backgroundThrottling: false,  // 禁用后台节流
    offscreen: false              // 禁用离屏渲染
  }
}
```

### 3.2 预加载脚本 (preload.js)

**职责**：安全的 IPC 通信桥梁

**暴露的 API**：

```javascript
contextBridge.exposeInMainWorld('electronAPI', {
  enterInteractiveMode: () => ipcRenderer.invoke('enter-interactive'),
  exitInteractiveMode: () => ipcRenderer.invoke('exit-interactive'),
  onToggleInteractive: (callback) => ipcRenderer.on('toggle-interactive', callback),
  onExitInteractive: (callback) => ipcRenderer.on('exit-interactive', callback),
  log: (type, message, data) => log(type, message, data)
});
```

**日志缓冲机制**：
- 缓冲间隔：2000ms
- 缓冲上限：50 条
- ERROR 级别立即刷新
- 批量 IPC 传输减少开销

### 3.3 渲染进程 (index.html)

**职责**：地图渲染、用户交互、图层管理

**地图配置**：

```javascript
L.map('map', {
  center: [39.9042, 116.4074],  // 北京坐标
  zoom: 10,
  preferCanvas: true,           // Canvas 渲染（性能优化）
  updateWhenIdle: false,
  updateWhenZooming: false,
  worldCopyJump: true
});
```

**瓦片图层配置**：

```javascript
var tileOptions = {
  maxZoom: 18,
  subdomains: '1234',
  updateWhenIdle: true,
  keepBuffer: 8,
  crossOrigin: true
};
```

**地图模式**：

| 模式 | 瓦片 URL | 说明 |
|------|----------|------|
| 卫星 | `webst0{s}.is.autonavi.com/appmaptile?style=6` | 卫星影像 |
| 卫星+标注 | 卫星 + `style=8` | 带道路地名标注 |
| 普通 | `webrd0{s}.is.autonavi.com/appmaptile?style=7` | 普通地图 |

## 4. IPC 接口

### 4.1 主进程 → 渲染进程

| 事件名 | 触发时机 | 参数 |
|--------|----------|------|
| `toggle-interactive` | F9/Alt+F9 按下 | 无 |
| `exit-interactive` | ESC 按下 | 无 |

### 4.2 渲染进程 → 主进程

| 通道名 | 用途 | 参数 |
|--------|------|------|
| `enter-interactive` | 进入交互模式 | 无 |
| `exit-interactive` | 退出交互模式 | 无 |
| `log` | 写入单条日志 | `{timestamp, type, message, data}` |
| `log-batch` | 批量写入日志 | `[{timestamp, type, message, data}, ...]` |

## 5. 全局快捷键

| 快捷键 | 功能 | 说明 |
|--------|------|------|
| `F9` | 切换交互模式 | 优先尝试，可能被其他软件占用 |
| `Alt+F9` | 切换交互模式 | F9 被占用时的备用方案 |
| `Escape` | 退出交互模式 | 仅在交互模式下生效 |
| `F12` | 打开 DevTools | 调试用 |
| `Ctrl+Q` | 退出应用 | 全局退出 |

## 6. 依赖说明

### 6.1 运行时依赖

| 包名 | 版本 | 用途 |
|------|------|------|
| `extract-zip` | ^2.0.1 | ZIP 解压（electron-builder 使用） |
| `yauzl` | ^3.4.0 | ZIP 读取（electron-builder 使用） |

### 6.2 开发依赖

| 包名 | 版本 | 用途 |
|------|------|------|
| `electron` | ^28.0.0 | 桌面应用框架 |
| `electron-builder` | ^24.9.1 | 打包工具 |

## 7. 配置说明

### 7.1 启动参数

```bash
electron . --disable-gpu --disable-software-rasterizer
```

| 参数 | 说明 |
|------|------|
| `--disable-gpu` | 禁用 GPU 加速，解决透明窗口兼容性问题 |
| `--disable-software-rasterizer` | 禁用软件光栅化器 |

**注意**：启动参数通过 `app.commandLine.appendSwitch()` 在 main.js 中设置，无需在启动脚本中重复指定。

### 7.2 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `APPDATA` | `./data` | 应用数据目录 |
| `LOCALAPPDATA` | `./data` | 本地应用数据 |
| `TEMP` | `./data/temp` | 临时文件目录 |

## 8. 运行与打包

### 8.1 开发运行

```bash
# 使用 npm
npm start

# 或使用开发模式
npm run start:dev

# 或双击启动脚本
start.bat
```

### 8.2 应用打包

```bash
npm run build
```

打包产物输出到 `dist/` 目录。

## 9. 日志系统

日志文件位置：`./data/app.log`

**日志级别**：

| 级别 | 说明 | 输出位置 | 刷新策略 |
|------|------|----------|----------|
| `ERROR` | 错误信息 | console + 文件 | 立即刷新 |
| `WARN` | 警告信息 | console + 文件 | 缓冲刷新 |
| `INFO` | 一般信息 | console + 文件 | 缓冲刷新 |
| `DEBUG` | 调试信息 | 仅文件 | 缓冲刷新 |

**缓冲机制**：
- 主进程：1 秒刷新间隔，最多 100 条缓冲
- 渲染进程：2 秒刷新间隔，最多 50 条缓冲
- ERROR 级别立即刷新（不等待缓冲）
- 缓冲达到上限时立即刷新
- 应用退出前强制刷新所有缓冲

**IPC 传输**：
- 渲染进程日志通过 `log-batch` 批量传输，减少 IPC 开销
- 单条日志通过 `log` 通道传输（兼容旧调用）

## 10. 项目信息

```json
{
  "name": "satmap",
  "version": "1.0.0",
  "description": "桌面卫星地图壁纸应用",
  "main": "main.js",
  "license": "MIT"
}
```

## 11. 注意事项

1. **F9 快捷键占用**：如果 F9 被其他软件占用，应用会自动回退到 Alt+F9
2. **GPU 缓存错误**：`Unable to move the cache` 错误不影响功能，是权限问题
3. **多屏幕支持**：应用会自动检测并为每个屏幕创建独立窗口
4. **退出交互模式**：会触发窗口 hide/show 序列以刷新 Windows 窗口层级
5. **DevTools 窗口过滤**：`BrowserWindow.getAllWindows()` 会返回 DevTools 窗口，代码通过检查 `setAlwaysOnTop` 方法是否存在来过滤
6. **屏幕配置变化防抖**：屏幕添加/移除/分辨率变化事件有 1 秒防抖，避免频繁重建窗口
7. **窗口重建策略**：新窗口创建后延迟 100ms 关闭旧窗口，避免短暂黑屏
8. **地图图层切换安全**：`switchMapLayer()` 函数会检查地图对象是否存在，避免未初始化时报错
