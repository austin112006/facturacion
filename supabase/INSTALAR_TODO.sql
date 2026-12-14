-- =====================================================================
--  INSTALACIÓN COMPLETA EN UN SOLO PASO
--  Supabase → SQL Editor → New query → pega TODO este archivo → Run
--  (equivale a ejecutar 0001_esquema_pos.sql y luego 0002_storage.sql)
--  Se puede volver a ejecutar sin problema.
-- =====================================================================

-- =====================================================================
--  POS / ERP multi-empresa — Esquema completo para Supabase (PostgreSQL)
--  Ejecutar UNA vez en: Supabase Dashboard → SQL Editor → New query
--  Orden: 0001_esquema_pos.sql  →  0002_storage.sql
-- =====================================================================
--  Contenido:
--   1. Extensiones
--   2. Tablas, restricciones e índices
--   3. Funciones auxiliares de seguridad (empresa / rol del usuario)
--   4. Triggers
--   5. RPC atómicas (empresa, usuarios, facturación, inventario, caja,
--      reportes, keep-alive)
--   6. Row Level Security (RLS) + permisos (GRANT/REVOKE)
--   7. Publicación Realtime
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EXTENSIONES
-- ---------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- 2. TABLAS
-- ---------------------------------------------------------------------

-- 2.1 Empresas -----------------------------------------------------------
create table if not exists public.empresas (
  id                     uuid primary key default gen_random_uuid(),
  nombre                 text not null check (length(trim(nombre)) > 0),
  identificacion_fiscal  text,
  logo_url               text,
  direccion              text,
  telefono               text,
  correo                 text,
  moneda_simbolo         text not null default '₡' check (length(moneda_simbolo) between 1 and 5),
  impuesto_defecto_pct   numeric(5,2) not null default 13 check (impuesto_defecto_pct between 0 and 100),
  prefijo_factura        text not null default 'FAC-' check (length(prefijo_factura) <= 10),
  siguiente_consecutivo  bigint not null default 1 check (siguiente_consecutivo > 0),
  pie_pagina_factura     text,
  created_at             timestamptz not null default now()
);

-- 2.2 Perfiles de usuario (1 usuario = 1 empresa) -----------------------
create table if not exists public.perfiles_usuarios (
  id               uuid primary key references auth.users(id) on delete cascade,
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  nombre_completo  text not null check (length(trim(nombre_completo)) > 0),
  correo           text,
  rol              text not null check (rol in ('admin','cajero','bodeguero')),
  activo           boolean not null default true,
  created_at       timestamptz not null default now()
);
create index if not exists idx_perfiles_empresa on public.perfiles_usuarios(empresa_id);

-- ---------------------------------------------------------------------
-- 3. FUNCIONES AUXILIARES DE SEGURIDAD
--    (se definen antes del resto de tablas porque se usan como DEFAULT)
-- ---------------------------------------------------------------------

-- Empresa del usuario autenticado (null si no tiene perfil o está inactivo)
create or replace function public.mi_empresa_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select p.empresa_id
  from public.perfiles_usuarios p
  where p.id = auth.uid() and p.activo
$$;

-- Rol del usuario autenticado (null si no tiene perfil o está inactivo)
create or replace function public.mi_rol()
returns text
language sql stable security definer
set search_path = public
as $$
  select p.rol
  from public.perfiles_usuarios p
  where p.id = auth.uid() and p.activo
$$;

-- Valida sesión, perfil activo y (opcionalmente) rol. Devuelve el perfil.
create or replace function public._requerir_perfil(p_roles text[] default null)
returns public.perfiles_usuarios
language plpgsql stable security definer
set search_path = public
as $$
declare
  v public.perfiles_usuarios;
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Sesión no válida. Inicia sesión nuevamente.';
  end if;

  select * into v from public.perfiles_usuarios where id = auth.uid();
  if not found then
    raise exception using errcode = 'P0001', message = 'Tu usuario no pertenece a ninguna empresa.';
  end if;
  if not v.activo then
    raise exception using errcode = 'P0001', message = 'Tu usuario está desactivado. Contacta al administrador de la empresa.';
  end if;
  if p_roles is not null and not (v.rol = any(p_roles)) then
    raise exception using errcode = '42501',
      message = format('No tienes permiso para esta acción. Rol requerido: %s.', array_to_string(p_roles, ' o '));
  end if;
  return v;
end;
$$;

-- Código aleatorio legible (sin caracteres ambiguos 0/O, 1/I/L)
create or replace function public._codigo_aleatorio(p_largo int)
returns text
language plpgsql volatile
set search_path = public
as $$
declare
  v_alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_res text := '';
  i int;
begin
  -- gen_random_uuid() usa un generador criptográficamente seguro (PG13+)
  v_bytes := decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex');
  for i in 0 .. least(p_largo, 32) - 1 loop
    v_res := v_res || substr(v_alfabeto, (get_byte(v_bytes, i) % length(v_alfabeto)) + 1, 1);
  end loop;
  return v_res;
end;
$$;

-- 2.3 Ítems (productos físicos y servicios) -----------------------------
create table if not exists public.items (
  id                   uuid primary key default gen_random_uuid(),
  empresa_id           uuid not null default public.mi_empresa_id() references public.empresas(id) on delete cascade,
  codigo_sku           text,
  codigo_barras        text,
  nombre               text not null check (length(trim(nombre)) > 0),
  descripcion          text,
  tipo                 text not null default 'producto' check (tipo in ('producto','servicio')),
  precio_venta         numeric(14,2) not null default 0 check (precio_venta >= 0),
  costo_unitario       numeric(14,2) not null default 0 check (costo_unitario >= 0),
  impuesto_porcentaje  numeric(5,2) not null default 13 check (impuesto_porcentaje between 0 and 100),
  controla_stock       boolean not null default true,
  stock_actual         numeric(14,3) not null default 0 check (stock_actual >= 0),
  stock_minimo         numeric(14,3) not null default 0 check (stock_minimo >= 0),
  activo               boolean not null default true,
  created_at           timestamptz not null default now()
);
create unique index if not exists uq_items_sku on public.items(empresa_id, lower(codigo_sku))
  where codigo_sku is not null and codigo_sku <> '';
create unique index if not exists uq_items_barras on public.items(empresa_id, codigo_barras)
  where codigo_barras is not null and codigo_barras <> '';
create index if not exists idx_items_empresa_nombre on public.items(empresa_id, nombre);

-- 2.4 Clientes ------------------------------------------------------------
create table if not exists public.clientes (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null default public.mi_empresa_id() references public.empresas(id) on delete cascade,
  nombre          text not null check (length(trim(nombre)) > 0),
  identificacion  text,
  telefono        text,
  correo          text,
  direccion       text,
  created_at      timestamptz not null default now()
);
create unique index if not exists uq_clientes_identificacion on public.clientes(empresa_id, identificacion)
  where identificacion is not null and identificacion <> '';
create index if not exists idx_clientes_empresa_nombre on public.clientes(empresa_id, nombre);

-- 2.5 Cierres de caja (arqueos) -------------------------------------------
create table if not exists public.cierres_caja (
  id                                  uuid primary key default gen_random_uuid(),
  empresa_id                          uuid not null references public.empresas(id) on delete cascade,
  usuario_apertura_id                 uuid references auth.users(id) on delete set null,
  usuario_apertura_nombre_snapshot    text not null,
  usuario_cierre_id                   uuid references auth.users(id) on delete set null,
  usuario_cierre_nombre_snapshot      text,
  fecha_apertura                      timestamptz not null default now(),
  fecha_cierre                        timestamptz,
  monto_inicial_efectivo              numeric(14,2) not null default 0 check (monto_inicial_efectivo >= 0),
  total_efectivo_sistema              numeric(14,2) not null default 0,
  total_tarjeta_sistema               numeric(14,2) not null default 0,
  total_transferencia_sistema         numeric(14,2) not null default 0,
  total_sinpe_sistema                 numeric(14,2) not null default 0,
  total_otro_sistema                  numeric(14,2) not null default 0,
  total_ventas_brutas                 numeric(14,2) not null default 0,
  total_anulaciones                   numeric(14,2) not null default 0,
  efectivo_contado_fisico             numeric(14,2),
  diferencia_efectivo                 numeric(14,2),
  observaciones                       text,
  estado                              text not null default 'abierto' check (estado in ('abierto','cerrado'))
);
-- Solo una caja abierta por empresa a la vez
create unique index if not exists uq_caja_abierta_por_empresa on public.cierres_caja(empresa_id) where estado = 'abierto';
create index if not exists idx_cierres_empresa_fecha on public.cierres_caja(empresa_id, fecha_apertura desc);

