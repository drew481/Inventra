# Inventra · Inventario offline-first para PC y Android

**Inventra** es una aplicación de control de inventario para una empresa. Funciona sin conexión en el navegador
(PC, instalable como PWA) y en Android (APK). Tiene tres niveles de acceso:

- **Administrador**: gestiona productos, crea y elimina cuentas de trabajadores, restablece contraseñas, registra y
  anula movimientos y es el único que ve los inicios de sesión en el historial.
- **Trabajador**: cuenta creada por un administrador; registra y anula movimientos, consulta catálogo e historial,
  exporta el PDF de existencias, sin poder gestionar productos, usuarios ni contraseñas; en su historial no ve los
  inicios de sesión.
- **Modo consulta** (sin inicio de sesión): solo lectura del catálogo, precios, disponibilidad, producto con mayor
  movimiento y productos disponibles para la venta; también puede exportar el PDF de existencias.

Los datos viven en el dispositivo (IndexedDB) y se sincronizan automáticamente con un servidor propio de la
empresa (Node.js + SQLite) cuando hay conexión.

---

## 1. Funcionalidades

### Roles y permisos

| Acción | Administrador | Trabajador | Modo consulta |
| --- | :---: | :---: | :---: |
| Ver panel, catálogo, precios, disponibilidad y mayor movimiento | Sí | Sí | Sí |
| Exportar PDF de productos con existencias | Sí | Sí | Sí |
| Registrar entradas, salidas y bajas | Sí | Sí | No |
| Anular movimientos con motivo | Sí | Sí | No |
| Ver historial / bitácora de productos y movimientos | Sí | Sí | No |
| Ver inicios de sesión en el historial (monitoreo) | Sí | No | No |
| Crear, editar, archivar y reactivar productos | Sí | No | No |
| Crear y eliminar cuentas de trabajadores | Sí | No | No |
| Cambiar la contraseña de su propia cuenta | Sí | No | — |
| Restablecer la contraseña de un trabajador | Sí | No | No |
| Configurar servidor, QR y moneda | Sí | Sí | Sí (servidor y QR) |

Los permisos se validan en la interfaz y también en el servidor: `/api/sync` y `/api/users` responden `403` si un
trabajador intenta modificar productos o gestionar cuentas, y las rutas de cambio de contraseña
(`/api/auth/password` y `/api/users/:id/password`) responden `403` si las invoca un trabajador.

### Administrador (con inicio de sesión)

- **Entradas, salidas y bajas** de stock con motivo, nota opcional, fecha/hora y autor. El stock se actualiza al
  instante y cada movimiento queda en el historial y en la bitácora del servidor.
- **Anulación de movimientos**: desde **Movimientos → Movimientos registrados** cualquier cuenta de
  administrador o trabajador puede anular una entrada, salida o baja indicando un motivo obligatorio. El
  movimiento no se borra: queda marcado como **Anulada** (tachado, con estado, motivo, autor y fecha) y su efecto
  en el stock se revierte (una salida anulada devuelve stock; una entrada o baja anulada lo resta). Se registra
  «Movimiento anulado» en el historial con el detalle «Entrada/Salida/Baja anulada: … · Motivo: …».
  - No se puede anular dos veces el mismo movimiento ni uno cuyo producto esté archivado.
  - Si al revertir no hay stock suficiente en el servidor (otro dispositivo consumió existencias mientras tanto),
    el servidor rechaza la anulación, la app restaura el movimiento y el stock local, retira la actividad de
    anulación y muestra una **alerta de sincronización**.
  - Un movimiento creado y anulado antes de sincronizarse se envía ya anulado y su efecto neto en el stock es
    cero.
- **Catálogo de productos**: crear, editar, archivar y reactivar. Clasificación por categoría, finalidad (Venta,
  Consumo, Producción, Uso interno, Alquiler), unidad de medida, precio unitario, stock mínimo de alerta y
  **contenido del envase** (por ejemplo `500 ml`, `1,5 L`, `250 g`; el mismo producto en otro tamaño, como un
  detergente de 120 ml, 160 ml o 1 L, se registra con su propio contenido).
  - Solo se puede archivar un producto con stock en cero (la app lo valida y lo explica).
  - Unidades discretas (Unidad, Paquete, Caja, Docena…) exigen cantidades enteras; las de peso/volumen admiten
    decimales.
  - **Contenido del envase**: cantidad positiva (hasta 3 decimales) más unidad de contenido (`ml`, `L`, `g`, `kg`,
    `cm`, `m` u `oz`). Sirve para indicar cuánto trae cada envase o presentación (p. ej. pomo de detergente líquido
    de `500 ml`, `120 ml`, `160 ml` o `1 L`, café de `500 g`, cable de `2 m`). Si se deja vacío, el producto no
    muestra contenido. Se valida en el formulario y en el servidor, y se muestra en el catálogo (columna
    «Unidad / contenido», vista de tarjetas y búsqueda), en el filtro «Contenido del envase», en las existencias y
    en el PDF.
- **Filtros potentes**: búsqueda por nombre, código o contenido, categoría, finalidad, unidad de medida, contenido
  del envase (unidad de contenido o «sin contenido»), rango de precio, disponibilidad (todos / disponibles para
  venta / con stock / stock crítico / stock bajo / agotados) y estado (activos / archivados), con ordenación por
  nombre, precio, stock o recientes. Filtros rápidos: Todos, Disponibles venta y Stock crítico (además de
  Archivados para el administrador).
