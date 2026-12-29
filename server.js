// ============================================================
//  Inventario Distrileco — toma de inventario con el celular
//  Node.js + Express + SQL Server (factu50)
//  Vibras Positivas HM · Caucasia, Antioquia
// ============================================================
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const express = require('express');
const sql = require('mssql');
const Q = require('./consultas');
const UNIDADES = require('./unidades');
const montarBarras = require('./barras');

const CFG = {
  puertoHttp: Number(process.env.PUERTO_HTTP || 3000),
  puertoHttps: Number(process.env.PUERTO_HTTPS || 3443),
  borrarSesionAlCerrar: (process.env.BORRAR_SESION_AL_CERRAR || 'si').toLowerCase() !== 'no',
  privComparativo: (process.env.PRIV_COMPARATIVO || 'administrador,consulta').toLowerCase().split(',').map(s => s.trim()),
  // Mes en que se graba el inventario en todos los celulares (AAAAMM). Vacío = mes actual.
  mesFijo: /^\d{6}$/.test((process.env.MES_INVENTARIO || '').trim()) ? process.env.MES_INVENTARIO.trim() : '',
  horasToken: Number(process.env.HORAS_SESION || 12),
};

const dbConfig = {
  server: process.env.DB_SERVIDOR || 'localhost',
  database: process.env.DB_BASE || 'factu50',
  user: process.env.DB_USUARIO,
  password: process.env.DB_CLAVE,
  port: process.env.DB_PUERTO ? Number(process.env.DB_PUERTO) : undefined,
  pool: { max: 30, min: 0, idleTimeoutMillis: 30000 },
  requestTimeout: 60000,
  options: {
    instanceName: process.env.DB_INSTANCIA || undefined,
    encrypt: (process.env.DB_CIFRAR || 'no') === 'si',
    trustServerCertificate: true,
    useUTC: false,
  },
};
if (dbConfig.options.instanceName) delete dbConfig.port;

let pool;
async function db() {
  if (pool && pool.connected) return pool;
  pool = await new sql.ConnectionPool(dbConfig).connect();
  pool.on('error', e => console.error('[SQL]', e.message));
  return pool;
}

// ---------- Turnos: muchos celulares grabando a la vez ----------
// Cada grabación pide turno (sp_getapplock) para que dos celulares no se bloqueen entre sí.
// Si SQL Server igual escoge una como víctima (error 1205) o el turno se demora, se repite sola:
// la transacción ya se reversó completa, así que nunca queda contado dos veces.
const PEDIR_TURNO = `
    DECLARE @x int;
    EXEC @x = sp_getapplock @Resource = @recurso, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
    SELECT @x AS turno`;
const espera = ms => new Promise(r => setTimeout(r, ms));
async function enTurno(recurso, fn) {
  for (let intento = 1; ; intento++) {
    const tx = new sql.Transaction(await db());
    await tx.begin();
    try {
      const t = await new sql.Request(tx).input('recurso', sql.NVarChar(60), recurso).query(PEDIR_TURNO);
      if (t.recordset[0].turno < 0) throw Object.assign(new Error('Hay muchos celulares grabando. Intente de nuevo.'), { number: 1205 });
      const r = await fn(tx);
      await tx.commit();
      return r;
    } catch (e) {
      await tx.rollback().catch(() => {});
      if (e.number !== 1205 || intento >= 5) throw e;
      console.warn(`[Turno] ${ahoraBogota()} choque en ${recurso}, reintento ${intento}`);
      await espera(100 * intento + Math.random() * 200);
    }
  }
}

// ---------- Hora real de Colombia (America/Bogota) ----------
function partesBogota(d = new Date()) {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  if (p.hour === '24') p.hour = '00';
  return p;
}
const ahoraBogota = () => { const p = partesBogota(); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; };
const mesBogota = () => { const p = partesBogota(); return CFG.mesFijo || `${p.year}${p.month}`; };

// ---------- Esquema de las tablas WAP (se lee al arrancar) ----------
const TABLAS = ['WAPSESSION', 'WAPDETALLE', 'WAPINFORME', 'WAPDETINF', 'USUARIO'];
const NUMERICOS = ['int', 'bigint', 'smallint', 'tinyint', 'numeric', 'decimal', 'float', 'real', 'money'];
const TEXTO = ['char', 'varchar', 'nchar', 'nvarchar', 'text', 'ntext'];
let ESQ = {};
let AVISOS = [];

