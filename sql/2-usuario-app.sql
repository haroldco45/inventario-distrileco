-- =========================================================
--  Usuario de SQL Server SOLO para la app de inventario
--  (así la app no usa "sa" ni un usuario con acceso a todo)
--  Cambie la clave antes de correrlo.
-- =========================================================
USE master;
CREATE LOGIN app_inventario WITH PASSWORD = 'CAMBIE-ESTA-CLAVE-2026!', CHECK_POLICY = ON;
GO
USE factu50;
CREATE USER app_inventario FOR LOGIN app_inventario;
GRANT SELECT ON dbo.USUARIO TO app_inventario;
GRANT SELECT ON dbo.general_comparativo_gyg_wap22 TO app_inventario;
GRANT SELECT ON dbo.barrasinventario TO app_inventario;
GRANT SELECT ON dbo.saldosbodega_2000 TO app_inventario;
GRANT SELECT ON dbo.[toma de inventario] TO app_inventario;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.WAPSESSION TO app_inventario;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.WAPDETALLE TO app_inventario;
GRANT SELECT, INSERT ON dbo.WAPINFORME TO app_inventario;
GRANT SELECT, INSERT ON dbo.WAPDETINF TO app_inventario;
GO