- **Exportar a PDF**: botón **Exportar PDF (N)** en Inventario, disponible para administradores, trabajadores y
  modo consulta. Genera un PDF A4 horizontal con los productos **activos y con stock mayor que cero** en ese
  momento, respetando los filtros y el orden actuales de la tabla (el número entre paréntesis indica cuántos
  productos se incluirán). Incluye fecha de generación, total de productos, valor total del stock, detalle de
  filtros aplicados y columnas Código, Producto, Categoría, Finalidad, Unidad, Contenido, Stock, Precio y Valor,
  con numeración de páginas. Nombre: `inventra-existencias-AAAAMMDD-HHmm.pdf`. En equipos táctiles compatibles se
  abre el menú para guardar o compartir el archivo; en PC se descarga. Funciona sin conexión. Si no hay productos
  con existencias para los filtros actuales, el botón queda deshabilitado y se informa al usuario.
- **Cuentas de trabajadores**: en **Ajustes → Usuarios y trabajadores** el administrador crea cuentas de
  trabajador (nombre, correo único, contraseña inicial de 8 a 72 caracteres con al menos una letra y un número),
  restablece la contraseña de un trabajador con el botón **Contraseña** y las elimina cuando ya no se usan. La
  cuenta de administrador aparece como **Protegida** y no se puede eliminar. Al restablecer la contraseña de un
  trabajador se invalidan sus sesiones abiertas y deberá iniciar sesión con la nueva contraseña. Al eliminar un
  trabajador se invalidan sus sesiones y ya no puede iniciar sesión ni sincronizar. Las cuentas no se autorregistran:
  solo el administrador las crea y cambia contraseñas.
- **Código QR de conexión**: en **Ajustes → Conectar celulares por QR** (y en la tarjeta de conexión) se muestra un
  QR generado por el servidor con la dirección de la red local, se puede elegir entre las direcciones detectadas,
  copiarla o actualizarla. El QR contiene `inventra://server?url=<dirección>` y también se sirve como SVG en
  `/api/connect/qr.svg`.
- **Panel**: productos activos, valor del inventario, productos disponibles para la venta, stock por reponer,
  **producto con mayor movimiento** (con entradas, salidas y bajas, excluyendo movimientos anulados), stock
  crítico, disponibles para venta y productos actualizados recientemente.
- **Historial / bitácora** con fecha y hora de cada acción (creación, edición, entrada, salida, baja, **anulación
  de movimiento**, archivado, reactivación, creación/eliminación de cuentas de trabajador, cambio de contraseña,
  inicio de sesión) y filtros por texto, tipo de acción y rango de fechas. **Los inicios de sesión solo los ve el
  administrador**, tanto los propios como los de los trabajadores, para monitorear la actividad del equipo; los
  inicios en línea los registra el servidor y los inicios sin conexión se sincronizan al reconectar.
- **Cambio de contraseña** del administrador (mínimo 8 caracteres, con letra y número; se invalida la sesión
  anterior) y **restablecimiento de contraseñas de trabajadores** desde **Usuarios y trabajadores**. Solo el
  administrador puede cambiar contraseñas.
- **Alertas de sincronización** cuando el servidor rechaza un movimiento o una anulación por conflicto de stock o
  producto archivado.

### Trabajador (con inicio de sesión)

- Inicia sesión con el correo y la contraseña creados por el administrador; en la barra lateral se identifica
  como **Cuenta de trabajador**.
- Ve **Panel, Inventario, Movimientos, Historial y Ajustes**.
- Puede **registrar entradas, salidas y bajas**, **anular movimientos** con motivo, consultar el catálogo y el
  historial, **exportar el PDF** de existencias, configurar la conexión/QR y revisar las alertas de sincronización.
- En su **historial** no aparecen los inicios de sesión ni el filtro «Inicio de sesión»; esas entradas solo las ve
  el administrador.
- No puede crear, editar ni archivar productos (los botones no aparecen y el servidor rechaza productos en
  `/api/sync` con `403 ADMIN_REQUIRED`), ni crear o eliminar cuentas (la sección **Usuarios y trabajadores** no
  está disponible y `/api/users` responde `403`).
- No puede cambiar contraseñas, ni la propia: el formulario de seguridad no aparece en sus ajustes y el servidor
  rechaza `/api/auth/password` y `/api/users/:id/password` con `403 FORBIDDEN`. El administrador restablece la
  contraseña del trabajador desde **Usuarios y trabajadores**.
- Sus movimientos se sincronizan con su identidad (`createdBy` / `createdByName`) y el historial muestra quién
  los registró o anuló.

### Modo consulta (sin inicio de sesión)

- Se entra con **«Entrar en modo consulta»** desde la pantalla de bienvenida.
- Ve el panel informativo, el catálogo con precios, unidades, **contenido por unidad**, stock y disponibilidad, el
  producto con mayor movimiento y los productos disponibles para la venta.
- Puede filtrar el catálogo (nombre/código/contenido, categoría, finalidad, unidad, contenido, precio,
  disponibilidad), **exportar el PDF** de productos con existencias y ver/escanear el QR de conexión en
  **Conexión**; no puede registrar movimientos, anularlos, editar productos ni acceder a la bitácora.
- El catálogo se descarga de `GET /api/public/catalog` y queda guardado para consultarse sin conexión.

### Offline-first y sincronización

- La app instalada (PWA) o el APK cargan **sin conexión**: los recursos están en caché (Service Worker) y los datos
  en IndexedDB.
- Los cambios de administradores y trabajadores se guardan primero en el dispositivo y se sincronizan solos al
  volver la conexión (también al iniciar sesión, ~1,4 s después de cada cambio, cada 60 s y al tocar el indicador
  de sincronización).
