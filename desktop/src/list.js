// The small window with matching shortcuts, under the caret of whatever app is in front.
import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';

const MAC = process.platform === 'darwin';
let win = null; let spot = null; let shown = false; let turn = 0;

export function make(url, onPick) {
  win = new BrowserWindow({
    show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false,
    width: 380, height: 100, ...(MAC && { type: 'panel' }),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.loadURL(url);
  const own = (e) => e.sender === win?.webContents;
  ipcMain.on('list-pick', (e, row) => { if (own(e) && shown && Number.isInteger(row)) onPick(row); });
  ipcMain.on('list-size', (e, n, w, h) => { if (own(e) && n === turn && spot) place(Math.ceil(w), Math.ceil(h)); });
}
function place(w, h) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(spot.x), y: Math.round(spot.y) }).workArea;
  const below = spot.y + spot.h + 4; const above = spot.y - 4 - h;
  const y = below + h > area.y + area.height && above > area.y ? above : below;
  const x = Math.max(area.x, Math.min(spot.x - 24, area.x + area.width - w));
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
  if (!shown) { shown = true; win.showInactive(); }
}
// x, y and height as the helper gives them: real pixels on Windows, points on a Mac
export function show({ x, y, h, known }, items, chosen) {
  if (!win) return;
  if (!known) { ({ x, y } = screen.getCursorScreenPoint()); h = 16; }
  else if (!MAC) {
    const top = screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) }); const end = screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y + h) });
    ({ x, y } = top); h = end.y - top.y;
  }
  // A tall box is a whole text area whose caret is unknown: stay near its top
  spot = { x, y, h: Math.min(h, 60) };
  win.webContents.send('list', ++turn, items, chosen);
}
export function hide() { spot = null; turn++; if (shown) { shown = false; win.hide(); } }
export function under({ x, y }) {
  if (!shown) return false;
  const b = win.getBounds();
  return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
}
