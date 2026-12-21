-- =========================================================
--  DIAGNÓSTICO — correr en SSMS sobre factu50 y pegar los resultados
--  Solo lee; no cambia nada.
-- =========================================================
USE factu50;

-- 1) Columnas, tipos e identidad de las tablas WAP y USUARIO
SELECT c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH AS LARGO,
       COLUMNPROPERTY(OBJECT_ID(c.TABLE_SCHEMA+'.'+c.TABLE_NAME), c.COLUMN_NAME, 'IsIdentity') AS ES_IDENTIDAD
FROM INFORMATION_SCHEMA.COLUMNS c
WHERE c.TABLE_NAME IN ('WAPSESSION','WAPDETALLE','WAPINFORME','WAPDETINF','USUARIO')
ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION;

-- 2) Cómo están hechas las dos vistas
SELECT 'toma de inventario' AS VISTA, OBJECT_DEFINITION(OBJECT_ID('[toma de inventario]')) AS DEFINICION
UNION ALL
SELECT 'general_comparativo_gyg_wap22', OBJECT_DEFINITION(OBJECT_ID('general_comparativo_gyg_wap22'));

-- 3) Ejemplos de lo que ya guardaba el sistema anterior
SELECT TOP 5 * FROM WAPSESSION ORDER BY SESSION_ID DESC;
SELECT TOP 10 * FROM WAPINFORME ORDER BY FECHA DESC;
SELECT TOP 5 * FROM WAPDETINF ORDER BY ID DESC;

-- 4) ¿Dónde está el código de barras? Columnas con nombre parecido en toda la base
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE
FROM INFORMATION_SCHEMA.COLUMNS
WHERE COLUMN_NAME LIKE '%barra%' OR COLUMN_NAME LIKE '%ean%' OR COLUMN_NAME LIKE '%cod_bar%' OR COLUMN_NAME LIKE '%codbar%'
ORDER BY TABLE_NAME;

-- 5) Pruebe con un código de barras real de un producto (cámbielo)
DECLARE @codigo varchar(60) = '7702001000000';
SELECT TOP 5 referencia, referencia_proveedor, nombre_producto, bodega, saldo_final_gyg
FROM general_comparativo_gyg_wap22
WHERE referencia = @codigo OR referencia_proveedor = @codigo;

-- 6) Bodegas
SELECT bodega, COUNT(*) AS PRODUCTOS FROM general_comparativo_gyg_wap22 GROUP BY bodega;