- **Resolución de conflictos**:
  - Los **productos** siguen una política de «gana la última edición» por `updatedAt`; si un cambio local es más
    reciente que la copia recibida del servidor, se conserva pendiente y se envía en la siguiente sincronización.
    Solo un administrador puede enviar productos; un trabajador no puede crearlos ni editarlos.
  - Los **movimientos** los revalida el servidor al aplicarlos. Si una salida o baja ya no tiene stock suficiente
    (porque otro dispositivo vendió antes), el servidor la rechaza, la app revierte su efecto local, elimina la
    actividad asociada y muestra una **alerta de sincronización** en Ajustes.
  - Las **anulaciones** también las revalida el servidor: si el movimiento ya estaba anulado se ignora; si el
    producto está archivado o no existe, o si el stock del servidor no alcanza para revertirlo, el servidor
    responde `PRODUCT_ARCHIVED`, `PRODUCT_NOT_FOUND` o `INSUFFICIENT_STOCK` y la app restaura el movimiento, su
    efecto en el stock local, retira la actividad de anulación y avisa en Ajustes.
  - La sincronización es incremental por cursor; si cambia la dirección del servidor (por ejemplo al escanear un
    QR) o se recrea su base de datos, la próxima sincronización descarga el catálogo completo.
- Las actividades pendientes de la bitácora no bloquean la actualización del catálogo de consulta.

---

## 2. Estructura del proyecto

```
Default Project/
├─ client/                 App React + Vite + TypeScript (PWA) y proyecto Android (Capacitor)
│  ├─ src/                 Vistas, componentes, estilos, lógica offline (Dexie/IndexedDB), sync, auth
│  │  ├─ lib/              repo, sync, auth, pdf (jsPDF), qr (QR + jsQR), users, formato y catálogos
│  │  └─ components/       Formularios, ServerQr (tarjeta QR + escáner), CancelMovementModal, etc.
│  ├─ public/              Iconos, favicon, manifest
│  ├─ dist/                Build de producción de la PWA (la sirve el servidor)
│  ├─ android/             Proyecto nativo Android generado con Capacitor 7
│  └─ scripts/             Generador de iconos PWA/Android y splash screens
├─ server/                 API Node.js (Express 5 + node:sqlite) que también sirve la PWA
│  ├─ src/                 index.js (rutas, auth y usuarios) y db.js (esquema, sync, anulaciones y catálogo)
│  ├─ scripts/reset-db.js  Borra la base de datos para empezar de cero
│  ├─ data/inventra.db     Base SQLite (se crea al arrancar)
│  └─ .env / .env.example  Configuración del servidor
├─ shared/seed.mjs         Catálogos (categorías, finalidades, unidades, contenido) y datos de demostración
├─ e2e/                    Pruebas de extremo a extremo con Chrome real (Playwright)
└─ release/inventra.apk    APK de depuración listo para instalar en Android
```

---

## 3. Puesta en marcha rápida (PC)

Requisitos: **Node.js 22.5 o superior** (el servidor usa `node:sqlite`). Probado con Node 26.

```powershell
cd server
npm install          # solo si no existe node_modules
npm start            # crea la base, carga los datos demo y sirve la PWA en el puerto 3001
```

Abre **http://localhost:3001** en Chrome o Edge. El servidor muestra también las direcciones de la red local
(por ejemplo `http://192.168.1.103:3001`) para abrir desde el celular o desde otro PC de la misma red.

### Credenciales de demostración

| Usuario | Contraseña | Rol |
| --- | --- | --- |
| `admin@inventra.local` | `Admin123!` | Administrador |

> **Importante:** cambia la contraseña del administrador en **Ajustes → Seguridad de la cuenta** antes de usar la
> app con datos reales. La contraseña inicial también se define en `server/.env` (`ADMIN_PASSWORD`) y solo se usa
> al crear la base de datos por primera vez. Solo el administrador puede cambiar contraseñas.
>
> Las cuentas de **trabajador** no vienen en los datos demo ni se autorregistran: el administrador las crea en
> **Ajustes → Usuarios y trabajadores** y les entrega el correo y la contraseña inicial; si la olvidan, puede
> restablecerla con el botón **Contraseña** de esa misma sección. El **modo consulta** no requiere cuenta.

### Conectar el celular por QR

1. En la PC abre **Ajustes → Conectar celulares por QR** (o en la pantalla de bienvenida, tras desplegar
   **«Configurar servidor de sincronización»**). La tarjeta muestra el QR generado por el servidor y la dirección
   de red local preferida; si hay varias direcciones, elige la adecuada en el selector (deben estar en la misma
   red Wi-Fi).
2. En el teléfono, con el APK de Inventra, pulsa **«Escanear código QR»** en la pantalla de bienvenida o
   **Escanear QR** en Ajustes/Conexión y apunta la cámara al código de la PC.
3. La app guarda la dirección, la muestra en el campo de servidor y **sincroniza al instante** (si la dirección
   anterior era otra, descarga el catálogo completo).
4. Si la cámara no está disponible o se deniega el permiso, el escáner ofrece un campo para pegar o escribir la
   dirección manualmente (`http://IP-DEL-PC:3001`). El QR también se puede consultar directamente en
   `GET /api/connect-info` y como SVG en `GET /api/connect/qr.svg`.

### Instalar como app en PC (PWA)

1. Con el servidor en marcha, abre `http://localhost:3001` (o `http://<IP-del-servidor>:3001`) en Chrome o Edge.
2. En la barra de direcciones pulsa el icono **Instalar** (o menú → *Instalar Inventra*).
3. La app quedará como ventana independiente y funcionará sin red con los últimos datos guardados.

> Para usar la PWA sin conexión desde el primer momento, abre la app al menos una vez con el servidor encendido
> (así se precargan los recursos) e inicia sesión como administrador o trabajador (así se guarda la credencial
> para el ingreso offline en ese dispositivo).

### Desarrollo (opcional)

