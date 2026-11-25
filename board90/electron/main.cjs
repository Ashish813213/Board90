// Electron main process for Board90.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let win;
let aiModule;
async function ai() {
  if (!aiModule) aiModule = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'ai.mjs')).href);
  return aiModule;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 700,
    backgroundColor: '#FAFAF7', title: 'Board90', autoHideMenuBar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const dev = process.env.BOARD90_DEV_URL;
  if (dev) win.loadURL(dev);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

const send = (ch) => () => win && win.webContents.send('menu', ch);
Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [
    { label: 'Backup data…', click: send('backup') },
    { label: 'Restore data…', click: send('restore') },
    { type: 'separator' },
    { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: send('print') },
    { type: 'separator' }, { role: 'quit' },
  ] },
  { role: 'editMenu' },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
]));

ipcMain.handle('printToPDF', async (_e, name) => {
  const { filePath, canceled } = await dialog.showSaveDialog(win, { defaultPath: name || 'board90.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return null;
  const data = await win.webContents.printToPDF({ printBackground: false, pageSize: 'A4', margins: { marginType: 'default' } });
  fs.writeFileSync(filePath, data);
  return filePath;
});
ipcMain.handle('saveFile', async (_e, name, content) => {
  const { filePath, canceled } = await dialog.showSaveDialog(win, { defaultPath: name });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
});
ipcMain.handle('openFile', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Board90 backup', extensions: ['json'] }] });
  if (canceled || !filePaths[0]) return null;
  return fs.readFileSync(filePaths[0], 'utf8');
});
ipcMain.handle('ai', async (_e, req) => {
  try { return await (await ai()).handleAI(req); } catch (e) { return { error: String(e.message || e) }; }
});

app.whenReady().then(() => {
  // Installed app: put a .env with OPENAI_API_KEY=... in the user-data folder to enable AI features.
  const userEnv = path.join(app.getPath('userData'), '.env');
  if (!process.env.BOARD90_ENV && fs.existsSync(userEnv)) process.env.BOARD90_ENV = userEnv;
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