async function leerEsquema() {
  const p = await db();
  const r = await p.request().query(`
    SELECT c.TABLE_NAME AS t, c.COLUMN_NAME AS c, c.DATA_TYPE AS tipo, c.CHARACTER_MAXIMUM_LENGTH AS largo,
           COLUMNPROPERTY(OBJECT_ID(c.TABLE_SCHEMA + '.' + c.TABLE_NAME), c.COLUMN_NAME, 'IsIdentity') AS ident
    FROM INFORMATION_SCHEMA.COLUMNS c
    WHERE c.TABLE_NAME IN (${TABLAS.map(t => `'${t}'`).join(',')})`);
  ESQ = {};
  r.recordset.forEach(x => {
    const t = x.t.toUpperCase();
    (ESQ[t] = ESQ[t] || {})[x.c.toUpperCase()] = { tipo: x.tipo.toLowerCase(), largo: x.largo, ident: x.ident === 1 };
  });
  AVISOS = TABLAS.filter(t => !ESQ[t]).map(t => `No encontré la tabla ${t} en ${dbConfig.database}`);
  console.log('[Esquema]', JSON.stringify(ESQ));
  if (AVISOS.length) console.warn('[Aviso]', AVISOS.join(' | '));
}
const col = (t, c) => (ESQ[t] && ESQ[t][c]) || { tipo: 'varchar', largo: null, ident: false };
const esNum = (t, c) => NUMERICOS.includes(col(t, c).tipo);
const esTexto = (t, c) => TEXTO.includes(col(t, c).tipo);
// Recorta texto al largo de la columna para que SQL no rechace el INSERT
const corta = (t, c, v) => { const L = col(t, c).largo; v = v == null ? '' : String(v); return L && L > 0 ? v.slice(0, L) : v; };

// Nueva llave para SESSION_ID / ID: identidad, número o texto según la columna.
// El número nuevo debe ser mayor que el de la tabla Y que el de su tabla de líneas
// (WAPDETALLE / WAPDETINF): el sistema anterior dejó líneas huérfanas con números que ya no
// tienen encabezado, y si se reutilizan esos números aparecen ítems que nadie contó.
const HIJA = { WAPSESSION: 'WAPDETALLE', WAPINFORME: 'WAPDETINF' };
async function nuevaLlave(req, tabla, columna) {
  const k = col(tabla, columna);
  if (k.ident) return null;
  const hija = HIJA[tabla];
  const r = await req.query(`
    SELECT ISNULL(MAX(n), 0) + 1 AS n FROM (
      SELECT MAX(TRY_CAST(${columna} AS bigint)) AS n FROM ${tabla} WITH (UPDLOCK, HOLDLOCK)
      ${hija ? `UNION ALL SELECT MAX(TRY_CAST(${columna} AS bigint)) FROM ${hija} WITH (UPDLOCK, HOLDLOCK)` : ''}
    ) x`);
  return String(r.recordset[0].n);
}

// ---------- Ingreso ----------
const TOKENS = new Map();      // token -> { usuario, vence }
const FALLOS = new Map();      // ip -> { n, desde }
const md5 = s => crypto.createHash('md5').update(String(s), 'utf8').digest('hex');

function autenticado(req, res, next) {
  const tk = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = TOKENS.get(tk);
  if (!s || s.vence < Date.now()) { if (s) TOKENS.delete(tk); return res.status(401).json({ error: 'sesion' }); }
  req.u = s.usuario; next();
}
const puedeComparar = u => CFG.privComparativo.includes((u.priv || '').toLowerCase());
// Conteo ciego: quien no es administrador/consulta nunca recibe el saldo ni la diferencia
const OCULTAR = ['saldo', 'diferencia', 'con_dif', 'nuevoEnBodega', 'costo', 'conteo'];
const ciego = (u, d) => {
  if (puedeComparar(u)) return d;
  const q = o => { const c = { ...o }; OCULTAR.forEach(k => delete c[k]); return c; };
  return Array.isArray(d) ? d.map(q) : q(d);
};

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('/vendor/zxing.min.js', (req, res) => res.sendFile(require.resolve('@zxing/library/umd/index.min.js')));

