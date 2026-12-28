// ============================================================
//  ARREGLAR CÓDIGOS DE BARRAS desde el celular — kardex (factu50)
//  Lo ÚNICO que se modifica del ERP es la columna kardex.CODIGOBARRAS.
//  Cada cambio queda en INV_BARRAS_LOG (quién, cuándo, antes y después)
//  y se puede deshacer. Antes de usarlo: correr sql/3-codigos-de-barras.sql
// ============================================================
const crypto = require('crypto');
const sql = require('mssql');

const COLS = `RTRIM(k.referencia) AS referencia, RTRIM(k.nombre_producto) AS descrip, RTRIM(k.unidad_de_medida) AS medida,
           RTRIM(k.referencia_proveedor) AS ref_prov, k.ACTIVO AS activo, ISNULL(RTRIM(k.CODIGOBARRAS), '') AS codigo`;

const B = {
  // ¿Ya corrieron el script 3? (tabla de cambios, permiso y largo de la columna)
  listo: `
    SELECT CASE WHEN OBJECT_ID('dbo.INV_BARRAS_LOG') IS NULL THEN 0 ELSE 1 END AS tabla,
           ISNULL(HAS_PERMS_BY_NAME('dbo.kardex', 'OBJECT', 'UPDATE', 'CODIGOBARRAS', 'COLUMN'), 0) AS permiso,
           (SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'kardex' AND COLUMN_NAME = 'CODIGOBARRAS') AS largo`,

  // De quién es un código (@cod y su gemelo UPC/EAN @alt)
  duenos: `
    SELECT ${COLS} FROM dbo.kardex k
    WHERE RTRIM(k.CODIGOBARRAS) IN (@cod, @alt)
    ORDER BY CASE WHEN k.ACTIVO = 1 THEN 0 ELSE 1 END, k.referencia`,

  buscar: `
    SELECT TOP 40 ${COLS} FROM dbo.kardex k
    WHERE k.nombre_producto LIKE @q OR k.referencia LIKE @q OR k.referencia_proveedor LIKE @q OR k.CODIGOBARRAS LIKE @q
    ORDER BY CASE WHEN k.ACTIVO = 1 THEN 0 ELSE 1 END, k.nombre_producto`,

  // Productos activos con existencia en la bodega (en el último mes con saldos hasta @mes)
  conSaldo: `
    SELECT ${COLS} FROM dbo.kardex k
    WHERE k.ACTIVO = 1 AND EXISTS (
      SELECT 1 FROM saldosbodega_2000 s
      WHERE s.referencia = k.referencia AND s.bodega = @bodega
        AND s.mes = (SELECT MAX(m.mes) FROM saldosbodega_2000 m WHERE m.bodega = @bodega AND m.mes <= @mes)
        AND s.saldo_inicial + s.compras - s.ventas + s.entradas_especiales - s.salidas_especiales <> 0)
    ORDER BY k.nombre_producto`,

  // Códigos que están en más de un producto
  repetidos: `
    SELECT ${COLS} FROM dbo.kardex k
    WHERE RTRIM(k.CODIGOBARRAS) IN (
      SELECT RTRIM(CODIGOBARRAS) FROM dbo.kardex
      WHERE CODIGOBARRAS IS NOT NULL AND RTRIM(CODIGOBARRAS) NOT IN ('', '0')
      GROUP BY RTRIM(CODIGOBARRAS) HAVING COUNT(*) > 1)
    ORDER BY RTRIM(k.CODIGOBARRAS), k.referencia`,

  // Un solo cambio a la vez: dos celulares nunca graban el mismo código al tiempo
  turno: `
    DECLARE @x int;
    EXEC @x = sp_getapplock @Resource = 'INV_BARRAS', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 8000;
    SELECT @x AS turno`,

  uno: `SELECT ${COLS} FROM dbo.kardex k WITH (UPDLOCK) WHERE RTRIM(k.referencia) = @ref`,

  poner: `UPDATE dbo.kardex SET CODIGOBARRAS = @nuevo WHERE RTRIM(referencia) = @ref; SELECT @@ROWCOUNT AS n`,

  // Comprobación: la app de conteo sí encuentra el producto con el código nuevo
  verificar: `SELECT COUNT(*) AS n FROM barrasinventario b WHERE RTRIM(b.CODIGOBARRAS) = @nuevo AND RTRIM(b.referencia) = @ref`,

  anotar: `
    INSERT INTO dbo.INV_BARRAS_LOG (LOTE, FECHA, COD_USU, USUARIO, REFERENCIA, DESCRIP, ANTES, DESPUES, ACCION)
    VALUES (@lote, CONVERT(datetime, @fecha, 120), @codusu, @usuario, @ref, @descrip, @antes, @nuevo, @accion)`,

  cambios: `
    SELECT TOP 2000 ID AS id, LOTE AS lote, CONVERT(varchar(19), FECHA, 120) AS fecha, RTRIM(COD_USU) AS cod_usu, RTRIM(USUARIO) AS usuario,
           RTRIM(REFERENCIA) AS referencia, RTRIM(DESCRIP) AS descrip, ANTES AS antes, DESPUES AS despues, ACCION AS accion, DESHECHO AS deshecho
    FROM dbo.INV_BARRAS_LOG
    WHERE @codusu = '' OR RTRIM(COD_USU) = @codusu
    ORDER BY ID DESC`,

  lote: `SELECT RTRIM(REFERENCIA) AS referencia, RTRIM(DESCRIP) AS descrip, RTRIM(COD_USU) AS cod_usu, ANTES AS antes, DESPUES AS despues, DESHECHO AS deshecho
         FROM dbo.INV_BARRAS_LOG WHERE LOTE = @lote ORDER BY ID`,
  marcar: `UPDATE dbo.INV_BARRAS_LOG SET DESHECHO = 1 WHERE LOTE = @lote`,
};

