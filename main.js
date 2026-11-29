const { app, BrowserWindow } = require('electron');

const createWindow = () => {
  const win = new BrowserWindow({
    width: 960,
    height: 720,
    backgroundColor: '#000000',
    resizable: false,
    autoHideMenuBar: true,
    title: 'Enduro Electron',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const query = {};
  if (process.argv.includes('--autoplay')) query.autoplay = '1';
  if (process.argv.includes('--crashtest')) query.crashtest = '1';
  win.loadFile('index.html', Object.keys(query).length ? { query } : {});
};

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