```powershell
cd server; npm run dev          # API en http://localhost:3001
cd client; npm run dev          # Vite en http://localhost:5173 con proxy /api → 3001
cd client; npm run build        # tsc --noEmit && vite build → client/dist (PWA)
cd client; npm run icons        # regenera iconos PWA, mipmaps Android y splash screens
```

`server` sirve automáticamente `client/dist` si existe, con fallback de SPA para `/inventario`, `/movimientos`, etc.

---

## 4. Android (APK)

En `release/inventra.apk` hay un **APK de depuración firmado con la clave de depuración** listo para instalar
(Android 6.0 / API 23 o superior). Para instalarlo:

1. Copia el APK al teléfono (cable, Bluetooth, descarga) y ábrelo; acepta permitir la instalación desde esa fuente.
2. Abre **Inventra** y configura el servidor de una de estas dos formas:
   - **Con QR (recomendado)**: en la pantalla de bienvenida despliega **«Configurar servidor de sincronización»** y
     pulsa **«Escanear código QR»**; apunta la cámara al QR que muestra la PC en **Ajustes → Conectar celulares por
     QR**. La app pide permiso de cámara la primera vez, guarda la dirección y sincroniza al instante. También
     puedes escanear desde **Ajustes → Conectar celulares por QR → Escanear otro QR**.
   - **Manual**: escribe la dirección del servidor en la red local, por ejemplo `http://192.168.1.103:3001`, o
     usa el campo manual del escáner si no puedes usar la cámara.
   - El teléfono y el PC deben estar en la misma red Wi-Fi.
   - El servidor debe estar arrancado (`npm start` en el PC) y el puerto 3001 permitido en el firewall de Windows
     (red privada). El servidor imprime sus direcciones de red local al iniciar.
   - También puedes cambiar la dirección después en **Ajustes → Dirección del servidor**.
3. Inicia sesión como administrador o trabajador (las cuentas de trabajador las crea el administrador) o entra en
   modo consulta. A partir de ahí, la app funciona sin conexión con los datos locales y se sincroniza sola cuando
   alcanza el servidor.

### Recompilar el APK

Requisitos: JDK 17, Android SDK con `platforms;android-35`, `build-tools;35.0.1` y `platform-tools` (por ejemplo en
`%LOCALAPPDATA%\Android\Sdk`). El proyecto ya está configurado y sincronizado con Capacitor 7. Esta máquina ya tiene
todo instalado y `client/android/local.properties` apunta a `C:\Users\Andrew Ralph\AppData\Local\Android\Sdk`; si
cambias el SDK de sitio, edita ese archivo (`sdk.dir=...`) o define `ANDROID_HOME`.

```powershell
cd client
npm run build
npx cap sync android
cd android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"   # o crea android\local.properties con sdk.dir=...
.\gradlew.bat assembleDebug
# Resultado: client\android\app\build\outputs\apk\debug\app-debug.apk (copiar a release\inventra.apk)
```

- Para que el APK apunte por defecto a tu servidor sin escribirlo a mano, compila la web con
  `VITE_DEFAULT_SERVER_URL=http://192.168.1.50:3001 npm run build` antes de `npx cap sync android`.
- El proyecto Android usa `server.androidScheme: 'http'` y `usesCleartextTraffic="true"` para poder comunicarse por
  HTTP con el servidor de la red local. Para producción en internet se recomienda HTTPS (ver sección 8).
- El manifiesto declara `android.permission.CAMERA` y las características de cámara como **opcionales**
  (`required="false"`), para que el APK pueda instalarse en equipos sin cámara y el escáner QR funcione en los que
  sí la tienen. La app pide el permiso en tiempo de ejecución al abrir el escáner; si se deniega, queda el ingreso
  manual de la dirección.
- Los repositorios Gradle del proyecto incluyen espejos (Tencent/Aliyun) antes de `google()` y `mavenCentral()`,
  tanto en el `build.gradle` raíz como en el `allprojects { buildscript { repositories { … } } }` que cubre al
  subproyecto generado `capacitor-cordova-android-plugins` (que `npx cap sync` recrea con `google()` y
  `mavenCentral()`), y `gradle-wrapper.properties` apunta a
  `mirrors.cloud.tencent.com/gradle/gradle-8.11.1-bin.zip` porque `dl.google.com` no era accesible en el entorno
  de compilación. Si compilas en una red con acceso normal a Google, puedes restaurar
  `https://services.gradle.org/distributions/gradle-8.11.1-all.zip` y los repositorios oficiales.
- `client/android/local-m2/` contiene dos jars de lint (`intellij-core` y `kotlin-compiler` 31.7.2, verificados por
  SHA-1) que hacen falta para la tarea `extractDebugAnnotations` de las librerías de Capacitor y que la red de este
  equipo no alcanzaba a descargar (se agotaba el tiempo). El `build.gradle` raíz añade ese repositorio local antes
  que los espejos; en otra red con buena conexión puedes borrar `local-m2/` y esa línea.
- El proyecto fija `JavaVersion.VERSION_17` para todos los submódulos (el JDK instalado es 17; Capacitor 7 declara
  Java 21 pero compila sin cambios con 17) y `android.builder.sdkDownload=false` para que Gradle no intente
  descargar componentes del SDK desde `dl.google.com`.
- El APK de `release/` es de **depuración** (no apto para Google Play). Para distribución interna/publicación hay
  que generar un keystore propio y firmar una build `assembleRelease`.

---

## 5. Formatos, movimientos y reglas de negocio

- **Código de producto**: único (sin distinguir mayúsculas), se guarda en mayúsculas. La app sugiere el siguiente
  código según la categoría.
