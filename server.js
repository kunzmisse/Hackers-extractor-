const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const dns = require('dns').promises, net = require('net');
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const MAX_BYTES = 2 * 1024 * 1024;

/* Limite simple : 40 demandes par minute et par visiteur */
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now); hits.set(ip, list);
  return list.length > 40;
}

/* Sécurité : on refuse les adresses internes (réseau privé, localhost...) */
function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  if (l === '::1' || l === '::') return true;
  if (l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80')) return true;
  if (l.startsWith('::ffff:')) { const r = l.slice(7); return r.includes('.') ? isPrivate(r) : true; }
  return false;
}

async function get(url, redirects = 0) {
  let u;
  try { u = new URL(url); } catch (e) { throw new Error('Adresse invalide.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Seules les adresses http et https sont acceptées.');
  let addr;
  try { addr = await dns.lookup(u.hostname); } catch (e) { throw new Error('Site introuvable.'); }
  if (isPrivate(addr.address)) throw new Error('Cette adresse n’est pas autorisée.');
  const lib = u.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const req = lib.request(u, {
      method: 'GET', timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ExtracteurDeCode/1.0)', 'Accept': '*/*', 'Accept-Encoding': 'identity' },
      lookup: (h, o, cb) => o && o.all
        ? cb(null, [{ address: addr.address, family: addr.family }])
        : cb(null, addr.address, addr.family)
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error('Trop de redirections.'));
        return resolve(get(new URL(res.headers.location, u).href, redirects + 1));
      }
      let size = 0; const chunks = [];
      res.on('data', c => {
        size += c.length;
        if (size > MAX_BYTES) { req.destroy(); return reject(new Error('Fichier trop gros (2 Mo maximum).')); }
        chunks.push(c);
      });
      res.on('end', () => resolve({ url: u.href, status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Le site met trop de temps à répondre.')); });
    req.on('error', () => reject(new Error('Impossible de joindre le site.')));
    req.end();
  });
}

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/api/fetch') {
    if (limited(req.headers['x-forwarded-for'] || req.socket.remoteAddress)) return send(res, 429, { error: 'Trop de demandes, attends une minute.' });
    try { return send(res, 200, await get(u.searchParams.get('url') || '')); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  let file = path.normalize(path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Page introuvable'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log('Serveur prêt sur le port ' + PORT));
