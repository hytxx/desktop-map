# 桌面地图F9交互模式Bug修复 - 实现计划

## [x] Task 1: 修改渲染进程交互模式进入逻辑
- **Priority**: P0
- **Depends On**: None
- **Description**: 
  - 修改 `enterInteractive()` 函数，先调用 `electronAPI.enterInteractiveMode()` 通知主进程设置窗口可交互
  - 等待主进程响应后，再启用地图的拖拽和缩放功能
  - 使用 async/await 或 Promise 确保时序正确
- **Acceptance Criteria Addressed**: AC-1, AC-2
- **Test Requirements**:
  - `human-judgment` TR-1.1: 按下F9后，窗口立即捕获鼠标事件（光标变为默认指针而非穿透状态）
  - `human-judgment` TR-1.2: 按下F9后，地图能够立即响应鼠标拖拽和滚轮缩放
- **Notes**: 需要确保 `electronAPI.enterInteractiveMode()` 返回Promise，主进程IPC处理需要使用 `handle` 而非 `on`

## [x] Task 2: 修改渲染进程交互模式退出逻辑
- **Priority**: P0
- **Depends On**: Task 1
- **Description**: 
  - 修改 `exitInteractive()` 函数，先禁用地图交互功能
  - 然后再调用 `electronAPI.exitInteractiveMode()` 通知主进程恢复鼠标穿透
  - 确保退出时不会出现鼠标事件捕获异常
- **Acceptance Criteria Addressed**: AC-3
- **Test Requirements**:
  - `human-judgment` TR-2.1: 按下ESC后，地图交互立即禁用
  - `human-judgment` TR-2.2: 退出后鼠标事件正常穿透到桌面，桌面图标可正常点击
- **Notes**: 退出逻辑相对简单，主要确保地图交互功能先被禁用

## [x] Task 3: 验证多屏幕环境下的交互功能
- **Priority**: P1
- **Depends On**: Task 1, Task 2
- **Description**: 
  - 测试多屏幕环境下，F9进入交互模式后，所有屏幕的地图都能正常交互
  - 确保主进程的 `applyInteractiveToWindows()` 正确设置所有窗口的鼠标事件捕获
- **Acceptance Criteria Addressed**: AC-1, AC-2
- **Test Requirements**:
  - `human-judgment` TR-3.1: 多屏幕环境下，每个屏幕的地图都能响应鼠标拖拽和缩放
- **Notes**: 如果只有一个屏幕，此测试在单屏幕环境下验证所有窗口

## [x] Task 4: 整体回归测试
- **Priority**: P1
- **Depends On**: Task 1, Task 2, Task 3
- **Description**: 
  - 测试F9和Alt+F9快捷键切换交互模式
  - 测试点击右下角按钮进入交互模式
  - 测试点击退出按钮退出交互模式
  - 测试图层切换功能在交互模式下正常工作
- **Acceptance Criteria Addressed**: AC-1, AC-2, AC-3
- **Test Requirements**:
  - `human-judgment` TR-4.1: 所有进入/退出交互模式的方式都能正常工作
  - `human-judgment` TR-4.2: 交互模式下图层切换正常
  - `human-judgment` TR-4.3: 退出交互模式后桌面图标正常显示
- **Notes**: 确保修复不会引入新的问题