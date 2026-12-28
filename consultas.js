// ============================================================
//  CONSULTAS DE LECTURA (vistas y USUARIO) — factu50
//  Si en la base algo tiene otro nombre, se cambia SOLO aquí.
//  Todas usan parámetros (@...), nunca texto pegado.
// ============================================================

module.exports = {

  // Ingreso: la CLAVE de USUARIO está guardada en MD5 (hex).
  // El servidor calcula el MD5 de lo que escribe el usuario y lo compara.
  login: `
    SELECT TOP 1 RTRIM(COD_USU) AS cod, RTRIM(NOM_USU) AS nombre,
           RTRIM(USUARIO) AS usuario, LOWER(RTRIM(PRIV)) AS priv
    FROM USUARIO
    WHERE RTRIM(USUARIO) = @usuario
      AND LOWER(RTRIM(CLAVE)) = @md5
      AND RTRIM(CAST(EST_USU AS varchar(10))) = '1'`,

  // Bodegas disponibles (se guardan en memoria 10 minutos)
  bodegas: `
    SELECT DISTINCT RTRIM(bodega) AS bodega
    FROM saldosbodega_2000
    WHERE bodega IS NOT NULL
      -- si el ERP todavía no ha abierto el mes (ej. 1 de enero), usa el último mes con saldos
      AND mes = (SELECT MAX(mes) FROM saldosbodega_2000 WHERE mes <= @mes)
    ORDER BY 1`,

  // Saldo real del mes por bodega (igual al kardex de Softbusiness):
  // saldo_inicial + compras - ventas + entradas_especiales - salidas_especiales (tabla saldosbodega_2000)

  // Producto por código leído: el código de barras se traduce a la referencia con la vista
  // barrasinventario (CODIGOBARRAS -> referencia). También sirve escribir la referencia (ej. 0008).
  producto: `
    SELECT TOP 1 RTRIM(b.referencia) AS referencia, RTRIM(b.nombre_producto) AS descrip,
           RTRIM(b.unidad_de_medida) AS medida, RTRIM(b.referencia_proveedor) AS ref_prov, b.ACTIVO AS activo,
           ISNULL(x.saldo, 0) AS saldo, CASE WHEN x.n IS NULL THEN 1 ELSE 0 END AS nuevoEnBodega
    FROM barrasinventario b
    OUTER APPLY (SELECT COUNT(*) AS n,
                        SUM(s.saldo_inicial + s.compras - s.ventas + s.entradas_especiales - s.salidas_especiales) AS saldo
                 FROM saldosbodega_2000 s
                 WHERE s.bodega = @bodega AND s.mes = @mes AND s.referencia = b.referencia
                 HAVING COUNT(*) > 0) x
    WHERE RTRIM(b.CODIGOBARRAS) IN (@cod, @alt) OR RTRIM(b.referencia) = @cod
    ORDER BY CASE WHEN RTRIM(b.CODIGOBARRAS) = @cod THEN 0 WHEN RTRIM(b.CODIGOBARRAS) = @alt THEN 1 ELSE 2 END,
             CASE WHEN b.ACTIVO = 1 THEN 0 ELSE 1 END`,

  // Búsqueda por nombre, referencia, proveedor o parte del código de barras
  buscar: `
    SELECT TOP 40 RTRIM(b.referencia) AS referencia, RTRIM(MAX(b.nombre_producto)) AS descrip,
           RTRIM(MAX(b.unidad_de_medida)) AS medida, RTRIM(MAX(b.referencia_proveedor)) AS ref_prov,
           ISNULL((SELECT SUM(s.saldo_inicial + s.compras - s.ventas + s.entradas_especiales - s.salidas_especiales)
                   FROM saldosbodega_2000 s WHERE s.bodega = @bodega AND s.mes = @mes AND s.referencia = b.referencia), 0) AS saldo
    FROM barrasinventario b
    WHERE b.nombre_producto LIKE @q OR b.referencia LIKE @q OR b.referencia_proveedor LIKE @q OR b.CODIGOBARRAS LIKE @q
    GROUP BY b.referencia
    ORDER BY MAX(b.nombre_producto)`,

  // Comparativo sistema vs conteo de una bodega y un mes
  // conteo = lo de los informes cerrados (WAPINFORME + WAPDETINF) de esa bodega y mes
  comparativo: `
    SELECT TOP 5000 RTRIM(s.referencia) AS referencia, RTRIM(k.nombre_producto) AS descrip,
           RTRIM(k.unidad_de_medida) AS medida, RTRIM(k.referencia_proveedor) AS ref_prov,
           SUM(s.saldo_inicial + s.compras - s.ventas + s.entradas_especiales - s.salidas_especiales) AS saldo,
           MAX(s.costo_ponderado_final) AS costo,
           (SELECT SUM(d.CANT) FROM WAPDETINF d INNER JOIN WAPINFORME i ON i.ID = d.ID
             WHERE i.BODEGA = @bodega AND i.MES = @mes AND d.REFERENCIA = s.referencia) AS conteo
    FROM saldosbodega_2000 s
    OUTER APPLY (SELECT TOP 1 nombre_producto, unidad_de_medida, referencia_proveedor
                 FROM barrasinventario b WHERE b.referencia = s.referencia) k
    WHERE s.bodega = @bodega AND s.mes = @mes
    GROUP BY s.referencia, k.nombre_producto, k.unidad_de_medida, k.referencia_proveedor
    HAVING SUM(s.saldo_inicial + s.compras - s.ventas + s.entradas_especiales - s.salidas_especiales) <> 0
        OR EXISTS (SELECT 1 FROM WAPDETINF d INNER JOIN WAPINFORME i ON i.ID = d.ID
                   WHERE i.BODEGA = @bodega AND i.MES = @mes AND d.REFERENCIA = s.referencia)
    ORDER BY k.nombre_producto`,

  // Informes ya cerrados
  informes: `
    SELECT TOP 200 i.ID AS id, RTRIM(i.COD_USU) AS cod_usu, RTRIM(u.NOM_USU) AS usuario,
           RTRIM(CAST(i.FILA AS varchar(40))) AS fila, CONVERT(varchar(19), i.FECHA, 120) AS fecha, RTRIM(CAST(i.BODEGA AS varchar(20))) AS bodega,
           RTRIM(CAST(i.MES AS varchar(10))) AS mes,
           (SELECT COUNT(*) FROM WAPDETINF d WHERE d.ID = i.ID) AS lineas,
           (SELECT SUM(d.CANT) FROM WAPDETINF d WHERE d.ID = i.ID) AS unidades,
           (SELECT COUNT(*) FROM WAPDETINF d WHERE d.ID = i.ID AND d.DIFERENCIA <> 0) AS con_dif
    FROM WAPINFORME i
    LEFT JOIN USUARIO u ON u.COD_USU = i.COD_USU
    WHERE (@bodega = '' OR RTRIM(CAST(i.BODEGA AS varchar(20))) = @bodega)
      AND (@mes = '' OR RTRIM(CAST(i.MES AS varchar(10))) = @mes)
    ORDER BY i.FECHA DESC, i.ID DESC`,

  informeDetalle: `
    SELECT RTRIM(REFERENCIA) AS referencia, RTRIM(DESCRIP) AS descrip, RTRIM(MEDIDA) AS medida,
           SALDO AS saldo, CANT AS cant, DIFERENCIA AS diferencia
    FROM WAPDETINF WHERE ID = @id
    ORDER BY DESCRIP`,
};
