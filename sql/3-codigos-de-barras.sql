-- =========================================================
--  ARREGLAR CÓDIGOS DE BARRAS DESDE EL CELULAR — correr UNA vez en SSMS (F5)
--  1) Guarda una copia de todos los códigos de barras como están hoy
--  2) Crea la tabla donde queda anotado cada cambio
--  3) Le da a la app permiso para cambiar SOLO la columna CODIGOBARRAS del kardex
--  No cambia ningún código. Se puede volver a correr sin problema.
-- =========================================================
USE factu50;
SET NOCOUNT ON;

-- 1) Copia de seguridad (si ya existe no la toca, para no perder la original)
IF OBJECT_ID('dbo.INV_BARRAS_RESPALDO') IS NULL
  SELECT referencia, CODIGOBARRAS, GETDATE() AS FECHA_COPIA
  INTO dbo.INV_BARRAS_RESPALDO
  FROM dbo.kardex;
GO

-- 2) Registro de cambios
IF OBJECT_ID('dbo.INV_BARRAS_LOG') IS NULL
  CREATE TABLE dbo.INV_BARRAS_LOG (
    ID         int IDENTITY(1,1) PRIMARY KEY,
    LOTE       varchar(20)  NOT NULL,
    FECHA      datetime     NOT NULL,
    COD_USU    varchar(100) NOT NULL,
    USUARIO    varchar(100) NOT NULL,
    REFERENCIA varchar(100) NOT NULL,
    DESCRIP    varchar(300) NOT NULL,
    ANTES      varchar(100) NOT NULL,
    DESPUES    varchar(100) NOT NULL,
    ACCION     varchar(20)  NOT NULL,
    DESHECHO   bit          NOT NULL DEFAULT 0
  );
GO

-- 3) Permisos mínimos para la app
GRANT SELECT ON dbo.kardex (referencia, nombre_producto, unidad_de_medida, referencia_proveedor, ACTIVO, CODIGOBARRAS) TO app_inventario;
GRANT UPDATE ON dbo.kardex (CODIGOBARRAS) TO app_inventario;
GRANT SELECT, INSERT, UPDATE ON dbo.INV_BARRAS_LOG TO app_inventario;
GO

-- 4) Resultado: tómele foto a esto
SELECT (SELECT COUNT(*) FROM dbo.INV_BARRAS_RESPALDO) AS CODIGOS_EN_LA_COPIA,
       (SELECT COUNT(*) FROM dbo.kardex) AS PRODUCTOS_KARDEX,
       (SELECT COUNT(*) FROM (SELECT referencia FROM dbo.kardex GROUP BY referencia HAVING COUNT(*) > 1) r) AS REFERENCIAS_REPETIDAS,
       (SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'kardex' AND COLUMN_NAME = 'CODIGOBARRAS') AS LARGO_CODIGO;

SELECT name AS DISPARADORES_DEL_KARDEX, is_disabled AS APAGADO
FROM sys.triggers WHERE parent_id = OBJECT_ID('dbo.kardex');

SELECT OBJECT_DEFINITION(OBJECT_ID('dbo.barrasinventario')) AS VISTA_BARRASINVENTARIO;

-- ---------------------------------------------------------
--  EMERGENCIA: devolver TODOS los códigos a como estaban en la copia.
--  Está apagado a propósito. Solo si hiciera falta: seleccione estas líneas sin los "--" y F5.
-- UPDATE k SET k.CODIGOBARRAS = r.CODIGOBARRAS
-- FROM dbo.kardex k INNER JOIN dbo.INV_BARRAS_RESPALDO r ON r.referencia = k.referencia
-- WHERE ISNULL(k.CODIGOBARRAS,'') <> ISNULL(r.CODIGOBARRAS,'');
