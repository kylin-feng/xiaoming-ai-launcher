// Skill酒馆 · 桌面壳（Electron）
// 前后端分离后这里只剩两件事：进程内启动后端 + 开窗口指向 localhost。
// 所有 UI 与交互都走 web/（与浏览器版完全一致），无 preload、无 IPC。
'use strict';

const { app, BrowserWindow } = require('electron');

const PORT = Number(process.env.DESKTOP_PORT || process.env.PORT || 5190); // 与 npm run serve(5188) 错开

let win = null;
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

async function boot() {
  const { start } = require('../server/index.js');
  const { url } = await start({ port: PORT, host: '127.0.0.1' });
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    autoHideMenuBar: true,
    title: 'Skill酒馆',
  });
  await win.loadURL(url);
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
  win.on('closed', () => {
    win = null;
  });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(boot);
app.on('window-all-closed', () => app.quit());