const h = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  console.error('[Error]', req.method, req.path, e.message);
  res.status(500).json({ error: 'servidor', detalle: e.message });
});

app.get('/api/salud', h(async (req, res) => {
  let ok = false; try { await (await db()).request().query('SELECT 1 AS x'); ok = true; } catch (e) {}
  res.json({ ok, base: dbConfig.database, hora: ahoraBogota(), avisos: AVISOS });
}));

app.post('/api/login', h(async (req, res) => {
  const ip = req.ip;
  const f = FALLOS.get(ip);
  if (f && f.n >= 8 && Date.now() - f.desde < 10 * 60e3) return res.status(429).json({ error: 'bloqueado' });
  const usuario = String(req.body.usuario || '').trim();
  const clave = String(req.body.clave || '');
  if (!usuario || !clave) return res.status(400).json({ error: 'datos' });
  const r = await (await db()).request()
    .input('usuario', sql.VarChar(60), usuario)
    .input('md5', sql.VarChar(64), md5(clave))
    .query(Q.login);
  const u = r.recordset[0];
  if (!u) {
    const g = f && Date.now() - f.desde < 10 * 60e3 ? f : { n: 0, desde: Date.now() };
    g.n++; FALLOS.set(ip, g);
    return res.status(401).json({ error: 'credenciales' });
  }
  FALLOS.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  TOKENS.set(token, { usuario: u, vence: Date.now() + CFG.horasToken * 3600e3 });
  res.json({ token, usuario: { ...u, comparativo: puedeComparar(u), verSaldo: puedeComparar(u) } });
}));

app.post('/api/logout', autenticado, (req, res) => {
  TOKENS.delete((req.headers.authorization || '').replace(/^Bearer\s+/i, '')); res.json({ ok: true });
});

let cacheBodegas = { t: 0, lista: [] };
app.get('/api/config', autenticado, h(async (req, res) => {
  if (Date.now() - cacheBodegas.t > 10 * 60e3) {
    const r = await (await db()).request().input('mes', sql.VarChar(10), mesBogota()).query(Q.bodegas);
    cacheBodegas = { t: Date.now(), lista: r.recordset.map(x => x.bodega).filter(Boolean) };
  }
  res.json({
    bodegas: cacheBodegas.lista, mes: mesBogota(), hora: ahoraBogota(),
    filaNumerica: esNum('WAPINFORME', 'FILA'), comparativo: puedeComparar(req.u), verSaldo: puedeComparar(req.u), unidades: UNIDADES,
    codigos: BARRAS.puede(req.u), mesFijo: !!CFG.mesFijo,
  });
}));

// ---------- Productos ----------
const mesValido = m => (/^\d{6}$/.test(String(m || '').trim()) ? String(m).trim() : mesBogota());
async function buscarProducto(cod, bodega, mes) {
  const r = await (await db()).request()
    .input('cod', sql.VarChar(60), String(cod).trim())
    .input('alt', sql.VarChar(60), montarBarras.gemelo(String(cod).trim()))
    .input('bodega', sql.VarChar(20), String(bodega).trim())
    .input('mes', sql.VarChar(10), mesValido(mes))
    .query(Q.producto);
  return r.recordset[0] || null;
}
app.get('/api/producto', autenticado, h(async (req, res) => {
  const p = await buscarProducto(req.query.cod || '', req.query.bodega || '', req.query.mes);
  if (!p) return res.status(404).json({ error: 'noexiste' });
  res.json(ciego(req.u, p));
}));
app.get('/api/buscar', autenticado, h(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const r = await (await db()).request()
    .input('q', sql.VarChar(80), `%${q.replace(/[\[%_]/g, '[$&]')}%`)
    .input('bodega', sql.VarChar(20), String(req.query.bodega || '').trim())
    .input('mes', sql.VarChar(10), mesValido(req.query.mes))
    .query(Q.buscar);
  res.json(ciego(req.u, r.recordset));
}));

