# Snipo for Windows, Mac and Linux

Type a shortcut in any app and it becomes your full text. Same account, folders and encryption as the browser extension and
the website: `src/main.js` runs the shared `../src/lib/vault.js`, and the window shows the website's own pages from `../site`.

## Build
GitHub builds and tests all three on every push (`.github/workflows/desktop.yml`); the installers are under Artifacts of the run.
By hand, `npm ci` first.
- **Windows** (from Linux or Mac, needs mingw-w64): `npm run win` makes `dist/Snipo-Setup-<version>.exe`.
- **Mac** (Apple silicon, macOS 13 or newer): `node pack-mac.mjs` on any system, then on a Mac
  `./finish-mac.sh dist/mac/Snipo-mac-unfinished.tar.gz <version>`, which needs only Apple's Command Line Tools.
- **Linux** (x64, needs a C compiler and the headers of libxkbcommon, AT-SPI and X11): `npm run linux` makes `dist/Snipo-<version>.deb` and `.rpm`.

`build.mjs` changes a few lines of the website's pages (`EDITS`). If those lines change there, the build stops and says which.

## How it types in other apps
`keys/` is a small helper in C, started by the app. `engine.c` and `match.c` decide, `win.c`, `mac.m` and `linux.c` talk to the system.
It keeps the last 64 typed characters in memory, never writes or sends them, and forgets them after a click, an arrow key or a
change of app. It knows the shortcuts, and gets one text at the moment its shortcut is typed.
- The key that completes a shortcut is held back, the rest is erased and the text goes in. If anything fails, the key is given back.
- Texts of one line up to 200 characters are typed. Others are pasted, and what was on the clipboard is put back.
- Password fields are left alone.
- On a Mac this needs the Accessibility permission, which macOS asks for again after an update, because the app isn't signed
  with a paid Apple account.

**Linux** has no way for one app to type into others that works everywhere, so the helper works below the desktop: it takes the
keyboards from the kernel and passes every key on through a virtual twin of each. That works the same on X11 and Wayland, and
if the helper ends, the kernel gives the keyboards back. Reading keyboards needs the group `input`; the installer gives it to
the helper file alone, not to the person or to Snipo, and the helper only runs when the installed Snipo starts it. A second helper without any
rights, `look.c`, asks the desktop (AT-SPI) for the app in front, the text field and the keyboard layout.

## Signing in through the browser
The app listens on 127.0.0.1 for one sign-in, at most ten minutes, and opens `snipo.app4arc.com/connect` (`../site/connect.js`) with a
random state and a public key made for it. After "Allow", the page asks the edge function `../supabase/functions/connect` for a one-time
code, seals it together with the vault key for that public key, and sends the browser back to 127.0.0.1. The app trades the code for a
sign-in of its own. The vault key never goes to the server. For this the website keeps its key exportable in the browser's storage.

## What is stored on the computer
The sign-in and vault key, locked with the system's own encryption (Keychain, DPAPI, on Linux the keyring), the encrypted snippets, settings and usage
counts. With "Stay signed in" off, the first two stay in memory only.

## New versions
At start and every 6 hours the app asks GitHub for the newest release (`src/update.js`). A newer one is shown in the window, in the
menu of the tray or menu bar icon. It is downloaded and its SHA-256 compared with the one GitHub publishes.
- Windows installs it once the window is closed and nobody has used the computer for a minute, one try for each version.
- Mac and Linux ask first, since macOS wants the typing permission again and Linux the password. `src/install.js` has both scripts.
- If Snipo can't replace itself, the button opens the download. "Update Snipo automatically" in the settings turns the downloading off;
  the message stays. The Store version leaves all of this to the Store.

To publish one: raise `buildNumber` in `package.json` and the two places in `electron-builder.yml` (and `version`, if it gets a new one), describe it in `releases/<version>.md`, push, then run the "Desktop apps" workflow
with "Publish this version as a release" ticked.

## Browsers
They are included from the start. The app replaces the browser extension: with both in one browser, both answer a shortcut.

## Limits
- Windows doesn't let Snipo type in apps that run as administrator.
- In terminals the suggestion list stays closed, since paths start with `/` there. Whole shortcuts still work.
- Linux: on Wayland the list of shortcuts can't sit at the caret, since no app may know where another's window is. With an input method
  such as ibus for Chinese or Japanese, Snipo leaves the keyboard alone. Without a keyring (GNOME Keyring, KWallet) the stored sign-in is only weakly
  protected: turn off "Stay signed in" there. Flatpak, Snap and ARM aren't offered.
- Neither the Windows nor the Mac app is signed with a paid certificate, so Windows SmartScreen and macOS warn on first start.

## Tests
`tests/match.c` checks the rules for when a shortcut counts, `tests/keys.mjs` types into a real text box (Windows, Mac, Wine, and through `tests/linux.sh` X11 and Wayland), `tests/installed.mjs` (Linux: `installed.sh`) installs and starts the built app, and
`tests/browser.cjs` signs in through the browser and updates, and `tests/app.cjs` runs the whole app on Linux with a stand-in for the helper (needs `../tests/server.sh`).