- **Stock inicial**: al crear un producto con stock inicial > 0 se registra automáticamente una entrada de apertura
  («Stock inicial») para que el stock siempre provenga de movimientos. El stock de un producto existente solo
  cambia con entradas, salidas y bajas.
- **Entrada**: suma stock (compra a proveedor, devolución de cliente, reposición, ajuste positivo…).
- **Salida**: resta stock (venta, consumo interno, transferencia, ajuste negativo…). No puede superar el stock
  disponible.
- **Baja**: resta stock por producto dañado, vencido, perdido o merma. Tampoco puede superar el stock disponible.
- **Anulación**: un movimiento (entrada, salida o baja) se marca como anulado con motivo obligatorio, autor y fecha;
  nunca se borra. La reversión aplica `-delta` al stock (las salidas y bajas anuladas suman; las entradas anuladas
  restan) y exige stock suficiente en el momento de anular. Los movimientos anulados no cuentan para el producto con
  mayor movimiento. Un movimiento anulado no se puede volver a anular ni «desanular» desde la app.
- **Contenido del envase**: además de la unidad de medida del stock (Unidad, Caja, Litro…), cada producto puede
  indicar cuánto contiene cada envase o presentación: cantidad > 0 y unidad de contenido entre `ml`, `L`, `g`,
  `kg`, `cm`, `m` y `oz`. Por ejemplo, un detergente líquido en pomo de 500 ml se registra con unidad de medida
  `Unidad` y contenido `500` + `ml`; el de 1 litro, con `1` + `L` (cada tamaño es un producto con su código y
  stock propios). Se muestra como `500 ml`, `1,5 L`, etc. y se usa en búsqueda, filtro «Contenido del envase» y
  PDF (columna «Contenido»; `—` si el producto no tiene contenido). No afecta el cálculo de stock ni de valor.
- **Disponible para venta**: producto activo, con finalidad «Venta» y stock mayor que cero.
- **Stock crítico**: producto activo agotado (stock ≤ 0) o con stock ≤ stock mínimo (si el mínimo es mayor que 0).
- **PDF de existencias**: incluye solo productos activos con stock > 0 de la lista filtrada y ordenada que se ve en
  Inventario. Se genera en el dispositivo (jsPDF), sin enviar datos al servidor, y refleja el stock del momento de
  la exportación.
- **Moneda**: solo cambia la presentación de los precios en el dispositivo (por defecto USD). No convierte valores.
  Monedas disponibles: USD, EUR, MXN, COP, PEN, ARS, CLP, BOB, PYG, UYU, VES, GTQ, HNL, NIO, CRC, PAB, DOP y
  **CUP (peso cubano)**; se elige en **Ajustes → Apariencia y moneda** (administradores y trabajadores) y el PDF usa
  la moneda seleccionada.
- **Roles**: `admin` (todo, incluidas contraseñas y monitoreo de inicios de sesión), `worker` (movimientos,
  anulaciones, catálogo, historial sin inicios de sesión, PDF y QR) y consulta sin cuenta (solo lectura + PDF + QR).
  Las cuentas de trabajador las crea, elimina y restablece su contraseña únicamente un administrador; no hay
  autorregistro ni recuperación automática de contraseña.
- **Historial**: cada acción guarda fecha/hora ISO, autor, producto y detalle. Las actividades pendientes se marcan
  en la bitácora hasta que se sincronizan. Las anulaciones generan una actividad «Movimiento anulado» cuyo detalle
  incluye tipo, cantidad, unidad, producto y motivo. Las actividades `sesion_iniciada` solo se muestran al
  administrador; el servidor ni siquiera las envía en la sincronización de un trabajador.

---

## 6. Sincronización: cómo funciona

- **Almacenamiento local**: IndexedDB vía Dexie (`products`, `movements`, `activities`, `alerts`, `settings`,
  `credentials`). Cada registro pendiente lleva `pending: true`. Las anulaciones se guardan en el propio
  movimiento (`cancelledAt`, `cancelledBy`, `cancelledByName`, `cancelReason`) y como actividad con id
  `cancel-<idDelMovimiento>`; los movimientos llevan `id` con prefijo `mov-`.
- **Sesión de administrador o trabajador**: al iniciar sesión con conexión se valida contra
  `POST /api/auth/login` (correo y contraseña; el rol viene en la respuesta) y se guarda un hash PBKDF2-SHA256 de la
  contraseña en el dispositivo (nunca la contraseña en claro), junto con el token y el rol. El servidor registra una
  actividad `sesion_iniciada` en cada inicio de sesión correcto; solo el administrador la recibe al sincronizar.
  Sin conexión, el inicio de sesión se valida localmente contra ese hash y genera una actividad pendiente que se
  envía al reconectar para que el administrador pueda verla. Si el token expiró, la contraseña cambió o la cuenta
  fue eliminada, el servidor responde `401 SESSION_REVOKED` y la app pide iniciar sesión de nuevo con conexión.
- **Envío**: `POST /api/sync` (requiere token de administrador o trabajador) con los productos, movimientos y
  actividades pendientes y el cursor conocido. El servidor:
  1. si el usuario no es administrador y el lote incluye productos, responde `403 ADMIN_REQUIRED` y rechaza todo el
     lote (la app conserva los movimientos pendientes y no envía productos si el rol no es administrador);
  2. aplica altas/ediciones de productos por «última edición gana» (`updatedAt`) —solo administradores—;
  3. aplica movimientos validando stock y producto activo (rechaza con `INSUFFICIENT_STOCK`,
     `PRODUCT_ARCHIVED`, `PRODUCT_NOT_FOUND`, `INVALID_QUANTITY` o `VALIDATION_ERROR`);
  4. aplica anulaciones de movimientos existentes o acepta movimientos nuevos ya anulados sin mover el stock;
     una anulación puede rechazarse con `INSUFFICIENT_STOCK`, `PRODUCT_ARCHIVED` o `PRODUCT_NOT_FOUND`;
  5. registra la actividad correspondiente (omite las actividades `mov-<id>`/`cancel-<id>` de movimientos o
     anulaciones rechazadas);
  6. devuelve todo lo nuevo desde el cursor (productos, movimientos, actividades) más `acceptedProductIds`,
     `acceptedMovementIds`, `rejectedMovements` y `rejectedCancellations` (con `id`, `code` y `message`).
