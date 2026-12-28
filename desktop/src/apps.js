// Names as the system reports them: the app's name on a Mac, the program file on Windows.
const MAC = process.platform === 'darwin';
export const OWN = ['Snipo', 'Electron', 'electron'];
export const BROWSERS = MAC
  ? ['Safari', 'Safari Technology Preview', 'Google Chrome', 'Google Chrome Beta', 'Google Chrome Canary', 'Chromium', 'Firefox', 'Firefox Developer Edition', 'Microsoft Edge', 'Brave Browser', 'Opera', 'Vivaldi', 'Arc', 'Dia', 'Zen', 'Comet', 'Orion', 'ChatGPT Atlas', 'DuckDuckGo']
  : ['chrome', 'chromium', 'firefox', 'msedge', 'brave', 'opera', 'vivaldi', 'arc', 'dia', 'zen', 'comet', 'duckduckgo'];
// Paths start with / here and Tab completes them, so the suggestion list would be in the way.
export const TERMINALS = MAC
  ? ['Terminal', 'iTerm2', 'iTerm', 'Ghostty', 'Warp', 'kitty', 'Alacritty', 'WezTerm', 'Hyper']
  : ['WindowsTerminal', 'OpenConsole', 'conhost', 'cmd', 'powershell', 'pwsh', 'mintty', 'alacritty', 'wezterm-gui', 'warp', 'Hyper'];
const NICE = { chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', outlook: 'Outlook', olk: 'Outlook', notepad: 'Notepad', code: 'Visual Studio Code', explorer: 'File Explorer', windowsterminal: 'Windows Terminal' };
export const nice = (name) => NICE[name.toLowerCase()] ?? (MAC ? name : name.charAt(0).toUpperCase() + name.slice(1));
