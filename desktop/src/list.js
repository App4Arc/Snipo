// The small window with matching shortcuts, under the caret of whatever app is in front.
import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';

const MAC = process.platform === 'darwin'; const LINUX = process.platform === 'linux';
let win = null; let spot = null; let shown = false; let turn = 0;
let loaded = false; let latest = null; // what the page should show, kept until it can

export function make(url, onPick) {
  win = new BrowserWindow({
    show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false,
    width: 380, height: 100, ...(MAC && { type: 'panel' }), ...(LINUX && { type: 'notification' }),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (MAC) everywhere();
  win.webContents.on('did-start-loading', () => { loaded = false; });
  win.webContents.on('did-finish-load', () => { loaded = true; if (latest) win.webContents.send('list', ...latest); });
  // Without this a crash of the page, after sleep for example, would end the list until the next start
  win.webContents.on('render-process-gone', () => { loaded = false; hide(); setTimeout(() => { if (win && !win.isDestroyed()) win.loadURL(url); }, 300); });
  win.loadURL(url);
  const own = (e) => e.sender === win?.webContents;
  ipcMain.on('list-pick', (e, row) => { if (own(e) && shown && Number.isInteger(row)) onPick(row); });
  ipcMain.on('list-size', (e, n, w, h) => { if (own(e) && n === turn && spot) place(Math.ceil(w), Math.ceil(h)); });
}
const everywhere = () => win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
function place(w, h) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(spot.x), y: Math.round(spot.y) }).workArea;
  const below = spot.y + spot.h + 4; const above = spot.y - 4 - h;
  const y = Math.max(area.y, Math.min(below + h > area.y + area.height && above > area.y ? above : below, area.y + area.height - h));
  const x = Math.max(area.x, Math.min(spot.x - 24, area.x + area.width - w));
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
  if (shown && win.isVisible()) return;
  shown = true;
  // Both can get lost while the app runs: with the Dock icon coming and going, or another window on top
  if (MAC) everywhere();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.showInactive(); win.moveTop();
}
// x, y and height as the helper gives them: real pixels on Windows and Linux, points on a Mac
export function show({ x, y, h, known }, items, chosen) {
  if (!win) return;
  if (!known && LINUX && process.env.WAYLAND_DISPLAY) { // where the caret or pointer is stays secret there
    const a = screen.getPrimaryDisplay().workArea; x = a.x + a.width / 2 - 120; y = a.y + a.height * .72; h = 0;
  } else if (!known) { ({ x, y } = screen.getCursorScreenPoint()); h = 16; }
  else if (LINUX) { const { scaleFactor: k } = screen.getPrimaryDisplay(); x /= k; y /= k; h /= k; }
  else if (!MAC) {
    const top = screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) }); const end = screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y + h) });
    ({ x, y } = top); h = end.y - top.y;
  }
  // A tall box is a whole text area whose caret is unknown: stay near its top
  spot = { x, y, h: Math.min(h, 60) };
  latest = [++turn, items, chosen];
  if (loaded) win.webContents.send('list', ...latest);
}
export function hide() { spot = latest = null; turn++; if (shown) { shown = false; win.hide(); } }
export function under({ x, y }) {
  if (!shown) return false;
  const b = win.getBounds();
  return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
}