-- 2.6 Facturas -------------------------------------------------------------
create table if not exists public.facturas (
  id                            uuid primary key default gen_random_uuid(),
  empresa_id                    uuid not null references public.empresas(id) on delete cascade,
  consecutivo                   bigint not null,
  codigo_unico                  text not null,
  cierre_id                     uuid references public.cierres_caja(id) on delete set null,
  cliente_id                    uuid references public.clientes(id) on delete set null,
  cliente_nombre_snapshot       text not null default 'Cliente Contado / General',
  cajero_id                     uuid references auth.users(id) on delete set null,
  cajero_nombre_snapshot        text not null,
  estado                        text not null default 'emitida' check (estado in ('emitida','anulada')),
  subtotal                      numeric(14,2) not null default 0,
  descuento_total               numeric(14,2) not null default 0,
  impuestos_total               numeric(14,2) not null default 0,
  cargo_flete                   numeric(14,2) not null default 0 check (cargo_flete >= 0),
  cargo_servicio                numeric(14,2) not null default 0 check (cargo_servicio >= 0),
  otros_cargos_label            text,
  otros_cargos_monto            numeric(14,2) not null default 0 check (otros_cargos_monto >= 0),
  total_final                   numeric(14,2) not null default 0,
  monto_pagado                  numeric(14,2) not null default 0,
  vuelto_total                  numeric(14,2) not null default 0,
  estado_pago                   text not null default 'pagado' check (estado_pago in ('pagado','parcial','pendiente')),
  notas                         text,
  clave_idempotencia            text,
  empresa_snapshot              jsonb not null default '{}'::jsonb,
  motivo_anulacion              text,
  anulada_por                   uuid references auth.users(id) on delete set null,
  anulada_por_nombre_snapshot   text,
  anulada_at                    timestamptz,
  created_at                    timestamptz not null default now(),
  constraint uq_facturas_codigo unique (empresa_id, codigo_unico),
  constraint uq_facturas_consecutivo unique (empresa_id, consecutivo)
);
create unique index if not exists uq_facturas_idempotencia on public.facturas(empresa_id, clave_idempotencia)
  where clave_idempotencia is not null;
create index if not exists idx_facturas_empresa_fecha on public.facturas(empresa_id, created_at desc);
create index if not exists idx_facturas_cliente on public.facturas(empresa_id, cliente_id);
create index if not exists idx_facturas_cierre on public.facturas(cierre_id);

-- Índices trigram (búsquedas rápidas con ILIKE '%texto%'), en el esquema donde esté pg_trgm
do $$
declare
  v_esquema text;
begin
  select n.nspname into v_esquema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';
  if v_esquema is null then
    raise notice 'pg_trgm no disponible: se omiten índices trigram (las búsquedas funcionan igual).';
    return;
  end if;
  execute format('create index if not exists idx_items_nombre_trgm on public.items using gin (nombre %I.gin_trgm_ops)', v_esquema);
  execute format('create index if not exists idx_clientes_nombre_trgm on public.clientes using gin (nombre %I.gin_trgm_ops)', v_esquema);
  execute format('create index if not exists idx_facturas_codigo_trgm on public.facturas using gin (codigo_unico %I.gin_trgm_ops)', v_esquema);
  execute format('create index if not exists idx_facturas_cliente_trgm on public.facturas using gin (cliente_nombre_snapshot %I.gin_trgm_ops)', v_esquema);
end $$;

-- 2.7 Detalle de facturas -------------------------------------------------
create table if not exists public.factura_detalles (
  id                            uuid primary key default gen_random_uuid(),
  factura_id                    uuid not null references public.facturas(id) on delete cascade,
  empresa_id                    uuid not null references public.empresas(id) on delete cascade,
  item_id                       uuid references public.items(id) on delete set null,
  codigo_snapshot               text,
  nombre_snapshot               text not null,
  tipo_snapshot                 text not null check (tipo_snapshot in ('producto','servicio')),
  controla_stock_snapshot       boolean not null default false,
  cantidad                      numeric(14,3) not null check (cantidad > 0),
  precio_unitario_snapshot      numeric(14,2) not null check (precio_unitario_snapshot >= 0),
  costo_unitario_snapshot       numeric(14,2) not null default 0,
  descuento_linea               numeric(14,2) not null default 0 check (descuento_linea >= 0),
  impuesto_porcentaje_snapshot  numeric(5,2) not null default 0,
  impuesto_linea                numeric(14,2) not null default 0,
  total_linea                   numeric(14,2) not null default 0,
  orden                         int not null default 0
);
create index if not exists idx_detalles_factura on public.factura_detalles(factura_id);
create index if not exists idx_detalles_empresa_item on public.factura_detalles(empresa_id, item_id);

