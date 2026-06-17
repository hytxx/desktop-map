# 桌面地图F9交互模式Bug修复 - 产品需求文档

## Overview
- **Summary**: 修复F9快捷键进入地图交互模式时无法拖拽缩放地图的问题
- **Purpose**: 确保用户按下F9后能够正常与地图进行交互（拖拽、缩放等）
- **Target Users**: 桌面地图应用用户

## Goals
- [x] F9快捷键进入交互模式后，地图能够正常接收鼠标拖拽和缩放事件
- [x] 修复鼠标事件穿透问题，确保窗口正确捕获鼠标输入
- [x] 确保多屏幕环境下所有屏幕的地图都能正常交互

## Non-Goals (Out of Scope)
- 不修改地图图层切换功能
- 不修改窗口层级管理逻辑（除交互模式相关）
- 不修改快捷键注册逻辑

## Background & Context
当前问题：
1. 窗口初始状态设置了 `setIgnoreMouseEvents(true, { forward: true })`，鼠标事件穿透窗口
2. F9触发时，渲染进程先启用地图交互，再异步通知主进程设置鼠标事件捕获
3. 由于IPC是异步的，主进程设置 `setIgnoreMouseEvents(false)` 时机滞后，导致地图无法立即接收鼠标事件

## Functional Requirements
- **FR-1**: F9快捷键进入交互模式后，地图应立即响应鼠标拖拽和缩放操作
- **FR-2**: 交互模式下，窗口应正确捕获鼠标事件，不再穿透到桌面

## Non-Functional Requirements
- **NFR-1**: 交互模式切换响应时间 < 100ms
- **NFR-2**: 不影响其他功能（图层切换、多屏幕支持等）

## Constraints
- **Technical**: Electron框架，Leaflet地图库
- **Dependencies**: 主进程与渲染进程的IPC通信

## Assumptions
- 用户使用Windows操作系统
- 窗口初始状态为 `setIgnoreMouseEvents(true)`
- 地图对象初始化完成后才能进入交互模式

## Acceptance Criteria

### AC-1: F9进入交互模式后地图可拖拽
- **Given**: 应用已启动，地图已加载完成，处于背景模式
- **When**: 用户按下F9键进入交互模式
- **Then**: 用户可以用鼠标拖拽地图，地图跟随鼠标移动
- **Verification**: `human-judgment`

### AC-2: F9进入交互模式后地图可缩放
- **Given**: 应用已启动，地图已加载完成，处于背景模式
- **When**: 用户按下F9键进入交互模式
- **Then**: 用户可以使用鼠标滚轮缩放地图，缩放级别变化
- **Verification**: `human-judgment`

### AC-3: ESC退出交互模式正常
- **Given**: 应用处于交互模式
- **When**: 用户按下ESC键
- **Then**: 退出交互模式，鼠标事件恢复穿透到桌面
- **Verification**: `human-judgment`

## Open Questions
- [ ] 无

## Root Cause Analysis
**问题根源**：`enterInteractive()` 函数中，主进程的鼠标事件捕获设置（`setIgnoreMouseEvents(false)`）是通过异步IPC调用完成的，存在时序问题。地图交互功能已启用，但窗口仍处于鼠标穿透状态，导致鼠标事件无法被地图捕获。

**解决方案**：
1. 在渲染进程的 `enterInteractive()` 中，**先**通知主进程设置窗口为可交互状态
2. **然后**再启用地图的拖拽和缩放功能
3. 使用同步方式或回调确保主进程设置完成后再启用地图交互