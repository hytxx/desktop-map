const { contextBridge, ipcRenderer } = require('electron');

let logBuffer = [];
let logFlushTimer = null;
const LOG_FLUSH_INTERVAL = 2000;
const LOG_BUFFER_MAX = 50;

function flushLogBuffer() {
    if (logBuffer.length === 0) return;
    const entries = logBuffer;
    logBuffer = [];
    try {
        ipcRenderer.invoke('log-batch', entries);
    } catch (e) {}
}

function scheduleLogFlush() {
    if (logFlushTimer) return;
    logFlushTimer = setTimeout(() => {
        logFlushTimer = null;
        flushLogBuffer();
    }, LOG_FLUSH_INTERVAL);
}

function log(type, message, data) {
    const timestamp = new Date().toISOString();
    const logEntry = {
        timestamp,
        type,
        message,
        data: data || null
    };

    // ERROR/WARN/INFO 输出到 console，DEBUG 仅输出到文件
    if (type === 'ERROR' || type === 'WARN' || type === 'INFO') {
        console.log(`[${type}] ${message}`, data || '');
    }

    logBuffer.push(logEntry);

    // ERROR 级别立即刷新，其他级别缓冲刷新
    if (logBuffer.length >= LOG_BUFFER_MAX || type === 'ERROR') {
        flushLogBuffer();
    } else {
        scheduleLogFlush();
    }
}

contextBridge.exposeInMainWorld('electronAPI', {
    enterInteractiveMode: () => ipcRenderer.invoke('enter-interactive'),
    exitInteractiveMode: () => ipcRenderer.invoke('exit-interactive'),
    onEnterInteractive: (callback) => ipcRenderer.on('enter-interactive', callback),
    onExitInteractive: (callback) => ipcRenderer.on('exit-interactive', callback),
    log: (type, message, data) => log(type, message, data)
});