-- 2.8 Pagos de facturas (mixtos) --------------------------------------------
create table if not exists public.factura_pagos (
  id              uuid primary key default gen_random_uuid(),
  factura_id      uuid not null references public.facturas(id) on delete cascade,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  metodo          text not null check (metodo in ('efectivo','tarjeta','transferencia','sinpe','otro')),
  monto_aplicado  numeric(14,2) not null check (monto_aplicado >= 0),
  monto_recibido  numeric(14,2) not null check (monto_recibido >= 0),
  vuelto          numeric(14,2) not null default 0 check (vuelto >= 0),
  referencia      text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_pagos_factura on public.factura_pagos(factura_id);
create index if not exists idx_pagos_empresa_fecha on public.factura_pagos(empresa_id, created_at desc);

-- 2.9 Movimientos de inventario (Kardex) ------------------------------------
create table if not exists public.movimientos_inventario (
  id                        uuid primary key default gen_random_uuid(),
  empresa_id                uuid not null references public.empresas(id) on delete cascade,
  item_id                   uuid not null references public.items(id) on delete cascade,
  usuario_id                uuid references auth.users(id) on delete set null,
  usuario_nombre_snapshot   text not null,
  tipo                      text not null check (tipo in ('entrada_compra','salida_venta','ajuste_positivo','ajuste_negativo','anulacion_venta')),
  cantidad                  numeric(14,3) not null check (cantidad <> 0),
  stock_anterior            numeric(14,3) not null,
  stock_nuevo               numeric(14,3) not null,
  referencia_texto          text,
  motivo                    text,
  created_at                timestamptz not null default now()
);
create index if not exists idx_mov_empresa_fecha on public.movimientos_inventario(empresa_id, created_at desc);
create index if not exists idx_mov_item_fecha on public.movimientos_inventario(item_id, created_at desc);

-- 2.10 Invitaciones para unir empleados a la empresa ------------------------
create table if not exists public.invitaciones_empresa (
  id                   uuid primary key default gen_random_uuid(),
  empresa_id           uuid not null references public.empresas(id) on delete cascade,
  codigo               text not null unique,
  rol                  text not null check (rol in ('admin','cajero','bodeguero')),
  creada_por           uuid references auth.users(id) on delete set null,
  creada_por_nombre    text,
  usada_por            uuid references auth.users(id) on delete set null,
  usada_por_nombre     text,
  usada_at             timestamptz,
  expira_at            timestamptz not null default (now() + interval '7 days'),
  created_at           timestamptz not null default now()
);
create index if not exists idx_invitaciones_empresa on public.invitaciones_empresa(empresa_id, created_at desc);

-- 2.11 Latido del sistema (keep-alive / monitoreo) --------------------------
create table if not exists public.system_heartbeat (
  id            bigint generated always as identity primary key,
  source        text not null unique,
  last_ping_at  timestamptz not null default now(),
  ping_count    bigint not null default 1
);

-- ---------------------------------------------------------------------
-- 4. TRIGGERS
-- ---------------------------------------------------------------------

-- 4.1 Normaliza ítems: los servicios nunca controlan stock; recorta textos.
create or replace function public._tg_items_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.nombre := trim(new.nombre);
  new.codigo_sku := nullif(trim(coalesce(new.codigo_sku, '')), '');
  new.codigo_barras := nullif(trim(coalesce(new.codigo_barras, '')), '');
  if new.tipo = 'servicio' then
    new.controla_stock := false;
    if tg_op = 'INSERT' then
      new.stock_actual := 0;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists tg_items_normalizar on public.items;
create trigger tg_items_normalizar
  before insert or update on public.items
  for each row execute function public._tg_items_normalizar();

-- 4.2 Stock inicial: si un producto se crea con stock > 0 se registra en Kardex.
create or replace function public._tg_items_stock_inicial()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_nombre text;
begin
  if new.controla_stock and new.stock_actual > 0 then
    select nombre_completo into v_nombre from public.perfiles_usuarios where id = auth.uid();
    insert into public.movimientos_inventario
      (empresa_id, item_id, usuario_id, usuario_nombre_snapshot, tipo, cantidad,
       stock_anterior, stock_nuevo, referencia_texto, motivo)
    values
      (new.empresa_id, new.id, auth.uid(), coalesce(v_nombre, 'Sistema'), 'ajuste_positivo', new.stock_actual,
       0, new.stock_actual, 'Alta de producto', 'Stock inicial');
  end if;
  return new;
end;
$$;

drop trigger if exists tg_items_stock_inicial on public.items;
create trigger tg_items_stock_inicial
  after insert on public.items
  for each row execute function public._tg_items_stock_inicial();

-- 4.3 Normaliza clientes
create or replace function public._tg_clientes_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.nombre := trim(new.nombre);
  new.identificacion := nullif(trim(coalesce(new.identificacion, '')), '');
  return new;
end;
$$;

drop trigger if exists tg_clientes_normalizar on public.clientes;
create trigger tg_clientes_normalizar
  before insert or update on public.clientes
  for each row execute function public._tg_clientes_normalizar();

-- ---------------------------------------------------------------------
-- 5. RPC ATÓMICAS
-- ---------------------------------------------------------------------

-- 5.1 Crear empresa + perfil administrador del usuario actual -----------
create or replace function public.crear_empresa(
  p_nombre                 text,
  p_nombre_completo        text,
  p_identificacion_fiscal  text default null,
  p_direccion              text default null,
  p_telefono               text default null,
  p_correo                 text default null,
  p_moneda_simbolo         text default '₡',
  p_impuesto_defecto_pct   numeric default 13,
  p_prefijo_factura        text default 'FAC-',
  p_pie_pagina_factura     text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_empresa public.empresas;
  v_correo text;
begin
  if v_uid is null then
    raise exception using errcode = '28000', message = 'Sesión no válida. Inicia sesión nuevamente.';
  end if;
  if exists (select 1 from public.perfiles_usuarios where id = v_uid) then
    raise exception using errcode = 'P0001', message = 'Tu usuario ya pertenece a una empresa.';
  end if;
  if coalesce(trim(p_nombre), '') = '' then
    raise exception using errcode = 'P0001', message = 'El nombre de la empresa es obligatorio.';
  end if;
  if coalesce(trim(p_nombre_completo), '') = '' then
    raise exception using errcode = 'P0001', message = 'Tu nombre completo es obligatorio.';
  end if;

  insert into public.empresas
    (nombre, identificacion_fiscal, direccion, telefono, correo, moneda_simbolo,
     impuesto_defecto_pct, prefijo_factura, pie_pagina_factura)
  values
    (trim(p_nombre), nullif(trim(p_identificacion_fiscal), ''), nullif(trim(p_direccion), ''),
     nullif(trim(p_telefono), ''), nullif(trim(p_correo), ''),
     coalesce(nullif(trim(p_moneda_simbolo), ''), '₡'),
     coalesce(p_impuesto_defecto_pct, 13),
     coalesce(p_prefijo_factura, 'FAC-'),
     nullif(trim(p_pie_pagina_factura), ''))
  returning * into v_empresa;

  select email into v_correo from auth.users where id = v_uid;

  insert into public.perfiles_usuarios (id, empresa_id, nombre_completo, correo, rol, activo)
  values (v_uid, v_empresa.id, trim(p_nombre_completo), v_correo, 'admin', true);

  return to_jsonb(v_empresa);
end;
$$;

-- 5.2 Crear invitación para empleados (solo admin) ------------------------
create or replace function public.crear_invitacion(p_rol text, p_dias_vigencia int default 7)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_inv public.invitaciones_empresa;
  v_intentos int := 0;
begin
  v_perfil := public._requerir_perfil(array['admin']);
  if p_rol not in ('admin','cajero','bodeguero') then
    raise exception using errcode = 'P0001', message = 'Rol inválido. Usa admin, cajero o bodeguero.';
  end if;
  if coalesce(p_dias_vigencia, 0) < 1 or p_dias_vigencia > 90 then
    raise exception using errcode = 'P0001', message = 'La vigencia debe estar entre 1 y 90 días.';
  end if;

  loop
    begin
      insert into public.invitaciones_empresa (empresa_id, codigo, rol, creada_por, creada_por_nombre, expira_at)
      values (v_perfil.empresa_id, public._codigo_aleatorio(8), p_rol, v_perfil.id, v_perfil.nombre_completo,
              now() + make_interval(days => p_dias_vigencia))
      returning * into v_inv;
      exit;
    exception when unique_violation then
      v_intentos := v_intentos + 1;
      if v_intentos > 5 then raise; end if;
    end;
  end loop;

  return to_jsonb(v_inv);
end;
$$;

-- 5.3 Revocar invitación no usada (solo admin) -----------------------------
create or replace function public.revocar_invitacion(p_invitacion_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
begin
  v_perfil := public._requerir_perfil(array['admin']);
  delete from public.invitaciones_empresa
  where id = p_invitacion_id and empresa_id = v_perfil.empresa_id and usada_por is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'La invitación no existe o ya fue utilizada.';
  end if;
end;
$$;

-- 5.4 Unirse a una empresa con código de invitación ------------------------
create or replace function public.unirse_a_empresa(p_codigo text, p_nombre_completo text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invitaciones_empresa;
  v_perfil public.perfiles_usuarios;
  v_correo text;
begin
  if v_uid is null then
    raise exception using errcode = '28000', message = 'Sesión no válida. Inicia sesión nuevamente.';
  end if;
  if exists (select 1 from public.perfiles_usuarios where id = v_uid) then
    raise exception using errcode = 'P0001', message = 'Tu usuario ya pertenece a una empresa.';
  end if;
  if coalesce(trim(p_nombre_completo), '') = '' then
    raise exception using errcode = 'P0001', message = 'Tu nombre completo es obligatorio.';
  end if;

  select * into v_inv from public.invitaciones_empresa
  where codigo = upper(trim(p_codigo))
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'El código de invitación no es válido.';
  end if;
  if v_inv.usada_por is not null then
    raise exception using errcode = 'P0001', message = 'Este código de invitación ya fue utilizado.';
  end if;
  if v_inv.expira_at < now() then
    raise exception using errcode = 'P0001', message = 'Este código de invitación expiró. Pide uno nuevo al administrador.';
  end if;

  select email into v_correo from auth.users where id = v_uid;

  insert into public.perfiles_usuarios (id, empresa_id, nombre_completo, correo, rol, activo)
  values (v_uid, v_inv.empresa_id, trim(p_nombre_completo), v_correo, v_inv.rol, true)
  returning * into v_perfil;

  update public.invitaciones_empresa
  set usada_por = v_uid, usada_por_nombre = v_perfil.nombre_completo, usada_at = now()
  where id = v_inv.id;

  return to_jsonb(v_perfil);
end;
$$;

-- 5.5 Gestionar usuario de la empresa (solo admin) -------------------------
create or replace function public.actualizar_usuario_empresa(p_usuario_id uuid, p_rol text, p_activo boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_admin public.perfiles_usuarios;
  v_obj public.perfiles_usuarios;
begin
  v_admin := public._requerir_perfil(array['admin']);
  if p_rol not in ('admin','cajero','bodeguero') then
    raise exception using errcode = 'P0001', message = 'Rol inválido.';
  end if;
  if p_usuario_id = v_admin.id and (p_rol <> 'admin' or not p_activo) then
    raise exception using errcode = 'P0001', message = 'No puedes quitarte el rol de administrador ni desactivarte a ti mismo.';
  end if;

  update public.perfiles_usuarios
  set rol = p_rol, activo = p_activo
  where id = p_usuario_id and empresa_id = v_admin.empresa_id
  returning * into v_obj;

  if not found then
    raise exception using errcode = 'P0001', message = 'El usuario no pertenece a tu empresa.';
  end if;
  return to_jsonb(v_obj);
end;
$$;

-- 5.6 Cambiar mi nombre ----------------------------------------------------
create or replace function public.actualizar_mi_nombre(p_nombre_completo text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v public.perfiles_usuarios;
begin
  v := public._requerir_perfil(null);
  if coalesce(trim(p_nombre_completo), '') = '' then
    raise exception using errcode = 'P0001', message = 'El nombre no puede quedar vacío.';
  end if;
  update public.perfiles_usuarios set nombre_completo = trim(p_nombre_completo)
  where id = v.id returning * into v;
  return to_jsonb(v);
end;
$$;

-- 5.7 CREAR FACTURA ATÓMICA -------------------------------------------------
--  p_items: [{ "item_id": uuid, "cantidad": number, "descuento_linea": number }]
--  p_pagos: [{ "metodo": "efectivo|tarjeta|transferencia|sinpe|otro",
--              "monto_recibido": number, "referencia": text }]
--  Reglas de cálculo (precios SIN impuesto):
--   bruto_linea      = round(cantidad * precio_venta, 2)
--   neto_pre         = bruto_linea - descuento_linea
--   desc. general    = se prorratea según neto_pre (redondeo a 2 decimales);
--                      el residuo de redondeo se asigna a la línea de mayor neto_pre
--   neto_linea       = neto_pre - prorrateo
--   impuesto_linea   = round(neto_linea * impuesto% / 100, 2)
--   total_linea      = neto_linea + impuesto_linea
--   total_final      = subtotal - descuento_total + impuestos + flete + servicio + otros
--  Pagos: primero se aplican los no-efectivo (no pueden exceder el saldo);
--         luego el efectivo; el excedente en efectivo es vuelto.
--  p_clave_idempotencia: identificador generado por el cliente para cada cobro.
--         Si la red falla después de guardar y el cajero reintenta, se devuelve
--         la factura ya creada en lugar de duplicarla.
create or replace function public.crear_factura_atomica(
  p_items                jsonb,
  p_pagos                jsonb default '[]'::jsonb,
  p_cliente_id           uuid default null,
  p_cliente_nombre       text default null,
  p_descuento_general    numeric default 0,
  p_cargo_flete          numeric default 0,
  p_cargo_servicio       numeric default 0,
  p_otros_cargos_label   text default null,
  p_otros_cargos_monto   numeric default 0,
  p_notas                text default null,
  p_clave_idempotencia   text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil          public.perfiles_usuarios;
  v_empresa         public.empresas;
  v_cierre_id       uuid;
  v_cliente_nombre  text;
  v_factura         public.facturas;
  v_item            public.items;
  r                 record;
  v_elem            jsonb;
  v_idx             int;
  v_cant            numeric;
  v_desc            numeric;
  v_bruto           numeric;
  v_neto_pre        numeric;
  v_sum_neto_pre    numeric := 0;
  v_max_neto_pre    numeric := -1;
  v_idx_max         int := 0;
  v_dg              numeric := round(coalesce(p_descuento_general, 0), 2);
  v_flete           numeric := round(coalesce(p_cargo_flete, 0), 2);
  v_servicio        numeric := round(coalesce(p_cargo_servicio, 0), 2);
  v_otros           numeric := round(coalesce(p_otros_cargos_monto, 0), 2);
  v_share           numeric;
  v_asignado        numeric := 0;
  v_neto            numeric;
  v_imp             numeric;
  v_subtotal        numeric := 0;
  v_desc_total      numeric := 0;
  v_imp_total       numeric := 0;
  v_total           numeric;
  v_restante        numeric;
  v_recibido        numeric;
  v_aplicado        numeric;
  v_vuelto          numeric;
  v_pagado          numeric := 0;
  v_vuelto_total    numeric := 0;
  v_metodo          text;
  v_stock_ant       numeric;
  v_stock_new       numeric;
  v_consecutivo     bigint;
  v_codigo          text;
  v_estado_pago     text;
begin
  v_perfil := public._requerir_perfil(array['admin','cajero']);

  -- Validaciones de entrada --------------------------------------------
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0001', message = 'La factura debe tener al menos un artículo.';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception using errcode = 'P0001', message = 'La factura no puede tener más de 500 líneas.';
  end if;
  if p_pagos is null then p_pagos := '[]'::jsonb; end if;
  if jsonb_typeof(p_pagos) <> 'array' then
    raise exception using errcode = 'P0001', message = 'El formato de pagos no es válido.';
  end if;
  if v_dg < 0 or v_flete < 0 or v_servicio < 0 or v_otros < 0 then
    raise exception using errcode = 'P0001', message = 'Descuentos y cargos no pueden ser negativos.';
  end if;

  for v_elem in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_elem->>'item_id', '') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception using errcode = 'P0001', message = 'Hay una línea con un artículo inválido.';
    end if;
    if coalesce((v_elem->>'cantidad')::numeric, 0) <= 0 then
      raise exception using errcode = 'P0001', message = 'Todas las cantidades deben ser mayores que cero.';
    end if;
    if coalesce((v_elem->>'descuento_linea')::numeric, 0) < 0 then
      raise exception using errcode = 'P0001', message = 'Los descuentos por línea no pueden ser negativos.';
    end if;
  end loop;

  -- Caja abierta obligatoria ----------------------------------------------
  select id into v_cierre_id from public.cierres_caja
  where empresa_id = v_perfil.empresa_id and estado = 'abierto';
  if v_cierre_id is null then
    raise exception using errcode = 'P0001', message = 'No hay una caja abierta. Abre la caja antes de facturar.';
  end if;

  -- Cliente -------------------------------------------------------------------
  if p_cliente_id is not null then
    select nombre into v_cliente_nombre from public.clientes
    where id = p_cliente_id and empresa_id = v_perfil.empresa_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'El cliente seleccionado no existe en tu empresa.';
    end if;
  else
    v_cliente_nombre := coalesce(nullif(trim(p_cliente_nombre), ''), 'Cliente Contado / General');
  end if;

  -- Bloqueo de la empresa: serializa la emisión por empresa (consecutivo sin huecos)
  perform 1 from public.empresas where id = v_perfil.empresa_id for update;

  -- Idempotencia: si este cobro ya se registró, devolver la factura existente
  if nullif(trim(p_clave_idempotencia), '') is not null then
    select * into v_factura from public.facturas
    where empresa_id = v_perfil.empresa_id and clave_idempotencia = trim(p_clave_idempotencia);
    if found then
      return to_jsonb(v_factura) || jsonb_build_object('reintento', true);
    end if;
  end if;

  -- Consecutivo seguro
  update public.empresas
  set siguiente_consecutivo = siguiente_consecutivo + 1
  where id = v_perfil.empresa_id
  returning * into v_empresa;
  v_consecutivo := v_empresa.siguiente_consecutivo - 1;
  v_codigo := v_empresa.prefijo_factura || lpad(v_consecutivo::text, 6, '0') || '-' || public._codigo_aleatorio(4);

  -- Bloqueo de ítems (orden por id para evitar interbloqueos) + stock ----------
  for r in
    select (e->>'item_id')::uuid as item_id, sum((e->>'cantidad')::numeric) as cant
    from jsonb_array_elements(p_items) e
    group by 1
    order by 1
  loop
    select * into v_item from public.items
    where id = r.item_id and empresa_id = v_perfil.empresa_id
    for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'Uno de los artículos no existe en tu empresa.';
    end if;
    if not v_item.activo then
      raise exception using errcode = 'P0001', message = format('El artículo "%s" está inactivo.', v_item.nombre);
    end if;
    if v_item.tipo = 'producto' and v_item.controla_stock and v_item.stock_actual < r.cant then
      raise exception using errcode = 'P0001',
        message = format('Stock insuficiente para "%s": disponible %s, solicitado %s.',
                         v_item.nombre, trim_scale(v_item.stock_actual), trim_scale(r.cant));
    end if;
  end loop;

  -- Primera pasada: neto previo y línea de mayor neto (para residuo de prorrateo)
  for v_elem, v_idx in
    select e.value, e.ordinality::int from jsonb_array_elements(p_items) with ordinality e
  loop
    select * into v_item from public.items where id = (v_elem->>'item_id')::uuid;
    v_cant := (v_elem->>'cantidad')::numeric;
    v_desc := round(coalesce((v_elem->>'descuento_linea')::numeric, 0), 2);
    v_bruto := round(v_cant * v_item.precio_venta, 2);
    if v_desc > v_bruto then
      raise exception using errcode = 'P0001',
        message = format('El descuento de "%s" no puede ser mayor que el importe de la línea.', v_item.nombre);
    end if;
    v_neto_pre := v_bruto - v_desc;
    v_sum_neto_pre := v_sum_neto_pre + v_neto_pre;
    if v_neto_pre > v_max_neto_pre then
      v_max_neto_pre := v_neto_pre;
      v_idx_max := v_idx;
    end if;
  end loop;

  if v_dg > v_sum_neto_pre then
    raise exception using errcode = 'P0001', message = 'El descuento general no puede ser mayor que el subtotal con descuentos.';
  end if;

  -- Cabecera (totales se completan al final de la transacción)
  insert into public.facturas
    (empresa_id, consecutivo, codigo_unico, cierre_id, cliente_id, cliente_nombre_snapshot,
     cajero_id, cajero_nombre_snapshot, estado, cargo_flete, cargo_servicio,
     otros_cargos_label, otros_cargos_monto, notas, clave_idempotencia, empresa_snapshot)
  values
    (v_perfil.empresa_id, v_consecutivo, v_codigo, v_cierre_id, p_cliente_id, v_cliente_nombre,
     v_perfil.id, v_perfil.nombre_completo, 'emitida', v_flete, v_servicio,
     case when v_otros > 0 then coalesce(nullif(trim(p_otros_cargos_label), ''), 'Otros cargos') else nullif(trim(p_otros_cargos_label), '') end,
     v_otros, nullif(trim(p_notas), ''), left(nullif(trim(p_clave_idempotencia), ''), 80),
     jsonb_build_object(
       'nombre', v_empresa.nombre,
       'identificacion_fiscal', v_empresa.identificacion_fiscal,
       'logo_url', v_empresa.logo_url,
       'direccion', v_empresa.direccion,
       'telefono', v_empresa.telefono,
       'correo', v_empresa.correo,
       'moneda_simbolo', v_empresa.moneda_simbolo,
       'pie_pagina_factura', v_empresa.pie_pagina_factura))
  returning * into v_factura;

  -- Segunda pasada: detalle, impuestos, stock y Kardex --------------------------
  for v_elem, v_idx in
    select e.value, e.ordinality::int from jsonb_array_elements(p_items) with ordinality e
  loop
    select * into v_item from public.items where id = (v_elem->>'item_id')::uuid;
    v_cant := (v_elem->>'cantidad')::numeric;
    v_desc := round(coalesce((v_elem->>'descuento_linea')::numeric, 0), 2);
    v_bruto := round(v_cant * v_item.precio_venta, 2);
    v_neto_pre := v_bruto - v_desc;

    if v_dg = 0 or v_sum_neto_pre = 0 or v_idx = v_idx_max then
      v_share := 0;
    else
      v_share := round(v_dg * v_neto_pre / v_sum_neto_pre, 2);
    end if;
    v_asignado := v_asignado + v_share;

    -- La línea de mayor neto recibe el residuo; se calcula al final, así que aquí
    -- se reserva y se corrige después del ciclo.
    v_neto := v_neto_pre - v_share;
    v_imp := round(v_neto * v_item.impuesto_porcentaje / 100, 2);

    insert into public.factura_detalles
      (factura_id, empresa_id, item_id, codigo_snapshot, nombre_snapshot, tipo_snapshot,
       controla_stock_snapshot, cantidad, precio_unitario_snapshot, costo_unitario_snapshot,
       descuento_linea, impuesto_porcentaje_snapshot, impuesto_linea, total_linea, orden)
    values
      (v_factura.id, v_perfil.empresa_id, v_item.id, coalesce(v_item.codigo_sku, v_item.codigo_barras),
       v_item.nombre, v_item.tipo, (v_item.tipo = 'producto' and v_item.controla_stock),
       v_cant, v_item.precio_venta, v_item.costo_unitario,
       v_desc + v_share, v_item.impuesto_porcentaje, v_imp, v_neto + v_imp, v_idx);

    if v_item.tipo = 'producto' and v_item.controla_stock then
      update public.items
      set stock_actual = stock_actual - v_cant
      where id = v_item.id
      returning stock_actual + v_cant, stock_actual into v_stock_ant, v_stock_new;

      insert into public.movimientos_inventario
        (empresa_id, item_id, usuario_id, usuario_nombre_snapshot, tipo, cantidad,
         stock_anterior, stock_nuevo, referencia_texto, motivo)
      values
        (v_perfil.empresa_id, v_item.id, v_perfil.id, v_perfil.nombre_completo, 'salida_venta', -v_cant,
         v_stock_ant, v_stock_new, v_codigo, 'Venta');
    end if;
  end loop;

  -- Residuo del descuento general a la línea de mayor neto -----------------------
  if v_dg > 0 and v_sum_neto_pre > 0 then
    v_share := v_dg - v_asignado;
    update public.factura_detalles d
    set descuento_linea = d.descuento_linea + v_share,
        impuesto_linea  = round((round(d.cantidad * d.precio_unitario_snapshot, 2) - d.descuento_linea - v_share)
                                * d.impuesto_porcentaje_snapshot / 100, 2),
        total_linea     = (round(d.cantidad * d.precio_unitario_snapshot, 2) - d.descuento_linea - v_share)
                          + round((round(d.cantidad * d.precio_unitario_snapshot, 2) - d.descuento_linea - v_share)
                                  * d.impuesto_porcentaje_snapshot / 100, 2)
    where d.factura_id = v_factura.id and d.orden = v_idx_max;
  end if;

  -- Totales -------------------------------------------------------------------------
  select coalesce(sum(round(cantidad * precio_unitario_snapshot, 2)), 0),
         coalesce(sum(descuento_linea), 0),
         coalesce(sum(impuesto_linea), 0)
  into v_subtotal, v_desc_total, v_imp_total
  from public.factura_detalles where factura_id = v_factura.id;

  v_total := v_subtotal - v_desc_total + v_imp_total + v_flete + v_servicio + v_otros;
  v_restante := v_total;

  -- Pagos: primero no-efectivo, luego efectivo ------------------------------------------
  for v_elem in
    select e.value from jsonb_array_elements(p_pagos) with ordinality e
    order by (e.value->>'metodo' = 'efectivo'), e.ordinality
  loop
    v_metodo := coalesce(v_elem->>'metodo', '');
    if v_metodo not in ('efectivo','tarjeta','transferencia','sinpe','otro') then
      raise exception using errcode = 'P0001', message = format('Método de pago inválido: "%s".', v_metodo);
    end if;
    v_recibido := round(coalesce((v_elem->>'monto_recibido')::numeric, 0), 2);
    if v_recibido <= 0 then
      raise exception using errcode = 'P0001', message = 'Cada pago debe tener un monto mayor que cero.';
    end if;

    if v_metodo = 'efectivo' then
      v_aplicado := least(v_recibido, greatest(v_restante, 0));
      v_vuelto := v_recibido - v_aplicado;
    else
      if v_recibido > v_restante then
        raise exception using errcode = 'P0001',
          message = format('El pago por %s (%s) excede el saldo pendiente (%s). Solo el efectivo puede generar vuelto.',
                           v_metodo, v_recibido, greatest(v_restante, 0));
      end if;
      v_aplicado := v_recibido;
      v_vuelto := 0;
    end if;

    v_restante := v_restante - v_aplicado;
    v_pagado := v_pagado + v_aplicado;
    v_vuelto_total := v_vuelto_total + v_vuelto;

    insert into public.factura_pagos
      (factura_id, empresa_id, metodo, monto_aplicado, monto_recibido, vuelto, referencia)
    values
      (v_factura.id, v_perfil.empresa_id, v_metodo, v_aplicado, v_recibido, v_vuelto,
       nullif(trim(v_elem->>'referencia'), ''));
  end loop;

  v_estado_pago := case
    when v_pagado >= v_total then 'pagado'
    when v_pagado > 0 then 'parcial'
    else 'pendiente'
  end;

  update public.facturas
  set subtotal = v_subtotal,
      descuento_total = v_desc_total,
      impuestos_total = v_imp_total,
      total_final = v_total,
      monto_pagado = v_pagado,
      vuelto_total = v_vuelto_total,
      estado_pago = v_estado_pago
  where id = v_factura.id
  returning * into v_factura;

  return to_jsonb(v_factura);
end;
$$;

-- 5.8 ANULAR FACTURA (con reversión de stock) ---------------------------------
create or replace function public.anular_factura_atomica(p_factura_id uuid, p_motivo text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil   public.perfiles_usuarios;
  v_factura  public.facturas;
  r          record;
  v_ant      numeric;
  v_new      numeric;
begin
  v_perfil := public._requerir_perfil(array['admin']);

  if length(coalesce(trim(p_motivo), '')) < 3 then
    raise exception using errcode = 'P0001', message = 'Debes indicar el motivo de la anulación (mínimo 3 caracteres).';
  end if;

  select * into v_factura from public.facturas
  where id = p_factura_id and empresa_id = v_perfil.empresa_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'La factura no existe en tu empresa.';
  end if;
  if v_factura.estado = 'anulada' then
    raise exception using errcode = 'P0001', message = 'La factura ya estaba anulada.';
  end if;

  -- Bloquear ítems a reponer en orden de id
  perform 1 from public.items i
  where i.id in (select d.item_id from public.factura_detalles d
                 where d.factura_id = v_factura.id and d.controla_stock_snapshot and d.item_id is not null)
  order by i.id
  for update;

  for r in
    select d.item_id, d.cantidad
    from public.factura_detalles d
    where d.factura_id = v_factura.id and d.controla_stock_snapshot and d.item_id is not null
    order by d.orden
  loop
    update public.items
    set stock_actual = stock_actual + r.cantidad
    where id = r.item_id
    returning stock_actual - r.cantidad, stock_actual into v_ant, v_new;

    if found then
      insert into public.movimientos_inventario
        (empresa_id, item_id, usuario_id, usuario_nombre_snapshot, tipo, cantidad,
         stock_anterior, stock_nuevo, referencia_texto, motivo)
      values
        (v_perfil.empresa_id, r.item_id, v_perfil.id, v_perfil.nombre_completo, 'anulacion_venta', r.cantidad,
         v_ant, v_new, v_factura.codigo_unico, 'Anulación: ' || trim(p_motivo));
    end if;
  end loop;

  update public.facturas
  set estado = 'anulada',
      motivo_anulacion = trim(p_motivo),
      anulada_por = v_perfil.id,
      anulada_por_nombre_snapshot = v_perfil.nombre_completo,
      anulada_at = now()
  where id = v_factura.id
  returning * into v_factura;

  return to_jsonb(v_factura);
end;
$$;

-- 5.9 MOVIMIENTO MANUAL DE INVENTARIO -------------------------------------------
--  p_tipo: entrada_compra | ajuste_positivo | ajuste_negativo
--  p_cantidad: siempre positiva (el signo lo determina el tipo)
create or replace function public.registrar_movimiento_inventario(
  p_item_id         uuid,
  p_tipo            text,
  p_cantidad        numeric,
  p_motivo          text,
  p_referencia      text default null,
  p_costo_unitario  numeric default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_item   public.items;
  v_delta  numeric;
  v_mov    public.movimientos_inventario;
begin
  v_perfil := public._requerir_perfil(array['admin','bodeguero']);

  if p_tipo not in ('entrada_compra','ajuste_positivo','ajuste_negativo') then
    raise exception using errcode = 'P0001', message = 'Tipo de movimiento inválido. Usa entrada_compra, ajuste_positivo o ajuste_negativo.';
  end if;
  if coalesce(p_cantidad, 0) <= 0 then
    raise exception using errcode = 'P0001', message = 'La cantidad debe ser mayor que cero.';
  end if;
  if length(coalesce(trim(p_motivo), '')) < 3 then
    raise exception using errcode = 'P0001', message = 'El motivo es obligatorio (mínimo 3 caracteres).';
  end if;
  if p_costo_unitario is not null and p_costo_unitario < 0 then
    raise exception using errcode = 'P0001', message = 'El costo unitario no puede ser negativo.';
  end if;

  select * into v_item from public.items
  where id = p_item_id and empresa_id = v_perfil.empresa_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'El artículo no existe en tu empresa.';
  end if;
  if v_item.tipo <> 'producto' or not v_item.controla_stock then
    raise exception using errcode = 'P0001', message = format('"%s" no controla inventario.', v_item.nombre);
  end if;

  v_delta := case when p_tipo = 'ajuste_negativo' then -p_cantidad else p_cantidad end;

  if v_item.stock_actual + v_delta < 0 then
    raise exception using errcode = 'P0001',
      message = format('El ajuste deja el stock de "%s" en negativo (disponible %s).', v_item.nombre, trim_scale(v_item.stock_actual));
  end if;

  update public.items
  set stock_actual = stock_actual + v_delta,
      costo_unitario = case when p_tipo = 'entrada_compra' and p_costo_unitario is not null
                            then round(p_costo_unitario, 2) else costo_unitario end
  where id = v_item.id;

  insert into public.movimientos_inventario
    (empresa_id, item_id, usuario_id, usuario_nombre_snapshot, tipo, cantidad,
     stock_anterior, stock_nuevo, referencia_texto, motivo)
  values
    (v_perfil.empresa_id, v_item.id, v_perfil.id, v_perfil.nombre_completo, p_tipo, v_delta,
     v_item.stock_actual, v_item.stock_actual + v_delta, nullif(trim(p_referencia), ''), trim(p_motivo))
  returning * into v_mov;

  return to_jsonb(v_mov);
end;
$$;

-- 5.10 CAJA: apertura ----------------------------------------------------------
create or replace function public.abrir_caja(p_monto_inicial_efectivo numeric)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_caja   public.cierres_caja;
begin
  v_perfil := public._requerir_perfil(array['admin','cajero']);
  if coalesce(p_monto_inicial_efectivo, -1) < 0 then
    raise exception using errcode = 'P0001', message = 'El fondo inicial debe ser cero o mayor.';
  end if;

  begin
    insert into public.cierres_caja
      (empresa_id, usuario_apertura_id, usuario_apertura_nombre_snapshot, monto_inicial_efectivo, estado)
    values
      (v_perfil.empresa_id, v_perfil.id, v_perfil.nombre_completo, round(p_monto_inicial_efectivo, 2), 'abierto')
    returning * into v_caja;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'Ya hay una caja abierta en esta empresa. Ciérrala antes de abrir otra.';
  end;

  return to_jsonb(v_caja);
end;
$$;

-- 5.11 CAJA: totales del turno (uso interno y vista previa) --------------------------
create or replace function public._totales_caja(p_cierre_id uuid)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with pagos as (
    select p.metodo, sum(p.monto_aplicado) as total
    from public.factura_pagos p
    join public.facturas f on f.id = p.factura_id
    where f.cierre_id = p_cierre_id and f.estado = 'emitida'
    group by p.metodo
  ),
  fact as (
    select
      coalesce(sum(total_final) filter (where estado = 'emitida'), 0) as ventas,
      coalesce(sum(total_final) filter (where estado = 'anulada'), 0) as anuladas,
      count(*) filter (where estado = 'emitida') as n_emitidas,
      count(*) filter (where estado = 'anulada') as n_anuladas,
      coalesce(sum(total_final - monto_pagado) filter (where estado = 'emitida' and estado_pago <> 'pagado'), 0) as pendiente
    from public.facturas
    where cierre_id = p_cierre_id
  )
  select jsonb_build_object(
    'total_efectivo_sistema',      coalesce((select total from pagos where metodo = 'efectivo'), 0),
    'total_tarjeta_sistema',       coalesce((select total from pagos where metodo = 'tarjeta'), 0),
    'total_transferencia_sistema', coalesce((select total from pagos where metodo = 'transferencia'), 0),
    'total_sinpe_sistema',         coalesce((select total from pagos where metodo = 'sinpe'), 0),
    'total_otro_sistema',          coalesce((select total from pagos where metodo = 'otro'), 0),
    'total_ventas_brutas',         (select ventas from fact),
    'total_anulaciones',           (select anuladas from fact),
    'cantidad_facturas',           (select n_emitidas from fact),
    'cantidad_anuladas',           (select n_anuladas from fact),
    'saldo_pendiente_cobro',       (select pendiente from fact)
  );
$$;

create or replace function public.resumen_caja(p_cierre_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_caja   public.cierres_caja;
  v_tot    jsonb;
begin
  v_perfil := public._requerir_perfil(null);
  select * into v_caja from public.cierres_caja where id = p_cierre_id and empresa_id = v_perfil.empresa_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'La caja no existe en tu empresa.';
  end if;
  if v_caja.estado = 'cerrado' then
    v_tot := public._totales_caja(p_cierre_id);
    return to_jsonb(v_caja) || jsonb_build_object(
      'cantidad_facturas', v_tot->'cantidad_facturas',
      'cantidad_anuladas', v_tot->'cantidad_anuladas',
      'saldo_pendiente_cobro', v_tot->'saldo_pendiente_cobro',
      'efectivo_esperado', v_caja.monto_inicial_efectivo + v_caja.total_efectivo_sistema);
  end if;
  v_tot := public._totales_caja(p_cierre_id);
  return to_jsonb(v_caja) || v_tot || jsonb_build_object(
    'efectivo_esperado', v_caja.monto_inicial_efectivo + (v_tot->>'total_efectivo_sistema')::numeric);
end;
$$;

-- 5.12 CAJA: cierre atómico ------------------------------------------------------
create or replace function public.cerrar_caja_atomica(
  p_cierre_id                uuid,
  p_efectivo_contado_fisico  numeric,
  p_observaciones            text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_caja   public.cierres_caja;
  v_tot    jsonb;
  v_esperado numeric;
begin
  v_perfil := public._requerir_perfil(array['admin','cajero']);

  if coalesce(p_efectivo_contado_fisico, -1) < 0 then
    raise exception using errcode = 'P0001', message = 'Debes indicar el efectivo contado físicamente (cero o mayor).';
  end if;

  select * into v_caja from public.cierres_caja
  where id = p_cierre_id and empresa_id = v_perfil.empresa_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'La caja no existe en tu empresa.';
  end if;
  if v_caja.estado <> 'abierto' then
    raise exception using errcode = 'P0001', message = 'Esta caja ya fue cerrada.';
  end if;

  -- Esperar a que terminen facturas en curso de este turno:
  -- crear_factura_atomica bloquea la fila de la empresa durante toda su transacción.
  perform 1 from public.empresas where id = v_perfil.empresa_id for update;

  v_tot := public._totales_caja(p_cierre_id);
  v_esperado := v_caja.monto_inicial_efectivo + (v_tot->>'total_efectivo_sistema')::numeric;

  update public.cierres_caja
  set usuario_cierre_id = v_perfil.id,
      usuario_cierre_nombre_snapshot = v_perfil.nombre_completo,
      fecha_cierre = now(),
      total_efectivo_sistema = (v_tot->>'total_efectivo_sistema')::numeric,
      total_tarjeta_sistema = (v_tot->>'total_tarjeta_sistema')::numeric,
      total_transferencia_sistema = (v_tot->>'total_transferencia_sistema')::numeric,
      total_sinpe_sistema = (v_tot->>'total_sinpe_sistema')::numeric,
      total_otro_sistema = (v_tot->>'total_otro_sistema')::numeric,
      total_ventas_brutas = (v_tot->>'total_ventas_brutas')::numeric,
      total_anulaciones = (v_tot->>'total_anulaciones')::numeric,
      efectivo_contado_fisico = round(p_efectivo_contado_fisico, 2),
      diferencia_efectivo = round(p_efectivo_contado_fisico, 2) - v_esperado,
      observaciones = nullif(trim(p_observaciones), ''),
      estado = 'cerrado'
  where id = v_caja.id
  returning * into v_caja;

  return to_jsonb(v_caja) || jsonb_build_object(
    'efectivo_esperado', v_esperado,
    'cantidad_facturas', v_tot->'cantidad_facturas',
    'cantidad_anuladas', v_tot->'cantidad_anuladas',
    'saldo_pendiente_cobro', v_tot->'saldo_pendiente_cobro');
end;
$$;

-- 5.13 REPORTE DE VENTAS POR RANGO ----------------------------------------------
create or replace function public.reporte_ventas(
  p_desde  timestamptz,
  p_hasta  timestamptz,
  p_tz     text default 'America/Costa_Rica'
)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_tz text;
  v_res jsonb;
begin
  v_perfil := public._requerir_perfil(array['admin','cajero']);
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception using errcode = 'P0001', message = 'Rango de fechas inválido.';
  end if;
  if p_hasta - p_desde > interval '400 days' then
    raise exception using errcode = 'P0001', message = 'El rango máximo del reporte es de 400 días.';
  end if;
  v_tz := case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;

  with f as (
    select * from public.facturas
    where empresa_id = v_perfil.empresa_id and created_at >= p_desde and created_at < p_hasta
  ),
  fe as (select * from f where estado = 'emitida'),
  det as (
    select d.*
    from public.factura_detalles d
    join fe on fe.id = d.factura_id
  ),
  costos as (
    select
      coalesce(sum(d.total_linea - d.impuesto_linea), 0) as venta_neta,
      coalesce(sum(round(d.cantidad * d.costo_unitario_snapshot, 2)), 0) as costo
    from det d
  )
  select jsonb_build_object(
    'resumen', jsonb_build_object(
      'cantidad_facturas', (select count(*) from fe),
      'cantidad_anuladas', (select count(*) from f where estado = 'anulada'),
      'subtotal',          (select coalesce(sum(subtotal), 0) from fe),
      'descuentos',        (select coalesce(sum(descuento_total), 0) from fe),
      'impuestos',         (select coalesce(sum(impuestos_total), 0) from fe),
      'cargos',            (select coalesce(sum(cargo_flete + cargo_servicio + otros_cargos_monto), 0) from fe),
      'total_vendido',     (select coalesce(sum(total_final), 0) from fe),
      'total_anulado',     (select coalesce(sum(total_final), 0) from f where estado = 'anulada'),
      'total_cobrado',     (select coalesce(sum(monto_pagado), 0) from fe),
      'pendiente_cobro',   (select coalesce(sum(total_final - monto_pagado), 0) from fe where estado_pago <> 'pagado'),
      'venta_neta_items',  (select venta_neta from costos),
      'costo_total',       (select costo from costos),
      'utilidad_bruta',    (select venta_neta - costo from costos),
      'margen_pct',        (select case when venta_neta > 0 then round((venta_neta - costo) * 100 / venta_neta, 2) else 0 end from costos),
      'ticket_promedio',   (select case when count(*) > 0 then round(sum(total_final) / count(*), 2) else 0 end from fe)
    ),
    'por_metodo', coalesce((
      select jsonb_agg(jsonb_build_object('metodo', metodo, 'total', total, 'cantidad', cantidad) order by total desc)
      from (
        select p.metodo, sum(p.monto_aplicado) as total, count(*) as cantidad
        from public.factura_pagos p join fe on fe.id = p.factura_id
        group by p.metodo
      ) x), '[]'::jsonb),
    'por_dia', coalesce((
      select jsonb_agg(jsonb_build_object('dia', dia, 'facturas', n, 'total', total) order by dia)
      from (
        select to_char((created_at at time zone v_tz)::date, 'YYYY-MM-DD') as dia, count(*) as n, sum(total_final) as total
        from fe group by 1
      ) x), '[]'::jsonb),
    'por_cajero', coalesce((
      select jsonb_agg(jsonb_build_object('cajero', cajero_nombre_snapshot, 'facturas', n, 'total', total) order by total desc)
      from (
        select cajero_nombre_snapshot, count(*) as n, sum(total_final) as total
        from fe group by 1
      ) x), '[]'::jsonb),
    'top_items', coalesce((
      select jsonb_agg(row_to_json(x)::jsonb order by x.venta_neta desc)
      from (
        select
          d.item_id,
          max(d.nombre_snapshot) as nombre,
          max(d.codigo_snapshot) as codigo,
          max(d.tipo_snapshot) as tipo,
          sum(d.cantidad) as cantidad,
          sum(d.total_linea - d.impuesto_linea) as venta_neta,
          sum(round(d.cantidad * d.costo_unitario_snapshot, 2)) as costo,
          sum(d.total_linea - d.impuesto_linea) - sum(round(d.cantidad * d.costo_unitario_snapshot, 2)) as utilidad
        from det d
        group by d.item_id, d.nombre_snapshot
        order by venta_neta desc
        limit 50
      ) x), '[]'::jsonb)
  ) into v_res;

  return v_res;
end;
$$;

-- 5.14 RESUMEN PARA EL TABLERO -----------------------------------------------------
create or replace function public.resumen_dashboard(p_tz text default 'America/Costa_Rica')
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles_usuarios;
  v_tz text;
  v_inicio timestamptz;
begin
  v_perfil := public._requerir_perfil(null);
  v_tz := case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
  v_inicio := (date_trunc('day', now() at time zone v_tz)) at time zone v_tz;

  return jsonb_build_object(
    'ventas_hoy', (select coalesce(sum(total_final), 0) from public.facturas
                   where empresa_id = v_perfil.empresa_id and estado = 'emitida' and created_at >= v_inicio),
    'facturas_hoy', (select count(*) from public.facturas
                     where empresa_id = v_perfil.empresa_id and estado = 'emitida' and created_at >= v_inicio),
    'anuladas_hoy', (select count(*) from public.facturas
                     where empresa_id = v_perfil.empresa_id and estado = 'anulada' and anulada_at >= v_inicio),
    'items_stock_bajo', (select count(*) from public.items
                         where empresa_id = v_perfil.empresa_id and activo and controla_stock
                           and stock_actual <= stock_minimo),
    'caja_abierta', (select to_jsonb(c) from public.cierres_caja c
                     where c.empresa_id = v_perfil.empresa_id and c.estado = 'abierto')
  );
end;
$$;

-- 5.15 KEEP-ALIVE / LATIDO ----------------------------------------------------------
--  Operación ligera de escritura que evita la pausa por inactividad del plan gratuito.
--  Una fila por "source": la tabla no crece.
create or replace function public.ping_heartbeat(p_source text default 'app')
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_source text;
  v_row public.system_heartbeat;
begin
  v_source := lower(coalesce(p_source, 'app'));
  if v_source !~ '^[a-z0-9_-]{1,40}$' then
    v_source := 'externo';
  end if;

  insert into public.system_heartbeat (source, last_ping_at, ping_count)
  values (v_source, now(), 1)
  on conflict (source) do update
    set last_ping_at = now(),
        ping_count = public.system_heartbeat.ping_count + 1
  returning * into v_row;

  return jsonb_build_object('ok', true, 'source', v_row.source, 'last_ping_at', v_row.last_ping_at,
                            'ping_count', v_row.ping_count);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY Y PERMISOS
-- ---------------------------------------------------------------------
alter table public.empresas               enable row level security;
alter table public.perfiles_usuarios      enable row level security;
alter table public.items                  enable row level security;
alter table public.movimientos_inventario enable row level security;
alter table public.clientes               enable row level security;
alter table public.facturas               enable row level security;
alter table public.factura_detalles       enable row level security;
alter table public.factura_pagos          enable row level security;
alter table public.cierres_caja           enable row level security;
alter table public.invitaciones_empresa   enable row level security;
alter table public.system_heartbeat       enable row level security;

-- Limpieza de políticas previas (permite re-ejecutar el script)
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in
      ('empresas','perfiles_usuarios','items','movimientos_inventario','clientes','facturas',
       'factura_detalles','factura_pagos','cierres_caja','invitaciones_empresa','system_heartbeat')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- empresas
create policy empresas_select on public.empresas for select to authenticated
  using (id = (select public.mi_empresa_id()));
create policy empresas_update_admin on public.empresas for update to authenticated
  using (id = (select public.mi_empresa_id()) and (select public.mi_rol()) = 'admin')
  with check (id = (select public.mi_empresa_id()) and (select public.mi_rol()) = 'admin');

-- perfiles_usuarios (ver compañeros de la misma empresa y el propio perfil)
create policy perfiles_select on public.perfiles_usuarios for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()) or id = (select auth.uid()));

-- items
create policy items_select on public.items for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));
create policy items_insert on public.items for insert to authenticated
  with check (empresa_id = (select public.mi_empresa_id()) and (select public.mi_rol()) in ('admin','bodeguero'));
create policy items_update on public.items for update to authenticated
  using (empresa_id = (select public.mi_empresa_id()) and (select public.mi_rol()) in ('admin','bodeguero'))
  with check (empresa_id = (select public.mi_empresa_id()) and (select public.mi_rol()) in ('admin','bodeguero'));

-- movimientos (solo lectura; escritura vía RPC)
create policy movimientos_select on public.movimientos_inventario for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));

-- clientes (todo el equipo puede crear/editar; solo admin elimina)
create policy clientes_select on public.clientes for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));
create policy clientes_insert on public.clientes for insert to authenticated
  with check (empresa_id = (select public.mi_empresa_id()));
create policy clientes_update on public.clientes for update to authenticated
  using (empresa_id = (select public.mi_empresa_id()))
  with check (empresa_id = (select public.mi_empresa_id()));
create policy clientes_delete_admin on public.clientes for delete to authenticated
  using (empresa_id = (select public.mi_empresa_id()) and (select public.mi_rol()) = 'admin');

-- facturas, detalles, pagos, cierres (solo lectura; escritura vía RPC)
create policy facturas_select on public.facturas for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));
create policy detalles_select on public.factura_detalles for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));
create policy pagos_select on public.factura_pagos for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));
create policy cierres_select on public.cierres_caja for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()));