- **Aplicación local**: la app aplica lo recibido, revierte los movimientos rechazados, restaura los movimientos
  cuya anulación fue rechazada (limpia los campos de anulación, devuelve su efecto al stock local, elimina la
  actividad `cancel-<id>`), crea alertas en Ajustes y guarda el nuevo cursor. Los cambios locales más recientes que
  la copia del servidor se conservan y se reenvían.
- **Consulta pública**: `GET /api/public/catalog` devuelve productos activos y el resumen de mayor movimiento
  (excluyendo movimientos anulados). No se ejecuta si el dispositivo tiene productos o movimientos de
  administrador/trabajador pendientes (para no pisar cambios).
- **Indicador de estado**: en la barra superior muestra «Sincronizado…», «Sin conexión», «N cambios por enviar»,
  «Sin conexión · N pendientes», «Sesión vencida» o, en consulta, «Catálogo actualizado…». Al tocarlo se
  sincroniza al instante.

---

## 7. Configuración del servidor (`server/.env`)

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3001` | Puerto HTTP. |
| `HOST` | `0.0.0.0` | `0.0.0.0` permite conexiones desde el móvil en la misma red. |
| `JWT_SECRET` | (cambiar) | Clave para firmar los tokens de administrador y trabajador. Usa una cadena larga y aleatoria en producción. |
| `JWT_EXPIRES_IN` | `30d` | Vigencia del token. |
| `ADMIN_EMAIL` | `admin@inventra.local` | Correo del administrador inicial (solo al crear la base). |
| `ADMIN_PASSWORD` | `Admin123!` | Contraseña del administrador inicial (solo al crear la base). |
| `ADMIN_NAME` | `Administrador` | Nombre visible del administrador inicial. |
| `DB_PATH` | `./data/inventra.db` | Ruta de la base SQLite (relativa a `server/`). |
| `SEED_DEMO` | `true` | `true` carga 26 productos (algunos con contenido por unidad), 135 movimientos y sus actividades de ejemplo la primera vez. Usa `false` en producción. |
| `CORS_ORIGIN` | `*` | Orígenes permitidos separados por coma (`*` permite cualquiera; útil para APK y desarrollo). |

### Rutas de la API

| Método y ruta | Auth | Uso |
| --- | --- | --- |
| `GET /api/health` | — | Estado, versión, `epoch`, `demoMode`, número de productos y `networkUrls` (direcciones locales detectadas). |
| `GET /api/connect-info` | — | Datos para conectar el celular: `name`, `version`, `port`, `serverUrls`, `preferredUrl`, `qrPayload` (`inventra://server?url=…`) e `instructions`. |
| `GET /api/connect/qr.svg` | — | Código QR de conexión en SVG (`qrPayload` de la dirección preferida). |
| `GET /api/public/catalog` | — | Catálogo de solo lectura para modo consulta (productos activos + top de movimiento sin anulados). |
| `POST /api/auth/login` | — | Inicio de sesión de administrador o trabajador; devuelve `{ token, user, expiresIn }` y registra la actividad `sesion_iniciada` (visible solo para el administrador). Limitado a 40 intentos cada 10 minutos por IP. |
| `GET /api/auth/me` | Token | Valida la sesión y devuelve el usuario (`admin` o `worker`). |
| `POST /api/auth/password` | Admin | Cambia la contraseña del administrador autenticado (`currentPassword`, `newPassword`; invalida sus tokens anteriores). Un trabajador recibe `403 FORBIDDEN`. |
| `GET /api/users` | Admin | Lista las cuentas (administrador y trabajadores). |
| `POST /api/users` | Admin | Crea una cuenta de trabajador (`name`, `email`, `password`). Valida correo único y contraseña de 8–72 caracteres con letra y número; responde `409 EMAIL_TAKEN` si el correo existe. |
| `POST /api/users/:id/password` | Admin | Restablece la contraseña de un trabajador (`newPassword` o `password`) con la misma validación de 8–72 caracteres, letra y número; invalida sus sesiones abiertas y registra la actividad `password_cambiado`. No se usa para la cuenta de administrador (`ADMIN_PASSWORD_SELF`). |
| `DELETE /api/users/:id` | Admin | Elimina una cuenta de trabajador e invalida sus sesiones. Las cuentas de administrador están protegidas (`CANNOT_DELETE_ADMIN` / `CANNOT_DELETE_SELF`). |
| `POST /api/sync` | Token (admin o trabajador) | Envía cambios pendientes y devuelve novedades desde el cursor. Un trabajador que envíe productos recibe `403 ADMIN_REQUIRED`; las actividades `sesion_iniciada` solo se devuelven al administrador. |
| `GET /api/...` (resto) | — | `404` JSON para rutas de API desconocidas. |
| `GET /*` | — | Sirve la PWA desde `client/dist` con fallback a `index.html`. |

### Datos de demostración

La primera vez que arranca con `SEED_DEMO=true`, el servidor crea el administrador inicial y carga 26 productos de
ejemplo (alimentos, aseo, tecnología, herramientas, papelería, empaques; varios con contenido por unidad como
`500 g` o `1 L`) con 135 movimientos y sus actividades. No crea cuentas de trabajador: se crean desde la app.
Los datos demo del cliente llevan `isDemo=true` y se reemplazan por los del servidor en la primera sincronización.