// ---------- Sesión de conteo (WAPSESSION + WAPDETALLE) ----------
async function miSesion(id, u) {
  const r = await (await db()).request()
    .input('s', sql.VarChar(40), String(id)).input('u', sql.VarChar(20), u.cod)
    .query(`SELECT TOP 1 SESSION_ID AS id, RTRIM(CAST(BODEGA AS varchar(20))) AS bodega, RTRIM(CAST(MES AS varchar(10))) AS mes
            FROM WAPSESSION WHERE SESSION_ID = @s AND RTRIM(COD_USU) = @u`);
  return r.recordset[0] || null;
}
async function lineas(id) {
  const r = await (await db()).request().input('s', sql.VarChar(40), String(id))
    .query(`SELECT RTRIM(REFERENCIA) AS referencia, RTRIM(DESCRIP) AS descrip, RTRIM(MEDIDA) AS medida,
                   SALDO AS saldo, CANT AS cant, DIFERENCIA AS diferencia
            FROM WAPDETALLE WHERE SESSION_ID = @s ORDER BY DESCRIP`);
  return r.recordset;
}

// Abre la sesión del usuario para esa bodega y mes (o continúa la que tenga abierta)
app.post('/api/sesion', autenticado, h(async (req, res) => {
  const bodega = String(req.body.bodega || '').trim();
  const mes = String(req.body.mes || mesBogota()).trim();
  if (!bodega || !/^\d{6}$/.test(mes)) return res.status(400).json({ error: 'datos' });
  const p = await db();
  const ya = await p.request()
    .input('u', sql.VarChar(20), req.u.cod).input('b', sql.VarChar(20), bodega).input('m', sql.VarChar(10), mes)
    .query(`SELECT TOP 1 SESSION_ID AS id FROM WAPSESSION
            WHERE RTRIM(COD_USU) = @u AND RTRIM(CAST(BODEGA AS varchar(20))) = @b AND RTRIM(CAST(MES AS varchar(10))) = @m
            ORDER BY SESSION_ID DESC`);
  let id = ya.recordset[0] && ya.recordset[0].id;
  let nueva = false;
  if (id == null) {
    id = await enTurno('INV_WAP', async tx => {
      const rq = new sql.Request(tx);
      const llave = await nuevaLlave(rq, 'WAPSESSION', 'SESSION_ID');
      rq.input('u', sql.VarChar(20), req.u.cod).input('b', sql.VarChar(20), bodega).input('m', sql.VarChar(10), mes);
      let r;
      if (llave == null) {
        r = await rq.query(`INSERT INTO WAPSESSION (COD_USU, BODEGA, MES) OUTPUT INSERTED.SESSION_ID AS id VALUES (@u, @b, @m)`);
        return r.recordset[0].id;
      }
      rq.input('id', sql.VarChar(40), llave);
      await rq.query(`INSERT INTO WAPSESSION (SESSION_ID, COD_USU, BODEGA, MES) VALUES (@id, @u, @b, @m)`);
      return llave;
    });
    nueva = true;
  }
  res.json({ id: String(id), bodega, mes, nueva, lineas: ciego(req.u, await lineas(id)) });
}));

app.get('/api/sesion/:id', autenticado, h(async (req, res) => {
  const s = await miSesion(req.params.id, req.u);
  if (!s) return res.status(404).json({ error: 'nosesion' });
  res.json({ id: String(s.id), bodega: s.bodega, mes: s.mes, lineas: ciego(req.u, await lineas(s.id)) });
}));