-- invitaciones (solo admin las ve)
create policy invitaciones_select_admin on public.invitaciones_empresa for select to authenticated
  using (empresa_id = (select public.mi_empresa_id()) and (select public.mi_rol()) = 'admin');

-- system_heartbeat: sin políticas → solo accesible vía ping_heartbeat()

-- Permisos de tabla (defensa en profundidad además de RLS) ---------------------
revoke all on public.empresas, public.perfiles_usuarios, public.items, public.movimientos_inventario,
              public.clientes, public.facturas, public.factura_detalles, public.factura_pagos,
              public.cierres_caja, public.invitaciones_empresa, public.system_heartbeat
  from anon, authenticated;

grant select on public.empresas, public.perfiles_usuarios, public.items, public.movimientos_inventario,
                public.clientes, public.facturas, public.factura_detalles, public.factura_pagos,
                public.cierres_caja, public.invitaciones_empresa
  to authenticated;

-- Empresas: solo columnas de configuración (nunca el consecutivo)
grant update (nombre, identificacion_fiscal, logo_url, direccion, telefono, correo, moneda_simbolo,
              impuesto_defecto_pct, prefijo_factura, pie_pagina_factura)
  on public.empresas to authenticated;

-- Ítems: el stock solo cambia por RPC (excepto el stock inicial al crear)
grant insert (empresa_id, codigo_sku, codigo_barras, nombre, descripcion, tipo, precio_venta, costo_unitario,
              impuesto_porcentaje, controla_stock, stock_actual, stock_minimo, activo)
  on public.items to authenticated;
