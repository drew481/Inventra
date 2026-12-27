# Inventra · Inventario offline-first para PC y Android

**Inventra** es una aplicación de control de inventario para una empresa. Funciona sin conexión en el navegador
(PC, instalable como PWA) y en Android (APK). Solo los administradores inician sesión para registrar entradas,
salidas, bajas y editar productos; el resto del equipo entra en **modo consulta** (solo lectura) para ver el
catálogo, precios, disponibilidad, el producto con mayor movimiento y los productos disponibles para la venta.

Los datos viven en el dispositivo (IndexedDB) y se sincronizan automáticamente con un servidor propio de la
empresa (Node.js + SQLite) cuando hay conexión.

---

## 1. Funcionalidades

### Administrador (con inicio de sesión)

- **Entradas, salidas y bajas** de stock con motivo, nota opcional, fecha/hora y autor. El stock se actualiza al
  instante y cada movimiento queda en el historial y en la bitácora del servidor.
- **Catálogo de productos**: crear, editar, archivar y reactivar. Clasificación por categoría, finalidad (Venta,
  Consumo, Producción, Uso interno, Alquiler), unidad de medida, precio unitario y stock mínimo de alerta.
  - Solo se puede archivar un producto con stock en cero (la app lo valida y lo explica).
  - Unidades discretas (Unidad, Paquete, Caja, Docena…) exigen cantidades enteras; las de peso/volumen admiten
    decimales.
- **Filtros potentes**: búsqueda por nombre o código, categoría, finalidad, unidad de medida, rango de precio,
  disponibilidad (todos / disponibles para venta / stock crítico) y estado (activos / archivados), con ordenación
  por nombre, precio, stock o recientes. Filtros rápidos: Todos, Disponibles venta y Stock crítico (además de
  Archivados para el administrador).
- **Panel**: productos activos, valor del inventario, productos disponibles para la venta, stock por reponer,
  **producto con mayor movimiento** (con entradas, salidas y bajas), stock crítico, disponibles para venta y
  productos actualizados recientemente.
- **Historial / bitácora** con fecha y hora de cada acción (creación, edición, entrada, salida, baja, archivado,
  reactivación, cambio de contraseña, inicio de sesión) y filtros por texto, tipo de acción y rango de fechas.
- **Cambio de contraseña** de administrador (mínimo 8 caracteres, con letra y número).
- **Alertas de sincronización** cuando el servidor rechaza un movimiento por conflicto de stock.

### Modo consulta (sin inicio de sesión)

- Se entra con **«Entrar en modo consulta»** desde la pantalla de bienvenida.
- Ve el panel informativo, el catálogo con precios, unidades, stock y disponibilidad, el producto con mayor
  movimiento y los productos disponibles para la venta.
- Puede filtrar el catálogo (nombre/código, categoría, finalidad, unidad, precio, disponibilidad), pero no puede
  registrar movimientos, editar productos ni acceder a la bitácora.
- El catálogo se descarga de `GET /api/public/catalog` y queda guardado para consultarse sin conexión.

### Offline-first y sincronización

- La app instalada (PWA) o el APK cargan **sin conexión**: los recursos están en caché (Service Worker) y los datos
  en IndexedDB.
- Los cambios de administrador se guardan primero en el dispositivo y se sincronizan solos al volver la conexión
  (también al iniciar sesión, ~1,4 s después de cada cambio, cada 60 s y al tocar el indicador de sincronización).
- **Resolución de conflictos**:
  - Los **productos** siguen una política de «gana la última edición» por `updatedAt`; si un cambio local es más
    reciente que la copia recibida del servidor, se conserva pendiente y se envía en la siguiente sincronización.
  - Los **movimientos** los revalida el servidor al aplicarlos. Si una salida o baja ya no tiene stock suficiente
    (porque otro dispositivo vendió antes), el servidor la rechaza, la app revierte su efecto local, elimina la
    actividad asociada y muestra una **alerta de sincronización** en Ajustes.
  - La sincronización es incremental por cursor; si cambia la dirección del servidor o se recrea su base de datos,
    la próxima sincronización descarga el catálogo completo.
- Las actividades pendientes de la bitácora no bloquean la actualización del catálogo de consulta.

---

## 2. Estructura del proyecto

