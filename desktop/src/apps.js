// Names as the system reports them: the app's name on a Mac, the program
// file on Windows, on Linux the window's class or (Wayland) the app's name, in small letters.
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
export const OWN = ['snipo', 'Snipo', 'Electron', 'electron'];
export const BROWSERS = MAC
  ? ['Safari', 'Safari Technology Preview', 'Google Chrome', 'Google Chrome Beta', 'Google Chrome Canary', 'Chromium', 'Firefox', 'Firefox Developer Edition', 'Microsoft Edge', 'Brave Browser', 'Opera', 'Vivaldi', 'Arc', 'Dia', 'Zen', 'Comet', 'Orion', 'ChatGPT Atlas', 'DuckDuckGo']
  : LINUX ? ['google-chrome', 'google chrome', 'google-chrome-beta', 'google-chrome-unstable', 'chromium', 'chromium-browser', 'firefox', 'firefox_firefox', 'org.mozilla.firefox', 'firefox-esr', 'mozilla firefox', 'librewolf', 'microsoft-edge', 'microsoft edge', 'brave-browser', 'brave', 'opera', 'vivaldi-stable', 'vivaldi', 'zen', 'zen browser', 'epiphany', 'org.gnome.epiphany', 'falkon', 'org.kde.falkon']
  : ['chrome', 'chromium', 'firefox', 'msedge', 'brave', 'opera', 'vivaldi', 'arc', 'dia', 'zen', 'comet', 'duckduckgo'];
// Paths start with / here and Tab completes them, so the suggestion list would be in the way.
export const TERMINALS = MAC
  ? ['Terminal', 'iTerm2', 'iTerm', 'Ghostty', 'Warp', 'kitty', 'Alacritty', 'WezTerm', 'Hyper']
  : LINUX ? ['gnome-terminal', 'gnome-terminal-server', 'org.gnome.terminal', 'org.gnome.console', 'kgx', 'console', 'ptyxis', 'org.gnome.ptyxis', 'konsole', 'org.kde.konsole', 'xfce4-terminal', 'mate-terminal', 'lxterminal', 'qterminal', 'tilix', 'terminator', 'xterm', 'uxterm', 'urxvt', 'st-256color', 'foot', 'kitty', 'alacritty', 'org.wezfurlong.wezterm', 'com.mitchellh.ghostty', 'ghostty', 'warp', 'hyper']
  : ['WindowsTerminal', 'OpenConsole', 'conhost', 'cmd', 'powershell', 'pwsh', 'mintty', 'alacritty', 'wezterm-gui', 'warp', 'Hyper'];
const NICE = { 'google-chrome': 'Google Chrome', chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', outlook: 'Outlook', olk: 'Outlook', notepad: 'Notepad', code: 'Visual Studio Code', explorer: 'File Explorer', windowsterminal: 'Windows Terminal' };
export function nice(name) {
  if (LINUX && /^\w+(\.[\w-]+){2,}$/.test(name)) return nice(name.split('.').at(-1)); // org.gnome.TextEditor
  return NICE[name.toLowerCase()] ?? (MAC ? name : name.charAt(0).toUpperCase() + name.slice(1));
}