// ---------- Reglas del código ----------
const limpio = c => String(c == null ? '' : c).trim();
// UPC-A (12 dígitos) y EAN-13 con cero adelante son el mismo código: unos lectores dan uno y otros el otro
const gemelo = c => (/^\d{12}$/.test(c) ? '0' + c : /^0\d{12}$/.test(c) ? c.slice(1) : c);
const permitido = (c, largo) => /^[0-9A-Za-z.\-]{4,}$/.test(c) && (!largo || largo < 0 || c.length <= largo);
// Dígito de control de EAN-8, UPC-A, EAN-13 y DUN-14
function esEstandar(c) {
  if (!/^(\d{8}|\d{12,14})$/.test(c)) return false;
  const d = c.split('').map(Number), ctl = d.pop();
  const s = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
  return (10 - (s % 10)) % 10 === ctl;
}
const vacio = c => c === '' || /^0+$/.test(c);

class Freno extends Error { constructor(estado, clave, extra) { super(clave); this.estado = estado; this.clave = clave; this.extra = extra; } }

module.exports = function montar(app, { db, autenticado, h, mesValido, ahoraBogota }) {
  const lista = v => String(v || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const PRIVS = lista(process.env.PRIV_CODIGOS || 'administrador');
  const USUARIOS = lista(process.env.USUARIOS_CODIGOS);
  const esAdmin = u => PRIVS.includes((u.priv || '').toLowerCase());
  const puede = u => esAdmin(u) || USUARIOS.includes((u.usuario || '').toLowerCase());

  const permiso = (req, res, next) => (puede(req.u) ? next() : res.status(403).json({ error: 'permiso' }));
  const T = { v: sql.VarChar };
  const consulta = async (base, texto, p = {}) => {
    const rq = base.request ? base.request() : new sql.Request(base);
    Object.entries(p).forEach(([k, v]) => rq.input(k, T.v(k === 'descrip' ? 300 : 100), v));
    const r = await rq.query(texto);
    return r.recordset || [];
  };

  let ESTADO = null;
  async function estado() {
    if (ESTADO && ESTADO.ok) return ESTADO;
    const [x] = await consulta(await db(), B.listo);
    ESTADO = { ok: !!(x.tabla && x.permiso), tabla: !!x.tabla, permiso: !!x.permiso, largo: x.largo || 0 };
    return ESTADO;
  }

  async function enTransaccion(fn) {
    const tx = new sql.Transaction(await db());
    await tx.begin();
    try {
      const [t] = await consulta(tx, B.turno);
      if (!t || t.turno < 0) throw new Freno(409, 'ocupado');
      const r = await fn(tx);
      await tx.commit();
      return r;
    } catch (e) { await tx.rollback().catch(() => {}); throw e; }
  }
  async function producto(tx, ref) {
    const r = await consulta(tx, B.uno, { ref });
    if (!r.length) throw new Freno(404, 'noexiste');
    if (r.length > 1) throw new Freno(409, 'referenciaRepetida');
    return r[0];
  }
  async function cambiar(tx, prod, nuevo, accion, lote, u) {
    const r = await consulta(tx, B.poner, { nuevo, ref: prod.referencia });
    if (!r.length || r[r.length - 1].n !== 1) throw new Freno(409, 'noGrabo');
    await consulta(tx, B.anotar, { lote, fecha: ahoraBogota(), codusu: u.cod, usuario: u.nombre || u.usuario || '', ref: prod.referencia,
      descrip: prod.descrip || '', antes: prod.codigo, nuevo, accion });
  }
  async function comprobar(tx, ref, nuevo) {
    const [v] = await consulta(tx, B.verificar, { nuevo, ref });
    if (!v || !v.n) throw new Freno(409, 'vista');
  }
  const conFreno = fn => h(async (req, res) => {
    try { await fn(req, res); }
    catch (e) { if (e instanceof Freno) return res.status(e.estado).json({ error: e.clave, ...(e.extra || {}) }); throw e; }
  });

  app.get('/api/barras/estado', autenticado, h(async (req, res) => {
    if (!puede(req.u)) return res.json({ puede: false });
    res.json({ puede: true, admin: esAdmin(req.u), ...(await estado()) });
  }));

  app.get('/api/barras/codigo', autenticado, permiso, h(async (req, res) => {
    const cod = limpio(req.query.cod);
    const { largo } = await estado();
    if (!permitido(cod, largo)) return res.status(400).json({ error: 'codigo', largo });
    res.json({ codigo: cod, estandar: esEstandar(cod), duenos: await consulta(await db(), B.duenos, { cod, alt: gemelo(cod) }) });
  }));

  app.get('/api/barras/buscar', autenticado, permiso, h(async (req, res) => {
    const q = limpio(req.query.q);
    if (q.length < 2) return res.json([]);
    res.json(await consulta(await db(), B.buscar, { q: `%${q.slice(0, 60).replace(/[\[%_]/g, '[$&]')}%` }));
  }));

  // Lista de trabajo: sin código, repetidos y raros (el dígito de control no cuadra)
  app.get('/api/barras/pendientes', autenticado, permiso, h(async (req, res) => {
    const p = await db();
    const prods = await consulta(p, B.conSaldo, { bodega: limpio(req.query.bodega), mes: mesValido(req.query.mes) });
    const rep = await consulta(p, B.repetidos);
    const enBodega = new Set(prods.map(x => x.referencia));
    const grupos = new Map();
    rep.filter(x => !vacio(x.codigo)).forEach(x => { if (!grupos.has(x.codigo)) grupos.set(x.codigo, []); grupos.get(x.codigo).push({ ...x, enBodega: enBodega.has(x.referencia) }); });
    const repetidos = [...grupos.entries()].filter(([, g]) => g.some(x => x.enBodega)).map(([codigo, productos]) => ({ codigo, productos }));
    const malos = new Set(repetidos.flatMap(g => g.productos.map(x => x.referencia)));
    const sin = prods.filter(x => vacio(x.codigo));
    const raros = prods.filter(x => !vacio(x.codigo) && !esEstandar(x.codigo));
    const conProblema = new Set([...sin, ...raros].map(x => x.referencia));
    malos.forEach(r => { if (enBodega.has(r)) conProblema.add(r); });
    res.json({ total: prods.length, bien: prods.length - conProblema.size, sin, repetidos, raros });
  }));

  // Graba el código. anterior = lo que el celular vio (si otro ya lo cambió, no se pisa).
  // mover = quitárselo a los productos que hoy lo tienen.
  app.post('/api/barras', autenticado, permiso, conFreno(async (req, res) => {
    const est = await estado();
    if (!est.ok) throw new Freno(409, 'sinScript');
    const nuevo = limpio(req.body.codigo), ref = limpio(req.body.referencia);
    if (!permitido(nuevo, est.largo) || vacio(nuevo)) throw new Freno(400, 'codigo', { largo: est.largo });
    if (!ref) throw new Freno(400, 'datos');
    const lote = crypto.randomBytes(8).toString('hex');
    const r = await enTransaccion(async tx => {
      const prod = await producto(tx, ref);
      if (req.body.anterior != null && limpio(req.body.anterior) !== prod.codigo) throw new Freno(409, 'cambio', { producto: prod });
      const otros = (await consulta(tx, B.duenos, { cod: nuevo, alt: gemelo(nuevo) })).filter(x => x.referencia !== prod.referencia);
      if (otros.length && req.body.mover !== true) throw new Freno(409, 'repetido', { duenos: otros });
      if (prod.codigo === nuevo && !otros.length) return { sinCambio: true, producto: prod };
      for (const o of otros) await cambiar(tx, o, '', 'quitar', lote, req.u);
      if (prod.codigo !== nuevo) await cambiar(tx, prod, nuevo, 'poner', lote, req.u);
      await comprobar(tx, prod.referencia, nuevo);
      return { lote, producto: { ...prod, codigo: nuevo }, antes: prod.codigo, quitados: otros.map(x => x.referencia) };
    });
    if (!r.sinCambio) console.log(`[Código] ${ahoraBogota()} ${req.u.usuario}: ${ref} "${r.antes}" -> "${nuevo}"`);
    res.json(r);
  }));

  app.get('/api/barras/cambios', autenticado, permiso, h(async (req, res) => {
    if (!(await estado()).tabla) return res.json([]);
    res.json(await consulta(await db(), B.cambios, { codusu: esAdmin(req.u) ? '' : req.u.cod }));
  }));

  app.post('/api/barras/deshacer', autenticado, permiso, conFreno(async (req, res) => {
    const est = await estado();
    if (!est.ok) throw new Freno(409, 'sinScript');
    const lote = limpio(req.body.lote);
    const r = await enTransaccion(async tx => {
      const filas = await consulta(tx, B.lote, { lote });
      if (!filas.length) throw new Freno(404, 'noexiste');
      if (!esAdmin(req.u) && filas.some(f => f.cod_usu !== req.u.cod)) throw new Freno(403, 'permiso');
      if (filas.some(f => f.deshecho)) throw new Freno(409, 'yaDeshecho');
      const prods = [];
      for (const f of filas) {
        const p = await producto(tx, f.referencia);
        if (p.codigo !== limpio(f.despues)) throw new Freno(409, 'cambio', { producto: p });
        prods.push(p);
      }
      const refs = new Set(filas.map(f => f.referencia)), nuevoLote = crypto.randomBytes(8).toString('hex');
      for (let i = 0; i < filas.length; i++) {
        const antes = limpio(filas[i].antes);
        if (!vacio(antes)) {
          const otros = (await consulta(tx, B.duenos, { cod: antes, alt: gemelo(antes) })).filter(x => !refs.has(x.referencia));
          if (otros.length) throw new Freno(409, 'repetido', { duenos: otros });
        }
        await cambiar(tx, prods[i], antes, 'deshacer', nuevoLote, req.u);
      }
      await consulta(tx, B.marcar, { lote });
      await consulta(tx, B.marcar, { lote: nuevoLote });
      return { ok: true, referencias: [...refs] };
    });
    res.json(r);
  }));

  return { puede };
};
Object.assign(module.exports, { B, gemelo, esEstandar });