```
Default Project/
├─ client/                 App React + Vite + TypeScript (PWA) y proyecto Android (Capacitor)
│  ├─ src/                 Vistas, componentes, estilos, lógica offline (Dexie/IndexedDB), sync, auth
│  ├─ public/              Iconos, favicon, manifest
│  ├─ dist/                Build de producción de la PWA (la sirve el servidor)
│  ├─ android/             Proyecto nativo Android generado con Capacitor 7
│  └─ scripts/             Generador de iconos PWA/Android y splash screens
├─ server/                 API Node.js (Express 5 + node:sqlite) que también sirve la PWA
│  ├─ src/                 index.js (rutas y auth) y db.js (esquema, sync y catálogo público)
│  ├─ scripts/reset-db.js  Borra la base de datos para empezar de cero
│  ├─ data/inventra.db     Base SQLite (se crea al arrancar)
│  └─ .env / .env.example  Configuración del servidor
├─ shared/seed.mjs         Catálogos (categorías, finalidades, unidades) y datos de demostración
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

| Usuario | Contraseña |
| --- | --- |
| `admin@inventra.local` | `Admin123!` |

> **Importante:** cambia la contraseña del administrador en **Ajustes → Seguridad de la cuenta** antes de usar la
> app con datos reales. La contraseña inicial también se define en `server/.env` (`ADMIN_PASSWORD`) y solo se usa
> al crear la base de datos por primera vez.

### Instalar como app en PC (PWA)

1. Con el servidor en marcha, abre `http://localhost:3001` (o `http://<IP-del-servidor>:3001`) en Chrome o Edge.
2. En la barra de direcciones pulsa el icono **Instalar** (o menú → *Instalar Inventra*).
3. La app quedará como ventana independiente y funcionará sin red con los últimos datos guardados.

> Para usar la PWA sin conexión desde el primer momento, abre la app al menos una vez con el servidor encendido
> (así se precargan los recursos) e inicia sesión como administrador (así se guarda la credencial para el ingreso
> offline).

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
2. Abre **Inventra** y, en la pantalla de bienvenida, despliega **«Configurar servidor de sincronización»** y
   escribe la dirección del servidor en la red local, por ejemplo `http://192.168.1.103:3001`.
   - El teléfono y el PC deben estar en la misma red Wi-Fi.
   - El servidor debe estar arrancado (`npm start` en el PC) y el puerto 3001 permitido en el firewall de Windows
     (red privada). El servidor imprime sus direcciones de red local al iniciar.
   - También puedes cambiar la dirección después en **Conexión → Dirección del servidor**.
3. Inicia sesión como administrador o entra en modo consulta. A partir de ahí, la app funciona sin conexión con
   los datos locales y se sincroniza sola cuando alcanza el servidor.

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
# Resultado: client\android\app\build\outputs\apk\debug\app-debug.apk
```

- Para que el APK apunte por defecto a tu servidor sin escribirlo a mano, compila la web con
  `VITE_DEFAULT_SERVER_URL=http://192.168.1.50:3001 npm run build` antes de `npx cap sync android`.
- El proyecto Android usa `server.androidScheme: 'http'` y `usesCleartextTraffic="true"` para poder comunicarse por
  HTTP con el servidor de la red local. Para producción en internet se recomienda HTTPS (ver sección 8).
- Los repositorios Gradle del proyecto incluyen espejos (Tencent/Aliyun/Huawei) antes de `google()` y
  `mavenCentral()`, y `gradle-wrapper.properties` apunta a `mirrors.cloud.tencent.com/gradle/gradle-8.11.1-bin.zip`
  porque `dl.google.com` no era accesible en el entorno de compilación. Si compilas en una red con acceso normal a
  Google, puedes restaurar `https://services.gradle.org/distributions/gradle-8.11.1-all.zip` y los repositorios
  oficiales.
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
- **Disponible para venta**: producto activo, con finalidad «Venta» y stock mayor que cero.
- **Stock crítico**: producto activo agotado (stock ≤ 0) o con stock ≤ stock mínimo (si el mínimo es mayor que 0).
- **Moneda**: solo cambia la presentación de los precios en el dispositivo (por defecto USD). No convierte valores.
- **Historial**: cada acción guarda fecha/hora ISO, autor, producto y detalle. Las actividades pendientes se marcan
  en la bitácora hasta que se sincronizan.

---

## 6. Sincronización: cómo funciona