Para **reiniciar la base** a los datos de fábrica:

```powershell
# detén el servidor (Ctrl+C o cierra el proceso node que escucha en el 3001)
cd server
npm run reset-db -- --yes     # sin -- --yes pide confirmación
npm start
```

---

## 8. Seguridad y checklist de producción

- [ ] Cambiar la contraseña de administrador (desde la app o fijando `ADMIN_PASSWORD` antes de crear la base).
- [ ] `SEED_DEMO=false` y `ADMIN_PASSWORD` robusta en `server/.env` antes del primer arranque real.
- [ ] `JWT_SECRET` largo, aleatorio y privado (por ejemplo `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- [ ] Restringir `CORS_ORIGIN` a los orígenes realmente usados (el APK Capacitor usa `http://localhost`; la PWA usa la URL del servidor).
- [ ] Servir tras **HTTPS** si se expone fuera de la red local (proxy inverso como Caddy, Nginx o IIS con certificado). El APK y la PWA están pensados para HTTP en la red local; para HTTPS en Android puede mantenerse `usesCleartextTraffic` solo si también se usa HTTP en LAN.
- [ ] Copias de seguridad periódicas de `server/data/inventra.db` (y de `server/.env`).
- [ ] El APK incluido es de depuración; firmar con un keystore propio para distribuir.
- [ ] Mantener los dispositivos actualizados y con bloqueo de pantalla: quien tenga acceso físico al dispositivo puede usar la sesión guardada.
- [ ] Revisar periódicamente las cuentas de trabajador en **Ajustes → Usuarios y trabajadores** y eliminar las que ya no se usen (al eliminarlas se revoca su sesión).
- [ ] El permiso de cámara (`CAMERA`) solo se solicita al abrir el escáner QR; puede denegarse y usar la dirección manual.

**Modelo de acceso:** hay tres niveles: **administrador** (cuenta inicial definida por `ADMIN_EMAIL`/`ADMIN_PASSWORD`
y protegida frente a borrado; único rol que gestiona productos, cuentas, contraseñas y monitorea los inicios de
sesión), **trabajador** (cuentas creadas y eliminadas solo por un administrador; pueden registrar y anular
movimientos, ver catálogo e historial sin inicios de sesión y exportar el PDF, pero no gestionar productos,
usuarios ni contraseñas) y **modo consulta** sin credenciales. Las contraseñas se guardan con hash bcrypt en el
servidor y un hash PBKDF2-SHA256 en el dispositivo; los tokens JWT se invalidan al cambiar o restablecer la
contraseña o eliminar la cuenta. El modo consulta no requiere autenticación, por lo que la API pública
(`/api/public/catalog`, `/api/connect-info`) muestra el catálogo activo y la dirección del servidor a cualquiera que
alcance el servidor: no lo publiques en internet sin protección adicional.

---

## 9. Limitaciones conocidas

- **Conflictos de stock y anulaciones**: se resuelven al sincronizar (el servidor rechaza el movimiento o la
  anulación sin stock y la app avisa); no hay reservas de stock en tiempo real entre dispositivos. Las anulaciones
  son reversiones definitivas: no existe «desanular» desde la app.
- **Conflictos de metadatos de producto**: última edición gana por `updatedAt`; una edición concurrente más antigua
  puede sobrescribirse.
- **Consultas**: las actividades pendientes no bloquean la actualización del catálogo, pero sí los productos o
  movimientos pendientes; un trabajador debe pedir a un administrador que sincronice si quedaron productos
  pendientes (el servidor rechaza productos enviados por trabajadores con `403 ADMIN_REQUIRED`).
- **Ingreso offline**: depende del hash de credencial guardado en el dispositivo; si nunca se inició sesión con
  conexión en ese dispositivo, no se podrá entrar sin red. Un trabajador dado de baja conserva sus datos locales,
  pero no podrá sincronizar ni volver a iniciar sesión.
- **Cuentas**: no hay autorregistro, recuperación de contraseña por correo ni creación de más administradores desde
  la interfaz; el administrador inicial se define en `server/.env`. Si un trabajador olvida su contraseña, el
  administrador puede restablecerla desde **Ajustes → Usuarios y trabajadores** (botón **Contraseña**) sin eliminar
  la cuenta. Al restablecerla se invalida su sesión en el servidor; si su dispositivo estaba sin conexión, la
  credencial local guardada se actualiza en su siguiente inicio de sesión con conexión. Los permisos son por rol
  (`admin`/`worker`), sin permisos granulares por usuario.
- **Contenido del envase**: las unidades de contenido son la lista fija `ml`, `L`, `g`, `kg`, `cm`, `m`, `oz`; el
  contenido es informativo y no se convierte entre unidades (no suma ml con L automáticamente). Cada presentación
  (500 ml, 120 ml, 1 L…) se registra como un producto independiente con su propio stock y precio.
- **PDF**: se genera en el cliente con los datos locales visibles (no es una exportación del servidor); en el APK y
  en navegadores compatibles puede abrirse el menú de compartir en lugar de descargar directamente.
- **QR y cámara**: el QR contiene la dirección de red local detectada por el servidor; el teléfono y la PC deben
  estar en la misma red y el firewall debe permitir el puerto. La lectura con cámara requiere permiso y un contexto
  seguro: funciona en el APK (origen local) y en la PWA servida por HTTPS o `localhost`; si la PWA se abre por HTTP
  en la IP de la LAN, el navegador puede bloquear la cámara y se usa la dirección manual o el pegado del payload.
- **Android**: la app usa HTTP en claro hacia la red local; no se ha publicado en tiendas. Requiere al menos
  Android 6.0 (API 23).
- **Navegador**: la PWA requiere un navegador compatible con Service Worker e IndexedDB (Chrome/Edge recomendados).

---

## 10. Verificación realizada

Se probó el flujo completo con el navegador real (Chrome vía Playwright) contra una base demo aislada en el puerto
3011, sin errores de consola inesperados: inicio de sesión de administrador y trabajador, panel, filtros del
inventario (incluido el filtro de contenido), creación/edición/archivado/reactivación de productos con contenido
por unidad, exportación y contenido del PDF, entradas/salidas/bajas con validaciones, anulación de movimientos y
rechazo por conflicto de stock con reversión local y alerta, historial y filtros, funcionamiento sin conexión con
recarga desde la caché del Service Worker, reconexión y sincronización automática, conflicto de stock entre dos
dispositivos, creación y eliminación de cuentas de trabajador con permisos y bloqueo de acceso posterior, tarjeta
y escaneo/pegado de QR de conexión con sincronización inmediata, cambio de contraseña del administrador,
restablecimiento de la contraseña de un trabajador con revocación de su sesión, visibilidad de inicios de sesión
solo para el administrador, modo consulta (escritorio y móvil), manifiesto e iconos PWA, instalabilidad y carga
offline.

- **Pruebas E2E**: `full.mjs` **208 comprobaciones OK / 0 fallidas** (incluye el formulario de contenido del envase,
  la selección y el formato de precios en CUP, los permisos de contraseña y la visibilidad de inicios de sesión) y
  `pwa.mjs` **15 OK / 0 fallidas** (sección 11).
- **API**: prueba de humo con 34 comprobaciones OK contra una base temporal (login admin/trabajador, `/api/users`
  con validaciones y protección del administrador, `/api/sync` con productos/movimientos/anulaciones y rechazo
  `403 ADMIN_REQUIRED` para trabajadores, `/api/connect-info`, `/api/connect/qr.svg` y catálogo público). Las
  pruebas E2E validan además por API que un trabajador recibe `403` en `/api/auth/password` y
  `/api/users/:id/password`, que el administrador restablece la contraseña del trabajador, que la anterior deja de
  servir, que la sesión previa se revoca y que los inicios de sesión solo se devuelven al administrador.
- **APK Android** (`release/inventra.apk`, 6,4 MB): compilado con `gradlew assembleDebug` (BUILD SUCCESSFUL),
  manifiesto empaquetado revisado con `aapt2` (`com.inventra.app`, `minSdk 23`, `targetSdk 35`, etiqueta
  `Inventra`, permisos `INTERNET` y `CAMERA`). No se pudo probar en un emulador o teléfono físico: la lectura del QR
  con cámara real no se ejercitó (en el navegador headless se verificó el aviso de cámara no disponible y la
  alternativa manual de pegar la dirección/QR, que configura el servidor y sincroniza), ni se instaló la PWA con el
  diálogo de instalación de Chrome; el funcionamiento offline de la PWA sí se verificó desactivando la red en el
  navegador.
- **Servidor**: la base real de `server/data/inventra.db` no se tocó durante las pruebas; las pruebas se
  ejecutaron con una base temporal.

---

## 11. Pruebas automatizadas (opcional)

La carpeta `e2e/` incluye las pruebas de extremo a extremo usadas para validar la app con Chrome real
(`playwright-core`, sin descargar navegadores). **`full.mjs` crea productos, movimientos, alertas y una cuenta de
trabajador, y espera una base demo recién sembrada**, así que ejecútalo contra un servidor y una base temporales,
no contra la base real de `server/data/inventra.db`:

```powershell
# 1) Servidor temporal con base demo aislada (puerto 3011)
cd server
$env:PORT='3011'; $env:DB_PATH="$env:TEMP\inventra-e2e.db"; $env:SEED_DEMO='true'; node src/index.js
# (si la base temporal ya existe, bórrala antes de arrancar; usa otra terminal para lo siguiente)

# 2) Instalar la dependencia de las pruebas (solo la primera vez)
cd ..\e2e
npm install
$env:INVENTRA_URL='http://localhost:3011'
# 3) Flujos completos: admin/trabajador, contenido, PDF, anulaciones, QR, offline, conflictos, contraseñas e inicios de sesión, consulta
node full.mjs        # deja capturas en e2e/screens/ y guarda el PDF temporal para validarlo
# 4) Manifiesto PWA, service worker, caché y carga sin red
node pwa.mjs
```

- `full.mjs` crea los productos de prueba `E2E-001` y `E2E-002`, registra y anula movimientos, descarga y valida el
  PDF, crea la cuenta `trabajador.e2e@inventra.local`, comprueba que el trabajador no ve inicios de sesión ni puede
  cambiar contraseñas, restablece su contraseña desde el administrador, verifica que la anterior deja de servir y que
  la sesión previa se revoca, elimina la cuenta y restaura la contraseña del administrador a `Admin123!`. Al
  terminar, detén el servidor temporal y borra la base temporal; para reiniciar la base real usa
  `npm run reset-db -- --yes` solo si realmente quieres borrar sus datos (sección 7).
- Si Chrome no está en `C:/Program Files/Google/Chrome/Application/chrome.exe`, define `CHROME_PATH` con la ruta
  del ejecutable. La URL del servidor se puede cambiar con `INVENTRA_URL`.

---

## 12. Licencia y créditos

Uso interno de la empresa. Iconos de interfaz: [Lucide](https://lucide.dev) (licencia ISC). Tipografías
[Sora e Inter](https://fonts.google.com) (SIL Open Font License 1.1) autoalojadas en la app.
