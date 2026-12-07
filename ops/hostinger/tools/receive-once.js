// One-shot receiver: accepts exactly ONE valid JSON POST at /<RECV_PATH>, writes the body to OUT with
// mode 600, answers 200 and exits. It never logs, prints or echoes anything it receives.
// Anything else (wrong path, wrong method, a second request) gets an empty 404.
const http = require('http');
const fs = require('fs');

const PATH = '/' + (process.env.RECV_PATH || '');
const OUT = process.env.OUT || '/out/.env.fromdo';
const MAX_BYTES = 262144;
const LIFETIME_MS = 60 * 60 * 1000; // unused for an hour: exit by itself
if (PATH.length < 40) { process.exit(3); } // refuse a guessable path

let done = false;
const reply = (res, code, body = '') => {
  res.writeHead(code, { 'content-length': Buffer.byteLength(body), connection: 'close' });
  res.end(body);
};

const server = http.createServer((req, res) => {
  if (done || req.method !== 'POST' || req.url !== PATH) return reply(res, 404);
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BYTES) { reply(res, 413); req.destroy(); } else chunks.push(c);
  });
  req.on('end', () => {
    if (done || size > MAX_BYTES) return;
    const body = Buffer.concat(chunks);
    let obj;
    try { obj = JSON.parse(body.toString('utf8')); } catch { return reply(res, 400); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).length === 0) return reply(res, 400);
    done = true;
    const tmp = OUT + '.tmp';
    fs.writeFileSync(tmp, body, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, OUT);
    reply(res, 200, 'ok');
    server.close();
    setTimeout(() => process.exit(0), 300);
  });
});
server.listen(8080, '0.0.0.0');
setTimeout(() => process.exit(2), LIFETIME_MS);