grant update (codigo_sku, codigo_barras, nombre, descripcion, tipo, precio_venta, costo_unitario,
              impuesto_porcentaje, controla_stock, stock_minimo, activo)
  on public.items to authenticated;

grant insert (empresa_id, nombre, identificacion, telefono, correo, direccion) on public.clientes to authenticated;
grant update (nombre, identificacion, telefono, correo, direccion) on public.clientes to authenticated;
grant delete on public.clientes to authenticated;

-- Funciones de este sistema: nadie ejecuta por defecto; se otorga explícitamente abajo.
-- (Solo afecta a las funciones creadas por este script, no a otras que existan en "public".)
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as firma
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'mi_empresa_id','mi_rol','_requerir_perfil','_codigo_aleatorio','_tg_items_normalizar','_tg_items_stock_inicial',
      '_tg_clientes_normalizar','crear_empresa','crear_invitacion','revocar_invitacion','unirse_a_empresa',
      'actualizar_usuario_empresa','actualizar_mi_nombre','crear_factura_atomica','anular_factura_atomica',
      'registrar_movimiento_inventario','abrir_caja','_totales_caja','resumen_caja','cerrar_caja_atomica',
      'reporte_ventas','resumen_dashboard','ping_heartbeat')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.firma);
  end loop;
end $$;

