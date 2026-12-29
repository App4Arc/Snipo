# Snipo

A browser extension that swaps short codes for full text. Snippets are encrypted
on the user's computer; Supabase stores only the encrypted form.

## Build
`npm run build`, with nothing to install. It writes `dist/chrome`, `dist/firefox`, `dist/safari` and a zip of each. `node icons.cjs` redraws
the icons from `site/icon.svg`.

## Install
- **Chrome, Edge, Brave, Opera**: unzip the Chrome package into a folder you will keep. Open `chrome://extensions`
  (`edge://extensions` in Edge), turn on Developer mode, choose Load unpacked, pick the folder.
- **Firefox 140 or newer**: open `about:debugging#/runtime/this-firefox`, choose Load Temporary Add-on, pick the Firefox zip.
  Firefox removes it on restart until Mozilla has signed it (addons.mozilla.org).
- **Safari**: needs a Mac with Xcode. Run
  `xcrun safari-web-extension-packager dist/safari --app-name Snipo --bundle-identifier com.app4arc.snipo --macos-only --copy-resources`
  then press Run in Xcode, and turn on Safari > Settings > Developer > Allow unsigned extensions.

Pages that are already open work straight away.

## Database
Supabase project `snipo` (`uigkdshyiwcyahiaktrd`, Mumbai, free plan). Tables are in `supabase/schema.sql`; its address and
publishable key are in `src/config.js`. The publishable key is meant to be public. Never add a secret key.

## The website
Everything but the toolbar popup is at https://snipo-app4arc.vercel.app/account (`SITE` in `src/config.js`): sign-in, snippets,
folders, usage, trash and your account. With the extension there, the page is only the screen: `src/bridge.js`, which runs on that site alone, connects it to the
extension, and the extension encrypts and talks to Supabase. Without the extension (or with one older than 3.1), the page runs the
same `src/lib/vault.js` itself (`site/web.js`), so people can sign in and save snippets anywhere. Either way the page can see your
snippets while it is open. Its security policy lets it talk to Supabase and nothing else, but whoever can publish to that website
could change it, so keep the Vercel account safe.

## Email codes
Sign-up and password reset ask for a code from an email. Supabase's built-in email reaches only members of your own Supabase
team, and on the free plan its wording can't be changed. To send codes to everyone:
1. Authentication > Emails > SMTP Settings: turn on custom SMTP. For Gmail: host `smtp.gmail.com`, port `465`, username and
   sender your Gmail address, password a Google app password (needs 2-step verification on).
2. Authentication > Emails > Templates: paste `supabase/email/confirm-signup.html` into Confirm sign up and
   `supabase/email/reset-password.html` into Reset password.
Until then, people can paste the link from the email into the code box.

