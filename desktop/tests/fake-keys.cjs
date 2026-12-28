#!/usr/bin/env node
// Stands in for the helper in app.cjs: writes down what Snipo sends, says what the test tells it to.
const fs = require('fs'); const D = process.env.SNIPO_FAKE; let at = 0;
fs.writeFileSync(D + '/in', ''); fs.writeFileSync(D + '/out', '');
process.stdin.on('data', (d) => fs.appendFileSync(D + '/in', d)).on('end', () => process.exit());
console.log('ready');
setInterval(() => { const s = fs.readFileSync(D + '/out', 'utf8'); if (s.length > at) { process.stdout.write(s.slice(at)); at = s.length; } }, 20);
