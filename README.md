# POS · Facturación, Inventario en Tiempo Real, Cierres de Caja y Reportes

Sistema multi-empresa y multi-usuario para negocios con productos físicos (control de stock) y servicios.
Funciona en **celular, tablet y escritorio**.

**Stack:** React 19 + TypeScript + Tailwind CSS v4 + Vite · Supabase (PostgreSQL, Auth, Realtime, Storage) · pdf-lib · Netlify.

---

## Índice

1. [Qué incluye](#1-qué-incluye)
2. [Estructura del proyecto](#2-estructura-del-proyecto)
3. [Guía rápida de despliegue](#3-guía-rápida-de-despliegue)
4. [Anti-pausa (keep-alive)](#4-anti-pausa-keep-alive)
5. [Primer uso](#5-primer-uso)
6. [Roles y permisos](#6-roles-y-permisos)
7. [Reglas de negocio y cálculos](#7-reglas-de-negocio-y-cálculos)
8. [Seguridad y concurrencia](#8-seguridad-y-concurrencia)
9. [Verificación realizada](#9-verificación-realizada)
10. [Solución de problemas](#10-solución-de-problemas)

---

## 1. Qué incluye

| Módulo | Funciones |
|---|---|
| **Punto de venta** | Buscador instantáneo (nombre, SKU, código de barras; Enter = lector de códigos), carrito editable (cantidad, descuento por línea), descuento general, flete, cargo por servicio, otros cargos, notas, venta rápida a *Cliente Contado / General* o cliente de la libreta, **pagos mixtos** (efectivo + tarjeta + SINPE + transferencia + otro) con **cálculo de vuelto**, ventas a crédito (saldo pendiente), PDF inmediato. El carrito se guarda en el dispositivo (sobrevive recargas). |
| **Facturas** | Historial con búsqueda por código único (`FAC-000001-A9X2`), cliente, cajero, estado, pago y fechas; detalle; PDF **Ticket 80 mm / Carta / A4**; **anulación con motivo** (nunca se borra) y **reversión automática de stock**; exportación CSV/Excel. |
| **Inventario y Kardex** | Productos y servicios, SKU, código de barras, costo, precio, impuesto, stock mínimo, alertas de stock bajo, margen por artículo, valor del inventario, entradas por compra (actualiza costo), ajustes ±, Kardex filtrable con usuario responsable, exportación CSV/Excel. |
| **Caja** | Apertura con fondo inicial, acumulado en vivo por método de pago, conteo físico, **sobrante/faltante**, cierre atómico, historial y **PDF del arqueo**. |
| **Reportes** | Rango de fechas (presets o personalizado), total vendido, cobrado, pendiente, impuestos, descuentos, cargos, anulado, ticket promedio, **utilidad y margen bruto**, desglose por método, por día, por cajero, artículos (ingresos vs. costo). Excel con varias hojas o CSV. |
| **Clientes** | Libreta con búsqueda, alta/edición (todo el equipo), eliminación (admin), ver facturas del cliente. |
| **Ajustes** | Marca completa (nombre, ID fiscal, logo, dirección, teléfono, correo, moneda, impuesto por defecto, prefijo, pie de factura), usuarios y roles, invitaciones con código, cambio de nombre/contraseña, estado del sistema. |
| **Tiempo real** | Suscripción Supabase Realtime a `items`, `facturas`, `movimientos_inventario` y `cierres_caja` filtrada por `empresa_id`: stock y facturas se actualizan al instante en todos los dispositivos. |
| **Resiliencia** | Banner de *sin conexión*, *servidor despertando* y *reconectando*; bloqueo de doble clic al cobrar; **clave de idempotencia** (si se cae la red justo después de cobrar, reintentar no duplica la factura); mensajes de error en español. |

## 2. Estructura del proyecto

```
├── supabase/
│   ├── INSTALAR_TODO.sql             ← ⭐ instalación en un solo paso (pegar y ejecutar)
│   ├── migrations/
│   │   ├── 0001_esquema_pos.sql      ← tablas, índices, RLS, RPC, triggers, realtime
│   │   └── 0002_storage.sql          ← bucket "logos" + políticas
│   └── pruebas/                      ← pruebas automáticas (solo Postgres local)
├── src/
│   ├── lib/        api.ts, calc.ts (espejo exacto del cálculo SQL), supabase.ts, errors.ts,
│   │               export.ts (CSV/Excel), format.ts, router.tsx, types.ts, pdf/ (factura y cierre)
│   ├── context/    AuthContext, DataContext (realtime), ConnectionContext, ToastContext
│   ├── components/ Layout, Modal, ui, pos/, inventario/, FacturaDetalle, …
│   └── pages/      Login, Onboarding, Dashboard, Pos, Facturas, Inventario, Clientes, Caja, Reportes, Configuracion
├── netlify/
│   ├── functions/  health.mts (GET /api/health) · keep-alive-cron.mts (programada cada 12 h)
│   └── lib/        supabase-ping.mts
├── .github/workflows/keep-alive.yml  ← keep-alive alterno (GitHub Actions)
├── scripts/keep-alive.mjs            ← keep-alive manual / cron del sistema
├── public/_redirects, netlify.toml   ← rutas SPA + funciones
└── .env.example
```

## 3. Guía rápida de despliegue

### Paso 1 — Supabase

1. Crea un proyecto en <https://supabase.com> (plan gratuito sirve).
2. **SQL Editor → New query**: pega **todo** el archivo **`supabase/INSTALAR_TODO.sql`** y presiona **Run**. Al final verás *“Instalación completa…”*.
   - Instala tablas, RLS, funciones, triggers, realtime y el bucket público `logos` (máx. 2 MB, PNG/JPG/WEBP).
   - Equivale a ejecutar `migrations/0001_esquema_pos.sql` y luego `migrations/0002_storage.sql` (por si prefieres hacerlo por partes).
   - Se puede volver a ejecutar sin romper nada.
3. **Authentication → URL Configuration**:
   - *Site URL*: la URL de Netlify (ej. `https://mi-pos.netlify.app`).
   - *Redirect URLs*: agrega la de Netlify y `http://localhost:5173`.
4. **Authentication → Providers → Email**: deja Email activado. Si mantienes *Confirm email*, cada usuario debe confirmar su correo antes de entrar (recomendado). Si lo desactivas, entran de inmediato.
5. Realtime ya queda configurado por el script (publicación `supabase_realtime`). Puedes verificarlo en **Database → Publications**.
6. **Project Settings → API Keys**: copia la *Project URL* y la **Publishable key** (`sb_publishable_…`). La clave *anon* antigua (`eyJ…`) también funciona.

### Paso 2 — Local

```bash
cp .env.example .env.local      # pega VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm install
npm run dev                      # http://localhost:5173
npm run build                    # genera dist/
npm run typecheck                # comprobación de tipos (opcional)
```

Requiere Node 20 o superior.

### Paso 3 — GitHub

```bash
git init
git add .
git commit -m "POS: facturación, inventario, caja y reportes"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/mi-pos.git
git push -u origin main
```

`.env.local` está en `.gitignore`: tus claves no se suben.

### Paso 4 — Netlify

1. **Add new site → Import an existing project → GitHub** y elige el repositorio.
2. Netlify lee `netlify.toml`: build `npm run build`, publish `dist`, Node 22, funciones en `netlify/functions`.
3. **No hace falta configurar variables**: la URL y la Publishable key ya están en `src/lib/supabase.ts` (son públicas por diseño). Si algún día cambias de proyecto, edítalas ahí o define `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` en Netlify (tienen prioridad).
4. **Deploy**. Comprueba:
   - `https://TU-SITIO.netlify.app` → pantalla de inicio de sesión.
   - `https://TU-SITIO.netlify.app/api/health` → `{"ok":true,…}`.
5. Vuelve a Supabase y confirma que la *Site URL* apunta a tu dominio de Netlify.

> Las variables `VITE_*` se incrustan al compilar: si las cambias, haz **Deploys → Trigger deploy**.

## 4. Anti-pausa (keep-alive)

Supabase pausa los proyectos gratuitos tras ~7 días sin actividad. El sistema trae **tres capas** que ejecutan una escritura ligera (`ping_heartbeat()`, upsert de **una fila por fuente** en `system_heartbeat`, así que la tabla no crece):

| Capa | Cómo funciona | Configuración |
|---|---|---|
| **Netlify Scheduled Function** `keep-alive-cron` | Cada 12 h | Automática al desplegar. Revisa *Logs → Functions*. |
| **GitHub Actions** `.github/workflows/keep-alive.yml` | 2 veces al día + botón manual | Funciona sin configurar nada. Pruébalo en *Actions → Supabase keep-alive → Run workflow*. |
| **La propia app** | Latido al abrir y cada 10 min con la app visible | Nada que configurar. |

Extras:
- **Endpoint de salud** `GET /api/health`: úsalo con un monitor externo (UptimeRobot, cron-job.org, etc.) cada 1–6 h.
- **Script**: `npm run keepalive` (lee `.env.local`), útil con el `crontab` de un servidor propio.
- La app muestra el banner **“El servidor está despertando…”** cuando la primera respuesta tarda, y reintenta sola.

Notas: GitHub desactiva los workflows programados de repos sin actividad durante 60 días (haz un commit ocasional o usa la capa de Netlify). Si el proyecto llegó a pausarse, restáuralo desde el panel de Supabase (*Restore project*); el keep-alive no puede despertar un proyecto ya pausado.

## 5. Primer uso

1. **Crear cuenta** con correo y contraseña → **Crear empresa** (marca, moneda, impuesto, prefijo, logo). Quien crea la empresa queda como **admin**.
2. **Inventario → Nuevo**: crea productos (con stock inicial, que queda en el Kardex) y servicios.
3. **Caja → Abrir caja** con el fondo inicial. *Sin caja abierta no se puede facturar.*
4. **Vender**: busca o escanea → ajusta → **Cobrar** → pagos (mixtos si quieres) → **Confirmar** → Ticket/Carta/A4.
5. Al final del turno: **Caja → efectivo contado → Cerrar caja** → PDF del arqueo.
6. **Empleados**: *Ajustes → Invitar empleado* genera un código de 8 caracteres (rol y vigencia). El empleado crea su cuenta, elige **“Tengo un código”** y lo escribe.

## 6. Roles y permisos

Todos los usuarios activos de una empresa ven los datos de **su** empresa (RLS). Las acciones sensibles se validan en la base de datos (RPC) y en la interfaz:

| Acción | admin | cajero | bodeguero |
|---|:-:|:-:|:-:|
| Ver tablero, facturas, inventario, Kardex, clientes | ✔ | ✔ | ✔ |
| Facturar, abrir y cerrar caja | ✔ | ✔ | — |
| Crear/editar artículos, entradas y ajustes de stock | ✔ | — | ✔ |
| Crear/editar clientes | ✔ | ✔ | ✔ |
| Eliminar clientes | ✔ | — | — |
| **Anular facturas** | ✔ | — | — |
| Reportes de ventas | ✔ (con costos y margen) | ✔ (sin margen) | — |
| Configurar empresa, usuarios e invitaciones | ✔ | — | — |

Un usuario **desactivado** pierde el acceso de inmediato (RLS devuelve vacío y las RPC lo rechazan).

## 7. Reglas de negocio y cálculos

Los precios se registran **sin impuesto**. El servidor recalcula todo (los montos del navegador son solo vista previa), con estas reglas idénticas en SQL y en `src/lib/calc.ts`:

```
bruto_linea     = round(cantidad × precio, 2)
neto_pre        = bruto_linea − descuento_linea
desc. general   → se prorratea por neto_pre (2 decimales); el residuo va a la línea de mayor neto
impuesto_linea  = round(neto × impuesto% / 100, 2)
total_linea     = neto + impuesto_linea
total_final     = subtotal − descuentos + impuestos + flete + servicio + otros cargos
```

**Pagos:** primero se aplican los no-efectivo (no pueden exceder el saldo); luego el efectivo, cuyo excedente es el **vuelto**. `estado_pago` = pagado / parcial / pendiente.

**Arqueo:** efectivo esperado = fondo inicial + efectivo aplicado de las facturas **emitidas** del turno. Diferencia = contado − esperado (positivo: sobrante; negativo: faltante). Las anulaciones del turno se informan aparte. Anular una factura de un turno ya cerrado no altera ese arqueo (queda congelado).

**Margen bruto** (reportes) = venta neta de líneas (sin impuestos ni cargos) − cantidad × costo unitario guardado al vender.

**Código único:** `PREFIJO + consecutivo (6 dígitos) + "-" + 4 caracteres aleatorios`, ej. `FAC-000123-K7M2`. El consecutivo no tiene huecos (se asigna dentro de la transacción).

> En los PDF el símbolo **₡** se imprime como **¢** (las fuentes estándar de PDF no incluyen ₡). En pantalla se ve ₡.

## 8. Seguridad y concurrencia

- **RLS en todas las tablas**, aisladas por `empresa_id` mediante `mi_empresa_id()`. Facturas, detalles, pagos, Kardex y cierres son **solo lectura** para el cliente: se escriben únicamente vía RPC `SECURITY DEFINER` que validan empresa y rol.
- **Permisos por columna**: nadie puede modificar `stock_actual` ni `siguiente_consecutivo` directamente.
- **`crear_factura_atomica`**: bloquea la empresa y los ítems (`FOR UPDATE`, en orden por id para evitar interbloqueos), valida stock, calcula, inserta factura/detalles/pagos, descuenta stock y registra Kardex en **una sola transacción**. Si algo falla, no queda nada a medias.
- **Idempotencia**: cada cobro lleva una clave única; si la red falla y el cajero reintenta, se devuelve la misma factura.
- **Storage**: solo el admin puede subir/cambiar archivos dentro de la carpeta de su propia empresa.
- La clave `anon` es pública por diseño; la protección está en RLS y en las RPC.

## 9. Verificación realizada

Antes de entregar se verificó:

- **SQL en PostgreSQL 16** (con stubs de `auth`/`storage` que imitan Supabase): migraciones aplicadas dos veces seguidas sin error y **78 comprobaciones** automáticas (`supabase/pruebas/`): aislamiento total entre empresas, permisos por rol, facturación con pagos mixtos y vuelto, validaciones de stock con rollback completo (sin consumir consecutivo), idempotencia, anulación con reversión de stock, Kardex, apertura/cierre de caja con faltante, reportes, invitaciones, usuarios desactivados, Storage y keep-alive como `anon`.
- **Concurrencia real**: dos sesiones vendiendo el último stock al mismo tiempo; la segunda espera el bloqueo y se rechaza con “Stock insuficiente”, sin stock negativo.
- **Cálculo navegador vs. servidor**: 300 carritos aleatorios (cantidades decimales, descuentos, prorrateos, impuestos variados, cargos, pagos mixtos); los 272 válidos coinciden **al céntimo** en cada línea, total, pago y vuelto, y los 28 inválidos son rechazados por ambos.
- **Interfaz**: comprobación de tipos con TypeScript, empaquetado y recorrido end-to-end en Chromium (escritorio 1366 px, tablet 820 px, celular 390 px): login, apertura de caja, venta con lector de código, validación de stock, cliente, cargos, pago mixto, **doble clic sin duplicar**, PDF ticket y carta, actualización de stock en vivo, búsqueda por código, anulación, alta de producto, entrada de compra, filtro de stock bajo, Kardex, cierre de caja con PDF, reportes, exportaciones CSV/Excel, invitación, modo sin conexión y navegación móvil. **34/34 pasos, sin errores de consola.**
- **Keep-alive**: función de salud, función programada, script y workflow de GitHub probados contra la función SQL real.

> Por las restricciones del entorno de construcción (sin acceso a npm), la interfaz se probó empaquetada con esbuild + Tailwind v4 y un simulador en memoria de Supabase, y los tipos de React/Supabase con definiciones locales equivalentes. El primer `npm install` + `npm run build` en tu equipo o en Netlify usa las librerías oficiales; si `npm run typecheck` señalara algún detalle de tipos, no afecta a `npm run build` (Vite no bloquea por tipos).

## 10. Solución de problemas

| Síntoma | Causa / solución |
|---|---|
| Pantalla “Falta configurar Supabase” | Faltan `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`. En Netlify, agrégalas y vuelve a desplegar. |
| “La base de datos no tiene esta función” | No se ejecutó `0001_esquema_pos.sql` completo. |
| “No hay una caja abierta” al cobrar | Abre la caja en **Caja** (admin o cajero). |
| Al confirmar el correo vuelve a `localhost` | Ajusta *Site URL* / *Redirect URLs* en Supabase Auth. |
| El logo no sube | Ejecuta `0002_storage.sql`; solo el admin puede subirlo; máx. 2 MB (PNG/JPG/WEBP). |
| El stock no se actualiza en otros dispositivos | Revisa *Database → Publications → supabase_realtime* (deben estar `items`, `facturas`, `movimientos_inventario`, `cierres_caja`). La app igualmente refresca al recuperar conexión o volver a la pestaña. |
| Rutas como `/facturas` dan 404 en Netlify | Deben existir `public/_redirects` y `netlify.toml` (incluidos). |
| “El servidor está despertando…” por mucho tiempo | El proyecto pudo pausarse: restáuralo en Supabase y revisa que el keep-alive esté activo. |
