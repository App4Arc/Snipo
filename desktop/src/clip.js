// Linux: lends the clipboard to a longer text for a moment, for the helper.
import { clipboard } from 'electron';
import { spawnSync } from 'node:child_process';

// On Wayland outside GNOME, only wl-clipboard may set the clipboard without a window in front
const wl = (() => {
  if (process.platform !== 'linux' || !process.env.WAYLAND_DISPLAY || /GNOME/.test(process.env.XDG_CURRENT_DESKTOP ?? '')) return false;
  return !spawnSync('wl-copy', ['--version']).error;
})();
const read = () => (wl ? spawnSync('wl-paste', ['--no-newline'], { encoding: 'utf8', timeout: 500 }).stdout ?? '' : clipboard.readText());
let kept = null; let ours = null;
export function lend(text) {
  if (wl) { kept = { text: read() }; spawnSync('wl-copy', ['--type', 'text/plain;charset=utf-8'], { input: text, timeout: 500, stdio: ['pipe', 'ignore', 'ignore'] }); } else {
    const image = clipboard.readImage();
    kept = { text: clipboard.readText(), html: clipboard.readHTML(), rtf: clipboard.readRTF(), ...(!image.isEmpty() && { image }) };
    for (const k of ['html', 'rtf']) if (!kept[k]) delete kept[k];
    clipboard.writeText(text);
  }
  ours = text;
}
export function giveBack() {
  if (ours === null) return;
  // Copied something new meanwhile? Then that stays.
  if (read() === ours) {
    if (wl) spawnSync('wl-copy', kept.text ? [] : ['--clear'], { input: kept.text, timeout: 500, stdio: ['pipe', 'ignore', 'ignore'] });
    else if (Object.values(kept).some(Boolean)) clipboard.write(kept); else clipboard.clear();
  }
  kept = ours = null;
}
