// Desktop wrapper: `npm run desktop` (requires `npm i -D electron`).
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1600, height: 900, backgroundColor: '#05080b', autoHideMenuBar: true, title: 'Greywater' });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
