/** A native window around the web app of whichever server the user points it at. */
const { app, BrowserWindow, ipcMain, Menu, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const settingsFile = () => path.join(app.getPath('userData'), 'server.json');
const connectPage = path.join(__dirname, 'connect.html');
let serverUrl = null;
let win = null;

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};
const isServer = (url) => serverUrl !== null && originOf(url) === originOf(serverUrl);

function readServer() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')).url;
  } catch {
    return null;
  }
}

const showConnect = (error = '') => win.loadFile(connectPage, { query: { error, url: serverUrl ?? '' } });
const showServer = () =>
  win.loadURL(`${serverUrl}/scan`).catch((e) => showConnect(`Could not reach ${serverUrl} (${e.code})`));

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // The window only ever shows our page or the chosen server; other links go to the real browser.
  win.webContents.on('will-navigate', (event, url) => {
    if (!isServer(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (serverUrl) showServer();
  else showConnect();
}

ipcMain.handle('connect', (event, url) => {
  // Only our own page may change the server, never the remote web app.
  if (!event.senderFrame.url.startsWith(pathToFileURL(connectPage).href)) return;
  if (!/^https?:\/\//.test(url) || !originOf(url)) return showConnect('Enter a http:// or https:// address');
  serverUrl = url.replace(/\/+$/, '');
  fs.writeFileSync(settingsFile(), JSON.stringify({ url: serverUrl }));
  return showServer();
});

app.whenReady().then(() => {
  serverUrl = readServer();
  session.defaultSession.setPermissionRequestHandler((contents, permission, allow) =>
    allow(permission === 'media' && isServer(contents.getURL())),
  );
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Library',
        submenu: [{ label: 'Change server…', click: () => showConnect() }, { role: 'quit' }],
      },
      { role: 'editMenu' },
      { role: 'viewMenu' },
    ]),
  );
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