- **Almacenamiento local**: IndexedDB vía Dexie (`products`, `movements`, `activities`, `alerts`, `settings`,
  `credentials`). Cada registro pendiente lleva `pending: true`.
- **Sesión de administrador**: al iniciar sesión con conexión se valida contra `POST /api/auth/login` y se guarda
  un hash PBKDF2-SHA256 de la contraseña en el dispositivo (nunca la contraseña en claro). Sin conexión, el inicio
  de sesión se valida localmente contra ese hash; al volver la conexión, la app sincroniza con el token guardado.
  Si el token expiró o la contraseña cambió en otro sitio, la app pide iniciar sesión de nuevo con conexión.
- **Envío**: `POST /api/sync` (requiere token de administrador) con los productos, movimientos y actividades
  pendientes y el cursor conocido. El servidor:
  1. aplica altas/ediciones de productos por «última edición gana» (`updatedAt`),
  2. aplica movimientos validando stock y producto activo (rechaza con `INSUFFICIENT_STOCK`,
     `PRODUCT_ARCHIVED`, `PRODUCT_NOT_FOUND` o `INVALID_QUANTITY`),
  3. registra la actividad correspondiente,
  4. devuelve todo lo nuevo desde el cursor (productos, movimientos, actividades) más los identificadores aceptados
     y los movimientos rechazados.
- **Aplicación local**: la app aplica lo recibido, revierte los movimientos rechazados, crea alertas y guarda el
  nuevo cursor. Los cambios locales más recientes que la copia del servidor se conservan y se reenvían.
- **Consulta**: `GET /api/public/catalog` devuelve productos activos y el resumen de mayor movimiento. No se
  ejecuta si el dispositivo tiene productos o movimientos de administrador pendientes (para no pisar cambios).
- **Indicador de estado**: en la barra superior muestra «Sincronizado…», «Sin conexión», «N cambios por enviar»,
  «Sin conexión · N pendientes», «Sesión vencida» o, en consulta, «Catálogo actualizado…». Al tocarlo se
  sincroniza al instante.

---

