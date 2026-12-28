// The built website on port 9100, with the headers it has on Vercel
const http = require('http'), fs = require('fs'); const S = __dirname + '/../site';
const LIVE = /https:\/\/uigkdshyiwcyahiaktrd\.supabase\.co/g, TEST = 'http://127.0.0.1:9000'; // the test database instead of the real one
const csp = JSON.parse(fs.readFileSync(S + '/vercel.json')).headers[0].headers[0].value.replace(LIVE, TEST);
http.createServer((q, s) => { let p = q.url.split('?')[0]; if (p === '/') p = '/index'; if (!p.includes('.')) p += '.html'; const f = S + '/dist' + p; if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.setHeader('content-security-policy', csp); s.setHeader('content-type', { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2' }[f.split('.').pop()]); s.end(f.endsWith('.js') ? fs.readFileSync(f, 'utf8').replace(LIVE, TEST) : fs.readFileSync(f)); }).listen(9100, '127.0.0.1');
