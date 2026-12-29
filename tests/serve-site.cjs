// The built website on port 9100, with the headers and addresses it has on Vercel. Its first page needs
// App4Arc's website on port 3000 (npm run demo in that repo); APP4ARC=https://app4arc.com uses the live one.
const http = require('http'), fs = require('fs'); const S = __dirname + '/../site', A = process.env.APP4ARC || 'http://127.0.0.1:3000';
const LIVE = /https:\/\/usvfxwybjdqjiubmrbuc\.supabase\.co/g, TEST = 'http://127.0.0.1:9000'; // the test database instead of the real one
const { headers, rewrites } = JSON.parse(fs.readFileSync(S + '/vercel.json'));
const fits = (source, p) => p.match(new RegExp('^' + source.replace(':path*', '(.*)') + '$'));
http.createServer(async (q, s) => { let p = q.url.split('?')[0];
  for (const h of headers) if (fits(h.source, p)) for (const { key, value } of h.headers) s.setHeader(key, value.replace(LIVE, TEST));
  const to = rewrites.find((r) => fits(r.source, p));
  if (to) { const [, rest = ''] = fits(to.source, p); const r = await fetch(to.destination.replace('https://app4arc.com', A).replace(':path*', rest), { redirect: 'manual' });
    for (const k of ['content-type', 'location']) if (r.headers.get(k)) s.setHeader(k, r.headers.get(k)); s.writeHead(r.status); return s.end(Buffer.from(await r.arrayBuffer())); }
  if (!p.includes('.')) p += '.html'; const f = S + '/dist' + p; if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.setHeader('content-type', { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2' }[f.split('.').pop()]); s.end(f.endsWith('.js') ? fs.readFileSync(f, 'utf8').replace(LIVE, TEST) : fs.readFileSync(f)); }).listen(9100, '127.0.0.1');