## 7. Configuración del servidor (`server/.env`)

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3001` | Puerto HTTP. |
| `HOST` | `0.0.0.0` | `0.0.0.0` permite conexiones desde el móvil en la misma red. |
| `JWT_SECRET` | (cambiar) | Clave para firmar los tokens de administrador. Usa una cadena larga y aleatoria en producción. |
| `JWT_EXPIRES_IN` | `30d` | Vigencia del token. |
| `ADMIN_EMAIL` | `admin@inventra.local` | Correo del administrador inicial (solo al crear la base). |
| `ADMIN_PASSWORD` | `Admin123!` | Contraseña del administrador inicial (solo al crear la base). |
| `ADMIN_NAME` | `Administrador` | Nombre visible del administrador inicial. |
| `DB_PATH` | `./data/inventra.db` | Ruta de la base SQLite (relativa a `server/`). |
| `SEED_DEMO` | `true` | `true` carga 26 productos, 135 movimientos y 161 actividades de ejemplo la primera vez. Usa `false` en producción. |
| `CORS_ORIGIN` | `*` | Orígenes permitidos separados por coma (`*` permite cualquiera; útil para APK y desarrollo). |

### Rutas de la API

| Método y ruta | Auth | Uso |
| --- | --- | --- |
| `GET /api/health` | — | Estado, versión, `epoch`, `demoMode`, número de productos. |
| `GET /api/public/catalog` | — | Catálogo de solo lectura para modo consulta (productos activos + top de movimiento). |
| `POST /api/auth/login` | — | Inicio de sesión de administrador (limitado a 40 intentos cada 10 minutos por IP). |
| `GET /api/auth/me` | Token | Valida la sesión y devuelve el usuario. |
| `POST /api/auth/password` | Token | Cambia la contraseña (invalida los tokens anteriores). |
| `POST /api/sync` | Token | Envía cambios pendientes y devuelve novedades desde el cursor. |
| `GET /api/...` (resto) | — | `404` JSON para rutas de API desconocidas. |
| `GET /*` | — | Sirve la PWA desde `client/dist` con fallback a `index.html`. |

### Datos de demostración

La primera vez que arranca con `SEED_DEMO=true`, el servidor crea el administrador inicial y carga 26 productos de
ejemplo (alimentos, aseo, tecnología, herramientas, papelería, empaques) con 135 movimientos y sus actividades.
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

**Modelo de acceso:** hay un único rol administrador (las credenciales se configuran en el servidor) y el modo
consulta sin credenciales. El modo consulta no requiere autenticación, por lo que la API pública muestra el
catálogo activo a cualquiera que alcance el servidor: no lo publiques en internet sin protección adicional.

---

## 9. Limitaciones conocidas

- **Conflictos de stock**: se resuelven al sincronizar (el servidor rechaza el movimiento sin stock y la app avisa);
  no hay reservas de stock en tiempo real entre dispositivos.
- **Conflictos de metadatos de producto**: última edición gana por `updatedAt`; una edición concurrente más antigua
  puede sobrescribirse.
- **Consultas**: las actividades de administrador pendientes no bloquean la actualización del catálogo, pero sí
  los productos o movimientos pendientes; esos hay que sincronizarlos iniciando sesión como administrador.
- **Ingreso offline**: depende del hash de credencial guardado en el dispositivo; si nunca se inició sesión con
  conexión en ese dispositivo, no se podrá entrar sin red.
- **Moneda**: solo presentación; no hay conversión ni tasas de cambio.
- **Sin roles múltiples**: no hay usuarios administradores con permisos distintos ni auditoría por usuario más allá
  del correo registrado en cada actividad.
- **Android**: la app usa HTTP en claro hacia la red local; no se ha publicado en tiendas. Requiere al menos
  Android 6.0 (API 23).
- **Navegador**: la PWA requiere un navegador compatible con Service Worker e IndexedDB (Chrome/Edge recomendados).

---

## 10. Verificación realizada

Se probó el flujo completo con el navegador real (Chrome vía Playwright) contra el servidor local, sin errores de
consola: inicio de sesión, panel, filtros del inventario, creación/edición/archivado/reactivación de productos,
entradas/salidas/bajas con validaciones, historial y filtros, funcionamiento sin conexión con recarga desde la
caché del Service Worker, reconexión y sincronización automática, conflicto de stock entre dos dispositivos con
alerta y reversión local, cambio de contraseña, modo consulta (escritorio y móvil), manifiesto e iconos PWA,
instalabilidad y carga offline.

- **APK Android** (`release/inventra.apk`, 5,7 MB): compilado con `gradlew assembleDebug` (BUILD SUCCESSFUL, 85
  tareas), firma v1+v2 de depuración verificada con `apksigner`, manifiesto empaquetado revisado con `aapt2`
  (`com.inventra.app`, `minSdk 23`, `targetSdk 35`, permiso `INTERNET`, `usesCleartextTraffic`) y contenido web
  comparado byte a byte contra `client/dist` (index, manifest, service worker e iconos). No se pudo probar en un
  emulador o teléfono físico ni instalar la PWA con el diálogo de instalación de Chrome; el funcionamiento offline
  de la PWA sí se verificó desactivando la red en el navegador.
- **Servidor**: login, catálogo público y sincronización probados contra el servidor local; base demo de 26
  productos restaurada al terminar.

---

## 11. Pruebas automatizadas (opcional)

La carpeta `e2e/` incluye las pruebas de extremo a extremo usadas para validar la app con Chrome real
(`playwright-core`, sin descargar navegadores):

```powershell
# 1) Servidor en marcha en http://localhost:3001 con la base demo recién creada
# 2) Instalar la dependencia de las pruebas
cd e2e
npm install
# 3) Flujos completos (admin, inventario, movimientos, offline, conflictos, contraseña, modo consulta)
node full.mjs        # deja capturas en e2e/screens/
# 4) Manifiesto PWA, service worker, caché y carga sin red
node pwa.mjs
```

- `full.mjs` crea un producto de prueba (`E2E-001`), registra movimientos y alertas, cambia la contraseña y la
  restaura a `Admin123!`. Al terminar conviene reiniciar la base con `npm run reset-db -- --yes` (sección 7).
- Si Chrome no está en `C:/Program Files/Google/Chrome/Application/chrome.exe`, define `CHROME_PATH` con la ruta
  del ejecutable. La URL del servidor se puede cambiar con `INVENTRA_URL`.

---

## 12. Licencia y créditos

Uso interno de la empresa. Iconos de interfaz: [Lucide](https://lucide.dev) (licencia ISC). Tipografías
[Sora e Inter](https://fonts.google.com) (SIL Open Font License 1.1) autoalojadas en la app.
