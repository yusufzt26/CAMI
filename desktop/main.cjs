// CAM i desktop shell. Loads the offline build of the frontend (every program is
// interpreted and simulated by the TypeScript engine inside the window, so no
// server or Python install is needed). Uploaded programs stay on this PC.
const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("node:path");

app.setAppUserModelId("in.zoomtechnologies.cami");
// Office PCs with old or blocklisted graphics drivers: let Chromium fall back to
// software WebGL so the 3D viewport still opens.
app.commandLine.appendSwitch("enable-unsafe-swiftshader");
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1100,
    minHeight: 700,
    title: "CAM i",
    icon: path.join(__dirname, "build", "icon.png"),
    backgroundColor: "#eef1f5",
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });
  // Keep the window title as "CAM i" rather than the page <title>.
  win.on("page-title-updated", (e) => e.preventDefault());
  // Links that would open a new window go to the default browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file:")) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  win.loadFile(path.join(__dirname, "app", "index.html"));
}

const menu = Menu.buildFromTemplate([
  { label: "File", submenu: [{ role: "quit", label: "Exit CAM i" }] },
  {
    label: "View",
    submenu: [
      { role: "reload" },
      { type: "separator" },
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
      { role: "toggleDevTools" },
    ],
  },
  { label: "Help", submenu: [{ role: "about", label: "About CAM i" }] },
]);

app.whenReady().then(() => {
  Menu.setApplicationMenu(menu);
  app.setAboutPanelOptions({ applicationName: "CAM i", applicationVersion: app.getVersion(), copyright: "Zoom Technologies, Pune" });
  createWindow();
});

app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on("window-all-closed", () => app.quit());