// Suma (o fija) la cantidad de una referencia en la sesión
app.post('/api/conteo', autenticado, h(async (req, res) => {
  const s = await miSesion(req.body.sesion, req.u);
  if (!s) return res.status(404).json({ error: 'nosesion' });
  const cant = Number(req.body.cant);
  if (!isFinite(cant) || Math.abs(cant) > 1e7) return res.status(400).json({ error: 'cantidad' });
  const prod = await buscarProducto(req.body.referencia, s.bodega, s.mes);
  if (!prod) return res.status(404).json({ error: 'noexiste' });
  const saldo = Number(prod.saldo) || 0;
  const l = await enTurno('INV_WAP', async tx => {
    const rq = new sql.Request(tx);
    rq.input('s', sql.VarChar(40), String(s.id)).input('r', sql.VarChar(60), prod.referencia);
    const act = await rq.query(`SELECT CANT AS cant FROM WAPDETALLE WITH (UPDLOCK, HOLDLOCK)
                                WHERE SESSION_ID = @s AND RTRIM(REFERENCIA) = @r`);
    const hay = act.recordset.length > 0;
    const antes = hay ? Number(act.recordset[0].cant) || 0 : 0;
    const nueva = Math.max(0, req.body.modo === 'fijar' ? cant : antes + cant);
    rq.input('c', sql.Decimal(18, 4), nueva).input('sal', sql.Decimal(18, 4), saldo)
      .input('dif', sql.Decimal(18, 4), nueva - saldo)
      .input('d', sql.VarChar(300), corta('WAPDETALLE', 'DESCRIP', prod.descrip))
      .input('me', sql.VarChar(40), corta('WAPDETALLE', 'MEDIDA', prod.medida));
    if (hay) {
      await rq.query(`UPDATE WAPDETALLE SET CANT = @c, SALDO = @sal, DIFERENCIA = @dif
                      WHERE SESSION_ID = @s AND RTRIM(REFERENCIA) = @r`);
    } else {
      await rq.query(`INSERT INTO WAPDETALLE (SESSION_ID, REFERENCIA, DESCRIP, SALDO, CANT, DIFERENCIA, MEDIDA)
                      VALUES (@s, @r, @d, @sal, @c, @dif, @me)`);
    }
    return { referencia: prod.referencia, descrip: prod.descrip, medida: prod.medida, saldo, cant: nueva, diferencia: nueva - saldo, antes };
  });
  res.json(ciego(req.u, l));
}));

app.delete('/api/conteo', autenticado, h(async (req, res) => {
  const s = await miSesion(req.body.sesion, req.u);
  if (!s) return res.status(404).json({ error: 'nosesion' });
  await enTurno('INV_WAP', tx => new sql.Request(tx).input('s', sql.VarChar(40), String(s.id)).input('r', sql.VarChar(60), String(req.body.referencia || '').trim())
    .query(`DELETE FROM WAPDETALLE WHERE SESSION_ID = @s AND RTRIM(REFERENCIA) = @r`));
  res.json({ ok: true });
}));

// Cierra la sesión: crea el informe (WAPINFORME + WAPDETINF)
app.post('/api/cerrar', autenticado, h(async (req, res) => {
  const s = await miSesion(req.body.sesion, req.u);
  if (!s) return res.status(404).json({ error: 'nosesion' });
  const fila = String(req.body.fila == null ? '' : req.body.fila).trim();
  if (esNum('WAPINFORME', 'FILA') && !/^-?\d+(\.\d+)?$/.test(fila)) return res.status(400).json({ error: 'fila' });
  const r = await enTurno('INV_WAP', async tx => {
    const rq = new sql.Request(tx);
    rq.input('s', sql.VarChar(40), String(s.id));
    const n = await rq.query(`SELECT COUNT(*) AS n FROM WAPDETALLE WHERE SESSION_ID = @s`);
    if (!n.recordset[0].n) return null;
    const llave = await nuevaLlave(rq, 'WAPINFORME', 'ID');
    const fechaSql = esTexto('WAPINFORME', 'FECHA') ? '@f' : 'CONVERT(datetime, @f, 120)';
    rq.input('u', sql.VarChar(20), req.u.cod).input('fi', sql.VarChar(40), corta('WAPINFORME', 'FILA', fila))
      .input('f', sql.VarChar(19), ahoraBogota()).input('b', sql.VarChar(20), s.bodega).input('m', sql.VarChar(10), s.mes);
    let id;
    if (llave == null) {
      const r = await rq.query(`INSERT INTO WAPINFORME (COD_USU, FILA, FECHA, BODEGA, MES) OUTPUT INSERTED.ID AS id
                                VALUES (@u, @fi, ${fechaSql}, @b, @m)`);
      id = r.recordset[0].id;
    } else {
      rq.input('id', sql.VarChar(40), llave);
      await rq.query(`INSERT INTO WAPINFORME (ID, COD_USU, FILA, FECHA, BODEGA, MES) VALUES (@id, @u, @fi, ${fechaSql}, @b, @m)`);
      id = llave;
    }
    rq.input('idi', sql.VarChar(40), String(id));
    const cop = await rq.query(`INSERT INTO WAPDETINF (ID, REFERENCIA, DESCRIP, SALDO, CANT, DIFERENCIA, MEDIDA)
                                SELECT @idi, REFERENCIA, DESCRIP, SALDO, CANT, DIFERENCIA, MEDIDA
                                FROM WAPDETALLE WHERE SESSION_ID = @s`);
    if (CFG.borrarSesionAlCerrar) {
      await rq.query(`DELETE FROM WAPDETALLE WHERE SESSION_ID = @s; DELETE FROM WAPSESSION WHERE SESSION_ID = @s;`);
    }
    return { informe: String(id), lineas: cop.rowsAffected[0], fecha: ahoraBogota() };
  });
  if (!r) return res.status(400).json({ error: 'vacia' });
  res.json(r);
}));

