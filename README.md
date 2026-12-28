# Inventario Distrileco

**Toma de inventario con el celular: se escanea el código de barras con la cámara y el conteo queda de una vez en `factu50` (SQL Server).**
Reemplaza las terminales WAP: usa las mismas tablas `WAPSESSION`, `WAPDETALLE`, `WAPINFORME`, `WAPDETINF` y las vistas `[toma de inventario]` y `general_comparativo_gyg_wap22`.

## Cómo funciona
1. El contador entra con su usuario de la tabla **USUARIO** (la misma clave de siempre; la app compara el MD5).
2. Escoge **bodega** y **mes** (AAAAMM, por defecto el mes actual en hora de Colombia). Si ya tenía un conteo abierto en esa bodega y mes, lo continúa.
3. **Cuenta**:
   - **Cámara del celular**: lector nativo en Android (Chrome) y lector ZXing en iPhone, servido desde el mismo servidor (no necesita internet).
   - **Pistola lectora** Bluetooth/USB o **código a mano** + Enter.
   - **Buscar por nombre**.
   - Cada lectura suma 1, 6, 12, 24 u otra cantidad, o **pregunta cuántas**. Pito y vibración en cada lectura, **deshacer** y **cambiar cantidad**.
   - El código de barras se traduce a la referencia de Distrileco con la vista `barrasinventario` (`CODIGOBARRAS` → `referencia`); también se puede escribir la referencia (ej. `0008`). El **saldo del sistema** es el mismo del kardex de Softbusiness: sale de `saldosbodega_2000` para la bodega y el mes (`saldo_inicial + compras − ventas + entradas_especiales − salidas_especiales`). Si el producto no tiene saldo en esa bodega, se cuenta igual con saldo 0.
   - Cada lectura se graba en `WAPDETALLE` (SALDO, CANT, DIFERENCIA = CANT − SALDO).
4. **Cerrar y generar informe**: pide la **fila/ubicación**, crea el encabezado en `WAPINFORME` (con la hora real de Colombia), copia las líneas a `WAPDETINF` y libera la sesión. Todo en una sola transacción.
5. **Informes** con su detalle y descarga a CSV (Excel).
6. **Comparativo** sistema (saldo del mes en `saldosbodega_2000`) vs. conteo de los informes cerrados, por bodega y mes (avance, exactitud, faltantes y sobrantes en pesos a costo ponderado). Solo para PRIV `administrador` y `consulta`.

**En qué unidad se cuenta:** cada producto muestra en grande la unidad del kardex en que debe contarse (UNIDAD, DISPLAY, CAJA…), con una guía y la presentación que trae el nombre (ej. `18*450G`). Las unidades y sus guías se editan en `unidades.js`.

**Conteo ciego:** los contadores (PRIV `vendedor`) nunca ven el saldo del sistema ni la diferencia; solo ven lo que cuentan. El servidor ni siquiera les envía esos datos. El saldo sí se guarda en WAPDETALLE/WAPDETINF y lo ven `administrador` y `consulta` (configurable en `PRIV_COMPARATIVO`).

Español e inglés. Varios celulares a la vez (cada usuario lleva su propio conteo).

## Arreglar códigos de barras
Botón **Arreglar códigos de barras** en el inicio (y **Arreglar este código** cuando al contar sale uno que no existe). Sirve con la cámara del celular o con pistola en un PC de la bodega.
- **Lista de trabajo** de los productos activos con existencia en la bodega: *sin código*, *repetidos* (el mismo código en varios productos) y *para revisar* (no cumple el dígito de control).
- Se lee el código, se escoge el producto, se confirma y queda grabado en `kardex.CODIGOBARRAS`. Es la **única** columna del ERP que la app puede modificar.
- Si el código es de otro producto, avisa y pide confirmar antes de pasarlo. Si otra persona cambió el producto mientras tanto, no lo pisa.
- Después de grabar comprueba en `barrasinventario` que el código nuevo sí encuentra el producto; si no, reversa todo.
- Cada cambio queda en `INV_BARRAS_LOG` y se puede **deshacer**. La copia original de todos los códigos queda en `INV_BARRAS_RESPALDO`.
- **Instalar:** correr una vez `sql/3-codigos-de-barras.sql` en SSMS y reiniciar la app.
- **Quién puede:** en `.env`, `PRIV_CODIGOS` (por defecto `administrador`) y `USUARIOS_CODIGOS` (usuarios sueltos, ej. `term1,term2`).

**Mes del inventario:** con `MES_INVENTARIO=202612` en `.env`, todos los celulares graban en ese mes aunque ya sea enero.

## Instalación (en el PC o servidor de Distrileco que ve el SQL Server)
1. Instalar **Node.js 18 o más nuevo** (https://nodejs.org).
2. Copiar esta carpeta, por ejemplo a `C:\inventario-distrileco`.
3. Copiar `.env.ejemplo` como **`.env`** y llenar servidor, base, usuario y clave de SQL Server.
   Se recomienda crear un usuario propio para la app con `sql/2-usuario-app.sql` (solo tiene permiso sobre estas tablas y vistas).
4. Doble clic en **`iniciar.bat`** (la primera vez instala lo necesario). La ventana muestra la dirección, por ejemplo `https://192.168.1.20:3443`.
5. En el **Firewall de Windows**, permitir la entrada por el puerto **3443** (red privada).
6. En cada celular, conectado al **Wi-Fi de Distrileco**, abrir esa dirección.
   La primera vez el navegador avisa que el certificado no es de confianza: **Avanzado → Continuar**. Es normal: el servidor crea su propio certificado porque **la cámara del celular solo funciona en páginas https**.

Para que arranque solo con Windows se puede usar `pm2` (`npm i -g pm2 pm2-windows-startup`) o NSSM como servicio.

## Si algo en la base tiene otro nombre
- Todas las consultas de lectura están en **`consultas.js`** (login, bodegas, producto, búsqueda, comparativo, informes). Se cambian ahí sin tocar lo demás.
- Al arrancar, el servidor lee los tipos de las columnas WAP y se adapta solo: si `SESSION_ID` o `ID` son identidad o no, si son número o texto, si `FILA` es numérica, si `FECHA` es fecha o texto, y recorta `DESCRIP`/`MEDIDA` al largo de la columna.
- `sql/1-diagnostico.sql` muestra tipos, la definición de las vistas, ejemplos del sistema anterior y dónde puede estar el código de barras.

## Seguridad
- Usar solo dentro de la red de Distrileco. **No abrir el puerto 3443 a internet.**
- Las claves de USUARIO están en MD5 y varias terminales tienen claves de un solo dígito: conviene cambiarlas antes de dar la app a los contadores.
- El archivo `.env` (claves de SQL Server) y la carpeta `certs/` **no se suben a GitHub** (`.gitignore`).

## Archivos
- `server.js`: servidor Node.js/Express (HTTPS) + SQL Server (`mssql`).
- `consultas.js`: consultas de lectura.
- `barras.js`: arreglar códigos de barras.
- `public/`: la app del celular (PWA): `index.html`, `manifest.json`, `sw.js`, imágenes.
- `sql/`: diagnóstico y usuario de SQL Server para la app.
- `iniciar.bat`: arranque en Windows.

Hecha por **Vibras Positivas HM** · Caucasia, Antioquia · WhatsApp 311 770 0431.
