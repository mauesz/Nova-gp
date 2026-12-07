const crypto = require('crypto');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const db = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 8080);
const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || '';

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('ERRO: defina JWT_SECRET com pelo menos 32 caracteres.');
  process.exit(1);
}
if (!ADMIN_PASSWORD_HASH) {
  console.error('ERRO: defina ADMIN_PASSWORD_HASH no ambiente.');
  process.exit(1);
}

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"],
    connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"]
  }
}}));
app.use(express.json({ limit: '20kb' }));

const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const activateLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const now = () => new Date().toISOString();
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const randomCode = () => crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{1,4}/g).join('-');
const audit = (event, licenseId = null, deviceRef = null, detail = '') =>
  db.prepare('INSERT INTO audit_log(event,license_id,device_ref,created_at,detail) VALUES(?,?,?,?,?)')
    .run(event, licenseId, deviceRef, now(), detail.slice(0, 180));

function verifyToken(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  try {
    req.user = jwt.verify(token, JWT_SECRET, { issuer: 'nova-play' });
    next();
  } catch {
    res.status(401).json({ error: 'Não autorizado.' });
  }
}
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Acesso exclusivo do administrador.' });
  next();
}
function resellerOnly(req, res, next) {
  if (req.user?.role !== 'reseller') return res.status(403).json({ error: 'Acesso exclusivo do revendedor.' });
  const reseller = db.prepare('SELECT id,username,display_name,status,credits,max_devices_per_license,license_validity_days FROM resellers WHERE id=?').get(req.user.sub);
  if (!reseller || reseller.status !== 'active') return res.status(403).json({ error: 'Conta de revendedor bloqueada ou inexistente.' });
  req.reseller = reseller;
  next();
}
function publicLicense(row) {
  return {
    id: row.id, code_hint: row.code_hint, label: row.label, status: row.status,
    max_devices: row.max_devices, expires_at: row.expires_at, created_at: row.created_at,
    reseller_id: row.reseller_id || null,
    devices: db.prepare("SELECT COUNT(*) AS n FROM devices WHERE license_id=? AND status='active'").get(row.id).n
  };
}
function publicReseller(row) {
  return {
    id: row.id, username: row.username, display_name: row.display_name,
    status: row.status, credits: row.credits,
    max_devices_per_license: row.max_devices_per_license,
    license_validity_days: row.license_validity_days, created_at: row.created_at
  };
}

app.post('/api/v1/admin/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' ||
      username !== ADMIN_USERNAME || !(await bcrypt.compare(password, ADMIN_PASSWORD_HASH))) {
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }
  const token = jwt.sign({ role: 'admin', sub: ADMIN_USERNAME }, JWT_SECRET, { expiresIn: '8h', issuer: 'nova-play' });
  res.json({ token, expires_in: 28800 });
});

app.post('/api/v1/reseller/login', loginLimiter, async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const reseller = db.prepare('SELECT * FROM resellers WHERE username=?').get(username);
  if (!reseller || reseller.status !== 'active' || !(await bcrypt.compare(password, reseller.password_hash))) {
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }
  const token = jwt.sign({ role: 'reseller', sub: reseller.id }, JWT_SECRET, { expiresIn: '8h', issuer: 'nova-play' });
  res.json({ token, expires_in: 28800, reseller: publicReseller(reseller) });
});