## How the encryption works
- The password goes through PBKDF2-SHA-256 (600,000 rounds, OWASP's advice), then HKDF makes two unrelated keys: a login key,
  which is what Supabase receives as "the password", and a wrap key, which never leaves the computer.
- A random 256-bit vault key encrypts each snippet (shortcut, name and text) with AES-256-GCM. Each value is bound to its owner and
  its row, and padded so its exact length doesn't show.
- The vault key is stored only wrapped: once by the wrap key, once by the recovery key.
- Row-level security lets each account reach only its own rows.
- Web pages never receive the snippets. Snipo's own script in the page learns the shortcuts. While the suggestion list is open it
  also gets the name (or the first 70 characters) of at most six matches, drawn where the page's code can't read it. It gets a
  full text only when its shortcut is really typed or picked. Password and card fields are skipped.

What the server can still see: email address, number of snippets, rough sizes, and when they change. A hostile server could also
hide a snippet or return an older version of it. Losing both the password and the recovery key means the snippets are gone.

## Folders, trash and usage
A folder is one more encrypted row, and each snippet's encrypted part says which folder it is in, so the server sees neither names
nor which rows are folders. Deleting a folder keeps its snippets. A deleted snippet stops working and waits in the trash until it
is deleted for good; nothing leaves the trash by itself. Usage counts stay on this computer.

## Suggestion list and toolbar icon
Typing the start of a shortcut opens a list of matches under the caret. Up and Down choose, Enter or Tab inserts, Esc closes it.
After a lone `/` nothing is chosen yet, so Enter still sends or breaks the line.
The toolbar icon is faded wherever Snipo can't work (browser pages, stores, Google Docs and Slides), on sites where it is turned
off, and while signed out. Hovering over it says why.

## Limits
A shortcut that starts with / fires only at the start of a line or after a space, bracket or quote, so web addresses stay as typed.
Shortcuts may start with other characters too. Apps with their own / menu, such as Slack and Notion, open it while you type.
Google Docs draws its own text, so shortcuts don't expand there; copy from the toolbar button instead. Browsers don't allow
extensions on their own settings pages or stores. Don't change a user's email in Supabase: the login key is tied to it.

## Tests
`tests/server.sh` starts Supabase's real login and API servers (Docker, local Postgres 16); `tests/e2e.cjs` runs Chromium,
`tests/firefox.cjs` runs Firefox.

## Website
`site/` is https://snipo-app4arc.vercel.app (App4Arc's Vercel project `snipo-app4arc`, root folder `site`). Pushing to main publishes it. Supabase's
Site URL should point to it, so email links land on a page that says what to do next. `tests/site.cjs` checks it after `npm i && npm run build`
in `site/`, and `tests/web.cjs` checks it without the extension. Its first address, `snipo-app.vercel.app`, sends visitors on.

Pages that are already open work straight away.

## Database
Supabase project `snipo` (`uigkdshyiwcyahiaktrd`, Mumbai, free plan). Tables are in `supabase/schema.sql`; its address and
publishable key are in `src/config.js`. The publishable key is meant to be public. Never add a secret key.

## The website
Everything but the toolbar popup is at https://snipo-app4arc.vercel.app/account (`SITE` in `src/config.js`): sign-in, snippets,
folders, usage, trash and your account. With the extension there, the page is only the screen: `src/bridge.js`, which runs on that site alone, connects it to the
extension, and the extension encrypts and talks to Supabase. Without the extension (or with one older than 3.1), the page runs the
same `src/lib/vault.js` itself (`site/web.js`), so people can sign in and save snippets anywhere. Either way the page can see your
snippets while it is open. Its security policy lets it talk to Supabase and nothing else, but whoever can publish to that website
could change it, so keep the Vercel account safe.

## Email codes
Sign-up and password reset ask for a code from an email. Supabase's built-in email reaches only members of your own Supabase
team, and on the free plan its wording can't be changed. To send codes to everyone:
1. Authentication > Emails > SMTP Settings: turn on custom SMTP. For Gmail: host `smtp.gmail.com`, port `465`, username and
   sender your Gmail address, password a Google app password (needs 2-step verification on).
2. Authentication > Emails > Templates: paste `supabase/email/confirm-signup.html` into Confirm sign up and
   `supabase/email/reset-password.html` into Reset password.
Until then, people can paste the link from the email into the code box.

## How the encryption works
- The password goes through PBKDF2-SHA-256 (600,000 rounds, OWASP's advice), then HKDF makes two unrelated keys: a login key,
  which is what Supabase receives as "the password", and a wrap key, which never leaves the computer.
- A random 256-bit vault key encrypts each snippet (shortcut, name and text) with AES-256-GCM. Each value is bound to its owner and
  its row, and padded so its exact length doesn't show.
- The vault key is stored only wrapped: once by the wrap key, once by the recovery key.
- Row-level security lets each account reach only its own rows.
- Web pages never receive the snippets. Snipo's own script in the page learns the shortcuts. While the suggestion list is open it
  also gets the name (or the first 70 characters) of at most six matches, drawn where the page's code can't read it. It gets a
  full text only when its shortcut is really typed or picked. Password and card fields are skipped.

What the server can still see: email address, number of snippets, rough sizes, and when they change. A hostile server could also
hide a snippet or return an older version of it. Losing both the password and the recovery key means the snippets are gone.

## Folders, trash and usage
A folder is one more encrypted row, and each snippet's encrypted part says which folder it is in, so the server sees neither names
nor which rows are folders. Deleting a folder keeps its snippets. A deleted snippet stops working and waits in the trash until it
is deleted for good; nothing leaves the trash by itself. Usage counts stay on this computer.

## Suggestion list and toolbar icon
Typing the start of a shortcut opens a list of matches under the caret. Up and Down choose, Enter or Tab inserts, Esc closes it.
After a lone `/` nothing is chosen yet, so Enter still sends or breaks the line.
The toolbar icon is faded wherever Snipo can't work (browser pages, stores, Google Docs and Slides), on sites where it is turned
off, and while signed out. Hovering over it says why.

## Limits
A shortcut that starts with / fires only at the start of a line or after a space, bracket or quote, so web addresses stay as typed.
Shortcuts may start with other characters too. Apps with their own / menu, such as Slack and Notion, open it while you type.
Google Docs draws its own text, so shortcuts don't expand there; copy from the toolbar button instead. Browsers don't allow
extensions on their own settings pages or stores. Don't change a user's email in Supabase: the login key is tied to it.

## Tests
`tests/server.sh` starts Supabase's real login and API servers (Docker, local Postgres 16); `tests/e2e.cjs` runs Chromium,
`tests/firefox.cjs` runs Firefox.

## Website
`site/` is https://snipo-app4arc.vercel.app (Vercel project `snipo`, no Git connection). Supabase's Site URL should
point to it, so email links land on a page that says what to do next. `tests/site.cjs` checks it after `npm i && npm run build`
in `site/`. To publish, deploy `site/vercel.json` with a `package.json` whose build script downloads this repository at one commit,
builds `site/` and moves `dist` up. It has to delete `repo` and `dist` first, which Vercel keeps from the last build. `tests/web.cjs` checks the site without the extension.
