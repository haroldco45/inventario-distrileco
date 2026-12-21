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
    SELECT DISTINCT RTRIM(CAST(bodega AS varchar(20))) AS bodega
    FROM general_comparativo_gyg_wap22
    WHERE bodega IS NOT NULL
    ORDER BY 1`,

  // Producto por código leído: el código de barras se traduce a la referencia con la vista
  // barrasinventario (CODIGOBARRAS -> referencia). También sirve escribir la referencia (ej. 0008).
  producto: `
    SELECT TOP 1 RTRIM(g.referencia) AS referencia, RTRIM(g.nombre_producto) AS descrip,
           RTRIM(g.unidad_de_medida) AS medida, ISNULL(g.saldo_final_gyg,0) AS saldo,
           RTRIM(g.referencia_proveedor) AS ref_prov, g.ACTIVO AS activo
    FROM general_comparativo_gyg_wap22 g
    WHERE RTRIM(CAST(g.bodega AS varchar(20))) = @bodega
      AND (RTRIM(g.referencia) = @cod
           OR RTRIM(g.referencia) IN (SELECT RTRIM(b.referencia) FROM barrasinventario b WHERE RTRIM(b.CODIGOBARRAS) = @cod))
    ORDER BY g.FECHA DESC`,

  // Si el producto existe pero no aparece en esa bodega: se cuenta con saldo 0 (sale como sobrante)
  productoSinSaldo: `
    SELECT TOP 1 RTRIM(referencia) AS referencia, RTRIM(nombre_producto) AS descrip,
           RTRIM(unidad_de_medida) AS medida, 0 AS saldo,
           RTRIM(referencia_proveedor) AS ref_prov, ACTIVO AS activo
    FROM barrasinventario
    WHERE RTRIM(CODIGOBARRAS) = @cod OR RTRIM(referencia) = @cod`,

  // Búsqueda por nombre o parte del código
  buscar: `
    SELECT TOP 40 RTRIM(referencia) AS referencia, RTRIM(nombre_producto) AS descrip,
           RTRIM(unidad_de_medida) AS medida, ISNULL(saldo_final_gyg,0) AS saldo,
           RTRIM(referencia_proveedor) AS ref_prov
    FROM general_comparativo_gyg_wap22
    WHERE RTRIM(CAST(bodega AS varchar(20))) = @bodega
      AND (nombre_producto LIKE @q OR referencia LIKE @q OR referencia_proveedor LIKE @q
           OR referencia IN (SELECT b.referencia FROM barrasinventario b WHERE b.CODIGOBARRAS LIKE @q))
    ORDER BY nombre_producto`,

  // Comparativo sistema vs conteo de una bodega
  comparativo: `
    SELECT TOP 5000 RTRIM(referencia) AS referencia, RTRIM(nombre_producto) AS descrip,
           RTRIM(unidad_de_medida) AS medida, ISNULL(saldo_final_gyg,0) AS saldo,
           Conteo AS conteo, ISNULL(costo_ponderado_final,0) AS costo,
           RTRIM(referencia_proveedor) AS ref_prov, ACTIVO AS activo
    FROM general_comparativo_gyg_wap22
    WHERE RTRIM(CAST(bodega AS varchar(20))) = @bodega
    ORDER BY nombre_producto`,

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