// ---------- Informes y comparativo ----------
app.get('/api/informes', autenticado, h(async (req, res) => {
  const r = await (await db()).request()
    .input('bodega', sql.VarChar(20), String(req.query.bodega || '').trim())
    .input('mes', sql.VarChar(10), String(req.query.mes || '').trim())
    .query(Q.informes);
  res.json(ciego(req.u, r.recordset));
}));
app.get('/api/informes/:id', autenticado, h(async (req, res) => {
  const r = await (await db()).request().input('id', sql.VarChar(40), String(req.params.id)).query(Q.informeDetalle);
  res.json(ciego(req.u, r.recordset));
}));
app.get('/api/comparativo', autenticado, h(async (req, res) => {
  if (!puedeComparar(req.u)) return res.status(403).json({ error: 'permiso' });
  const r = await (await db()).request()
    .input('bodega', sql.VarChar(20), String(req.query.bodega || '').trim())
    .input('mes', sql.VarChar(10), mesValido(req.query.mes))
    .query(Q.comparativo);
  res.json(r.recordset);
}));

// ---------- Arreglar códigos de barras (kardex.CODIGOBARRAS) ----------
const BARRAS = montarBarras(app, { db, enTurno, autenticado, h, mesValido, ahoraBogota });

app.use('/api', (req, res) => res.status(404).json({ error: 'ruta' }));

// ---------- Arranque: HTTP (redirige) + HTTPS (la cámara del celular lo exige) ----------
function ipsLocales() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
}
function certificado() {
  const dir = path.join(__dirname, 'certs');
  const k = path.join(dir, 'clave.pem'), c = path.join(dir, 'cert.pem');
  if (fs.existsSync(k) && fs.existsSync(c)) return { key: fs.readFileSync(k), cert: fs.readFileSync(c) };
  const selfsigned = require('selfsigned');
  const alt = [{ type: 2, value: 'localhost' }, { type: 2, value: os.hostname() }, ...ipsLocales().map(ip => ({ type: 7, ip }))];
  const pem = selfsigned.generate([{ name: 'commonName', value: 'Inventario Distrileco' }],
    { days: 3650, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames: alt }] });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(k, pem.private); fs.writeFileSync(c, pem.cert);
  console.log('[HTTPS] Certificado propio creado en certs/ (los celulares lo aceptan una sola vez)');
  return { key: pem.private, cert: pem.cert };
}

async function arrancar() {
  try { await leerEsquema(); } catch (e) { console.error('[SQL] No pude conectar a SQL Server:', e.message); }
  https.createServer(certificado(), app).listen(CFG.puertoHttps, () => {
    console.log(`\n  Inventario Distrileco listo · ${ahoraBogota()} (hora Colombia)`);
    ipsLocales().forEach(ip => console.log(`  En los celulares abrir:  https://${ip}:${CFG.puertoHttps}`));
    console.log('');
  });
  http.createServer((req, res) => {
    const host = (req.headers.host || 'localhost').split(':')[0];
    res.writeHead(301, { Location: `https://${host}:${CFG.puertoHttps}${req.url}` }); res.end();
  }).listen(CFG.puertoHttp);
}
if (require.main === module) arrancar();
module.exports = { app, leerEsquema, ahoraBogota, mesBogota };