grant execute on function public.mi_empresa_id() to authenticated;
grant execute on function public.mi_rol() to authenticated;
grant execute on function public.crear_empresa(text, text, text, text, text, text, text, numeric, text, text) to authenticated;
grant execute on function public.crear_invitacion(text, int) to authenticated;
grant execute on function public.revocar_invitacion(uuid) to authenticated;
grant execute on function public.unirse_a_empresa(text, text) to authenticated;
grant execute on function public.actualizar_usuario_empresa(uuid, text, boolean) to authenticated;
grant execute on function public.actualizar_mi_nombre(text) to authenticated;
grant execute on function public.crear_factura_atomica(jsonb, jsonb, uuid, text, numeric, numeric, numeric, text, numeric, text, text) to authenticated;
grant execute on function public.anular_factura_atomica(uuid, text) to authenticated;
grant execute on function public.registrar_movimiento_inventario(uuid, text, numeric, text, text, numeric) to authenticated;
grant execute on function public.abrir_caja(numeric) to authenticated;
grant execute on function public.resumen_caja(uuid) to authenticated;
grant execute on function public.cerrar_caja_atomica(uuid, numeric, text) to authenticated;
grant execute on function public.reporte_ventas(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.resumen_dashboard(text) to authenticated;
grant execute on function public.ping_heartbeat(text) to anon, authenticated;

-- Las funciones de trigger no necesitan EXECUTE de los roles cliente.

-- ---------------------------------------------------------------------
-- 7. REALTIME
--    Los cambios se entregan respetando RLS: cada usuario solo recibe
--    eventos de su empresa. El cliente además filtra por empresa_id.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['items','facturas','movimientos_inventario','cierres_caja'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Fin del esquema.


-- =====================================================================
--  Storage: bucket público "logos" para los logos de las empresas
--  Ejecutar DESPUÉS de 0001_esquema_pos.sql
--  Ruta de archivos: logos/<empresa_id>/logo-<timestamp>.<ext>
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "logos_lectura_publica" on storage.objects;
drop policy if exists "logos_admin_insert" on storage.objects;
drop policy if exists "logos_admin_update" on storage.objects;
drop policy if exists "logos_admin_delete" on storage.objects;

-- Lectura pública (el bucket es público para que el logo salga en PDF/tickets)
create policy "logos_lectura_publica" on storage.objects
  for select to public
  using (bucket_id = 'logos');

-- Solo el admin de la empresa puede subir/cambiar/eliminar archivos en su carpeta
create policy "logos_admin_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );

create policy "logos_admin_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  )
  with check (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );

create policy "logos_admin_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'logos'
    and (storage.foldername(name))[1] = (select public.mi_empresa_id())::text
    and (select public.mi_rol()) = 'admin'
  );


-- ✔ Instalación terminada.
select 'Instalación completa: tablas, seguridad RLS, funciones, realtime y bucket de logos listos' as resultado;