// Ativação pública para o app Android.
app.post('/api/v1/activate', activateLimiter, (req, res) => {
  const code = String(req.body?.activation_code || '').trim().toUpperCase();
  const deviceId = String(req.body?.device_id || '').trim();
  const deviceName = String(req.body?.device_name || 'Android TV').trim().slice(0, 80);
  if (!/^[A-F0-9]{4}(-[A-F0-9]{4}){3}$/.test(code) || !/^[A-Za-z0-9._:-]{6,128}$/.test(deviceId)) {
    return res.status(400).json({ success: false, message: 'Dados de ativação inválidos.' });
  }
  const license = db.prepare('SELECT * FROM licenses WHERE code_hash=?').get(sha(code));
  if (!license || license.status !== 'active' || (license.expires_at && Date.parse(license.expires_at) <= Date.now())) {
    audit('activation_denied', license?.id || null, deviceId, 'invalid_or_inactive');
    return res.status(403).json({ success: false, message: 'Código inválido, bloqueado ou expirado.' });
  }
  const existing = db.prepare('SELECT * FROM devices WHERE license_id=? AND device_id=?').get(license.id, deviceId);
  if (existing?.status === 'blocked') return res.status(403).json({ success: false, message: 'Este dispositivo está bloqueado.' });
  if (!existing) {
    const count = db.prepare("SELECT COUNT(*) AS n FROM devices WHERE license_id=? AND status='active'").get(license.id).n;
    if (count >= license.max_devices) return res.status(403).json({ success: false, message: 'Limite de dispositivos atingido.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  if (existing) {
    db.prepare('UPDATE devices SET device_name=?,token_hash=?,last_seen=? WHERE id=?').run(deviceName, sha(token), now(), existing.id);
  } else {
    db.prepare(`INSERT INTO devices(license_id,device_id,device_name,token_hash,first_seen,last_seen)
      VALUES(?,?,?,?,?,?)`).run(license.id, deviceId, deviceName, sha(token), now(), now());
  }
  audit('device_activated', license.id, deviceId);
  res.json({ success: true, token });
});

app.post('/api/v1/device/validate', (req, res) => {
  const deviceId = String(req.body?.device_id || '').trim();
  const token = String(req.body?.token || '').trim();
  if (!deviceId || !token || token.length > 256) return res.status(400).json({ valid: false, message: 'Dados inválidos.' });
  const device = db.prepare(`
    SELECT d.id AS device_pk, d.status AS device_status, l.status AS license_status, l.expires_at
    FROM devices d JOIN licenses l ON l.id=d.license_id
    WHERE d.device_id=? AND d.token_hash=?`).get(deviceId, sha(token));
  if (!device || device.device_status !== 'active' || device.license_status !== 'active' ||
      (device.expires_at && Date.parse(device.expires_at) <= Date.now())) {
    return res.status(403).json({ valid: false, message: 'Licença ou dispositivo sem autorização.' });
  }
  db.prepare('UPDATE devices SET last_seen=? WHERE id=?').run(now(), device.device_pk);
  res.json({ valid: true });
});
app.get('/api/v1/health', (_req, res) => res.json({ status: 'ok', service: 'nova-play-license-api' }));

// Área exclusiva do administrador principal.
app.use('/api/v1/admin', verifyToken, adminOnly);

app.get('/api/v1/admin/summary', (_req, res) => {
  res.json({
    licenses: db.prepare('SELECT COUNT(*) AS n FROM licenses').get().n,
    active_licenses: db.prepare("SELECT COUNT(*) AS n FROM licenses WHERE status='active'").get().n,
    active_devices: db.prepare("SELECT COUNT(*) AS n FROM devices WHERE status='active'").get().n,
    resellers: db.prepare('SELECT COUNT(*) AS n FROM resellers').get().n,
    available_credits: db.prepare('SELECT COALESCE(SUM(credits),0) AS n FROM resellers').get().n
  });
});
app.get('/api/v1/admin/licenses', (_req, res) => {
  res.json(db.prepare('SELECT * FROM licenses ORDER BY created_at DESC').all().map(publicLicense));
});
app.post('/api/v1/admin/licenses', (req, res) => {
  const label = String(req.body?.label || '').trim().slice(0, 80);
  const maxDevices = Number(req.body?.max_devices || 1);
  const days = Number(req.body?.validity_days || 30);
  if (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 50 || !Number.isInteger(days) || days < 1 || days > 3650)
    return res.status(400).json({ error: 'Limite de dispositivos ou validade inválida.' });
  const code = randomCode(), id = crypto.randomUUID(), expires = new Date(Date.now() + days * 86400000).toISOString();
  db.prepare(`INSERT INTO licenses(id,code_hash,code_hint,label,status,max_devices,expires_at,created_at,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(id, sha(code), '••••-' + code.slice(-4), label, 'active', maxDevices, expires, now(), req.user.sub);
  audit('license_created_admin', id);
  res.status(201).json({ ...publicLicense(db.prepare('SELECT * FROM licenses WHERE id=?').get(id)), activation_code: code });
});
app.patch('/api/v1/admin/licenses/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM licenses WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Licença não encontrada.' });
  const status = req.body?.status, label = req.body?.label, maxDevices = req.body?.max_devices;
  if (status !== undefined && !['active','blocked','expired'].includes(status)) return res.status(400).json({ error: 'Status inválido.' });
  if (maxDevices !== undefined && (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 50)) return res.status(400).json({ error: 'Limite inválido.' });
  db.prepare('UPDATE licenses SET status=?,label=?,max_devices=? WHERE id=?')
    .run(status ?? row.status, label === undefined ? row.label : String(label).slice(0,80), maxDevices ?? row.max_devices, row.id);
  audit('license_updated', row.id);
  res.json(publicLicense(db.prepare('SELECT * FROM licenses WHERE id=?').get(row.id)));
});
app.delete('/api/v1/admin/licenses/:id', (req, res) => {
  const result = db.prepare('DELETE FROM licenses WHERE id=?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Licença não encontrada.' });
  audit('license_deleted', req.params.id);
  res.json({ success: true });
});
app.get('/api/v1/admin/licenses/:id/devices', (req, res) => {
  res.json(db.prepare(`SELECT id,device_id,device_name,status,first_seen,last_seen FROM devices WHERE license_id=? ORDER BY last_seen DESC`).all(req.params.id));
});
app.patch('/api/v1/admin/devices/:id', (req, res) => {
  const status = req.body?.status;
  if (!['active','blocked'].includes(status)) return res.status(400).json({ error: 'Status inválido.' });
  const result = db.prepare('UPDATE devices SET status=? WHERE id=?').run(status, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Dispositivo não encontrado.' });
  audit('device_' + status, null, String(req.params.id));
  res.json({ success: true });
});
app.delete('/api/v1/admin/devices/:id', (req, res) => {
  const result = db.prepare('DELETE FROM devices WHERE id=?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Dispositivo não encontrado.' });
  audit('device_removed', null, String(req.params.id));
  res.json({ success: true });
});

// Administração de revendedores: somente o administrador principal cria, bloqueia e credita.
app.get('/api/v1/admin/resellers', (_req, res) => {
  res.json(db.prepare('SELECT * FROM resellers ORDER BY created_at DESC').all().map(publicReseller));
});
app.post('/api/v1/admin/resellers', async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.display_name || '').trim().slice(0, 80);
  const credits = Number(req.body?.credits || 0);
  const maxDevices = Number(req.body?.max_devices_per_license || 1);
  const validity = Number(req.body?.license_validity_days || 30);
  if (!/^[a-z0-9._-]{4,32}$/.test(username) || password.length < 10 || !displayName ||
      !Number.isInteger(credits) || credits < 0 || credits > 100000 ||
      !Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 50 ||
      !Number.isInteger(validity) || validity < 1 || validity > 3650) {
    return res.status(400).json({ error: 'Dados inválidos. Usuário: 4–32 caracteres; senha: mínimo 10; informe nome e limites válidos.' });
  }
  if (db.prepare('SELECT 1 FROM resellers WHERE username=?').get(username)) return res.status(409).json({ error: 'Este usuário já existe.' });
  const id = crypto.randomUUID(), hash = await bcrypt.hash(password, 12);
  db.prepare(`INSERT INTO resellers(id,username,password_hash,display_name,status,credits,max_devices_per_license,license_validity_days,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(id, username, hash, displayName, 'active', credits, maxDevices, validity, now());
  if (credits > 0) db.prepare(`INSERT INTO credit_ledger(reseller_id,amount,balance_after,reason,created_at,created_by)
    VALUES(?,?,?,?,?,?)`).run(id, credits, credits, 'Crédito inicial', now(), req.user.sub);
  audit('reseller_created', null, id, `credits=${credits}`);
  res.status(201).json(publicReseller(db.prepare('SELECT * FROM resellers WHERE id=?').get(id)));
});
app.post('/api/v1/admin/resellers/:id/credits', (req, res) => {
  const amount = Number(req.body?.amount);
  const reason = String(req.body?.reason || 'Recarga de créditos').trim().slice(0,100);
  if (!Number.isInteger(amount) || amount < 1 || amount > 100000) return res.status(400).json({ error: 'Informe uma quantidade positiva de créditos.' });
  const reseller = db.prepare('SELECT * FROM resellers WHERE id=?').get(req.params.id);
  if (!reseller) return res.status(404).json({ error: 'Revendedor não encontrado.' });
  const tx = db.transaction(() => {
    const fresh = db.prepare('SELECT * FROM resellers WHERE id=?').get(reseller.id);
    if (!fresh) throw new Error('Revendedor não encontrado.');
    const balance = fresh.credits + amount;
    db.prepare('UPDATE resellers SET credits=? WHERE id=?').run(balance, fresh.id);
    db.prepare(`INSERT INTO credit_ledger(reseller_id,amount,balance_after,reason,created_at,created_by)
      VALUES(?,?,?,?,?,?)`).run(fresh.id, amount, balance, reason, now(), req.user.sub);
    return db.prepare('SELECT * FROM resellers WHERE id=?').get(fresh.id);
  });
  const updated = tx();
  audit('reseller_credits_added', null, reseller.id, `amount=${amount}`);
  res.json(publicReseller(updated));
});
app.patch('/api/v1/admin/resellers/:id', (req, res) => {
  const reseller = db.prepare('SELECT * FROM resellers WHERE id=?').get(req.params.id);
  if (!reseller) return res.status(404).json({ error: 'Revendedor não encontrado.' });
  const status = req.body?.status;
  const maxDevices = req.body?.max_devices_per_license;
  const validity = req.body?.license_validity_days;
  if (status !== undefined && !['active','blocked'].includes(status)) return res.status(400).json({ error: 'Status inválido.' });
  if (maxDevices !== undefined && (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 50)) return res.status(400).json({ error: 'Limite de dispositivos inválido.' });
  if (validity !== undefined && (!Number.isInteger(validity) || validity < 1 || validity > 3650)) return res.status(400).json({ error: 'Validade inválida.' });
  db.prepare('UPDATE resellers SET status=?,max_devices_per_license=?,license_validity_days=? WHERE id=?')
    .run(status ?? reseller.status, maxDevices ?? reseller.max_devices_per_license, validity ?? reseller.license_validity_days, reseller.id);
  audit('reseller_updated', null, reseller.id);
  res.json(publicReseller(db.prepare('SELECT * FROM resellers WHERE id=?').get(reseller.id)));
});
app.get('/api/v1/admin/resellers/:id/credits', (req, res) => {
  const reseller = db.prepare('SELECT id,display_name,username,credits FROM resellers WHERE id=?').get(req.params.id);
  if (!reseller) return res.status(404).json({ error: 'Revendedor não encontrado.' });
  const rows = db.prepare(`SELECT id,amount,balance_after,reason,created_at,created_by
    FROM credit_ledger WHERE reseller_id=? ORDER BY id DESC LIMIT 250`).all(req.params.id);
  const totals = db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN amount>0 THEN amount ELSE 0 END),0) AS recharged,
    COALESCE(SUM(CASE WHEN amount<0 THEN -amount ELSE 0 END),0) AS consumed,
    COUNT(*) AS operations
    FROM credit_ledger WHERE reseller_id=?`).get(req.params.id);
  res.json({ reseller, totals, entries: rows.map(row => ({ ...row,
    type: row.amount > 0 ? 'recarga' : 'consumo', amount: Math.abs(row.amount) })) });
});
app.get('/api/v1/admin/audit', (_req, res) => {
  res.json(db.prepare('SELECT event,license_id,device_ref,created_at,detail FROM audit_log ORDER BY id DESC LIMIT 100').all());
});

// Portal de revendedor: permissões limitadas. Não pode creditar, mudar regras, bloquear licenças ou ver outros revendedores.
app.use('/api/v1/reseller', verifyToken, resellerOnly);
app.get('/api/v1/reseller/me', (req, res) => res.json(publicReseller(req.reseller)));
app.get('/api/v1/reseller/summary', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) AS n FROM licenses WHERE reseller_id=?').get(req.reseller.id).n;
  const active = db.prepare("SELECT COUNT(*) AS n FROM licenses WHERE reseller_id=? AND status='active'").get(req.reseller.id).n;
  res.json({ credits: req.reseller.credits, licenses: total, active_licenses: active });
});
app.get('/api/v1/reseller/licenses', (req, res) => {
  res.json(db.prepare('SELECT * FROM licenses WHERE reseller_id=? ORDER BY created_at DESC').all(req.reseller.id).map(publicLicense));
});
app.post('/api/v1/reseller/licenses', (req, res) => {
  const label = String(req.body?.label || '').trim().slice(0, 80);
  if (req.reseller.credits < 1) return res.status(402).json({ error: 'Créditos insuficientes. Solicite uma recarga ao administrador.' });
  const code = randomCode(), id = crypto.randomUUID();
  const expires = new Date(Date.now() + req.reseller.license_validity_days * 86400000).toISOString();
  const tx = db.transaction(() => {
    const fresh = db.prepare("SELECT credits,status FROM resellers WHERE id=?").get(req.reseller.id);
    if (!fresh || fresh.status !== 'active' || fresh.credits < 1) throw new Error('Créditos insuficientes ou conta bloqueada.');
    db.prepare('UPDATE resellers SET credits=credits-1 WHERE id=?').run(req.reseller.id);
    db.prepare(`INSERT INTO licenses(id,code_hash,code_hint,label,status,max_devices,expires_at,created_at,created_by,reseller_id)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, sha(code), '••••-' + code.slice(-4), label, 'active',
      req.reseller.max_devices_per_license, expires, now(), req.reseller.username, req.reseller.id);
    const balance = fresh.credits - 1;
    db.prepare(`INSERT INTO credit_ledger(reseller_id,amount,balance_after,reason,created_at,created_by)
      VALUES(?,?,?,?,?,?)`).run(req.reseller.id, -1, balance, 'Emissão de código de cliente', now(), req.reseller.username);
  });
  try { tx(); } catch (e) { return res.status(409).json({ error: e.message }); }
  audit('reseller_license_created', id, req.reseller.id);
  res.status(201).json({ ...publicLicense(db.prepare('SELECT * FROM licenses WHERE id=?').get(id)), activation_code: code,
    credits_remaining: db.prepare('SELECT credits FROM resellers WHERE id=?').get(req.reseller.id).credits });
});

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
app.use((_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
app.listen(PORT, () => console.log(`NOVA PLAY License API rodando na porta ${PORT}`));
