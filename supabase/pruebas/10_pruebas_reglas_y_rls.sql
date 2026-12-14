-- ⚠️ SOLO PARA POSTGRES LOCAL DE PRUEBAS (requiere 00_stub_supabase_local.sql + migraciones). NO ejecutar en Supabase.
\set ON_ERROR_STOP 1
\pset pager off
\set QUIET 1
insert into auth.users values
 ('11111111-1111-1111-1111-111111111111','admin1@a.com'),
 ('22222222-2222-2222-2222-222222222222','cajero1@a.com'),
 ('33333333-3333-3333-3333-333333333333','admin2@b.com'),
 ('44444444-4444-4444-4444-444444444444','bodega1@a.com'),
 ('55555555-5555-5555-5555-555555555555','sinempresa@x.com');
set role authenticated;

-- ===== Empresa A: admin1
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
select (crear_empresa('Ferretería Uno','Ana Admin','3-101-000001','San José','2222-2222','a@a.com','₡',13,'FAC-','Gracias por su compra'))->>'id' as emp_a \gset
select t.expect_error($$select crear_empresa('Otra','Ana')$$,'ya pertenece');
select (crear_invitacion('cajero'))->>'codigo' as cod_cajero \gset
select (crear_invitacion('bodeguero', 3))->>'codigo' as cod_bod \gset
select t.ok(length(:'cod_cajero')=8, 'código de invitación de 8 caracteres');

-- ===== unirse
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false) \g /dev/null
select t.expect_error($$select crear_invitacion('cajero')$$,'Tu usuario no pertenece');
select (unirse_a_empresa(lower(:'cod_cajero'),'Carlos Cajero'))->>'rol' as rol \gset
select t.ok(:'rol'='cajero','cajero unido con código (insensible a mayúsculas)');
select set_config('request.jwt.claim.sub','44444444-4444-4444-4444-444444444444',false) \g /dev/null
select t.expect_error(format($$select unirse_a_empresa(%L,'X')$$, :'cod_cajero'),'ya fue utilizado');
select unirse_a_empresa(:'cod_bod','Berta Bodega') \g /dev/null
select set_config('request.jwt.claim.sub','55555555-5555-5555-5555-555555555555',false) \g /dev/null
select t.expect_error($$select unirse_a_empresa('ZZZZZZZZ','X')$$,'no es válido');
select t.ok((select count(*) from items)=0,'usuario sin empresa no ve ítems');

-- ===== Empresa B: admin2
select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false) \g /dev/null
select (crear_empresa('Tienda Dos','Beto Admin'))->>'id' as emp_b \gset
insert into items (empresa_id,nombre,precio_venta,stock_actual) values (:'emp_b','Item B',100,5) returning id as item_b \gset

-- ===== Ítems en A (admin1)
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
insert into items (empresa_id,codigo_sku,codigo_barras,nombre,tipo,precio_venta,costo_unitario,impuesto_porcentaje,controla_stock,stock_actual,stock_minimo)
 values (:'emp_a','P-001','7440001','Martillo','producto',1000,600,13,true,10,3) returning id as p1 \gset
insert into items (empresa_id,codigo_sku,nombre,tipo,precio_venta,costo_unitario,impuesto_porcentaje,stock_actual,stock_minimo)
 values (:'emp_a','P-002','Taladro','producto',2500.50,1000,13,5,2) returning id as p2 \gset
insert into items (empresa_id,codigo_sku,nombre,tipo,precio_venta,costo_unitario,impuesto_porcentaje,controla_stock,stock_actual)
 values (:'emp_a','S-001','Instalación','servicio',5000,0,0,true,99) returning id as s1 \gset
insert into items (empresa_id,codigo_sku,nombre,tipo,precio_venta,costo_unitario,impuesto_porcentaje,stock_actual)
 values (:'emp_a','P-003','Tornillo','producto',333.33,100,1,100) returning id as p3 \gset
select t.ok((select controla_stock=false and stock_actual=0 from items where id=:'s1'),'servicio normalizado: no controla stock');
select t.ok((select count(*) from movimientos_inventario where motivo='Stock inicial')=3,'Kardex con stock inicial (3 productos)');
select t.expect_error(format($$insert into items (empresa_id,codigo_sku,nombre) values (%L,'p-001','dup')$$, :'emp_a'),'uq_items_sku');
select t.expect_error(format($$update items set stock_actual=999 where id=%L$$, :'p1'),'permission denied');
select t.expect_error(format($$update empresas set siguiente_consecutivo=999 where id=%L$$, :'emp_a'),'permission denied');
select t.ok((select count(*) from items)=4,'admin A ve solo sus 4 ítems (no el de B)');
insert into clientes (empresa_id,nombre,identificacion) values (:'emp_a','  Juan Pérez ','1-1111-1111') returning id as cli1 \gset

-- ===== Cajero
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false) \g /dev/null
select t.expect_error(format($$insert into items (empresa_id,nombre) values (%L,'x')$$, :'emp_a'),'row-level security');
with u as (update empresas set nombre='hack' returning 1) select t.ok(count(*)=0,'cajero no puede editar empresa (RLS)') from u;
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1)))$$, :'p1'),'No hay una caja abierta');
select (abrir_caja(50000))->>'id' as caja1 \gset
select t.expect_error($$select abrir_caja(100)$$,'Ya hay una caja abierta');

-- Factura 1: mixta, descuentos, cargos
select crear_factura_atomica(
  jsonb_build_array(
    jsonb_build_object('item_id',:'p1','cantidad',3,'descuento_linea',100),
    jsonb_build_object('item_id',:'p2','cantidad',2),
    jsonb_build_object('item_id',:'s1','cantidad',1),
    jsonb_build_object('item_id',:'p3','cantidad',3)),
  jsonb_build_array(
    jsonb_build_object('metodo','efectivo','monto_recibido',20000),
    jsonb_build_object('metodo','tarjeta','monto_recibido',5000,'referencia','AUTH123')),
  p_cliente_id => :'cli1', p_descuento_general => 500, p_cargo_flete => 1000,
  p_otros_cargos_monto => 250, p_notas => 'Prueba') as f1 \gset
\echo FACTURA_1 :f1
select (:'f1'::jsonb)->>'id' as f1_id, (:'f1'::jsonb)->>'codigo_unico' as f1_cod \gset
select t.ok(:'f1_cod' ~ '^FAC-000001-[A-Z2-9]{4}$','código único con formato FAC-000001-XXXX');
select t.ok((select subtotal - descuento_total + impuestos_total + cargo_flete + cargo_servicio + otros_cargos_monto = total_final from facturas where id=:'f1_id'),'total_final cuadra');
select t.ok((select sum(total_linea) from factura_detalles where factura_id=:'f1_id') + 1250 = (select total_final from facturas where id=:'f1_id'),'suma de líneas + cargos = total');
select t.ok((select descuento_total from facturas where id=:'f1_id') = 600,'descuento total = 100 línea + 500 general');
select t.ok((select monto_pagado=total_final and estado_pago='pagado' and vuelto_total = 25000-total_final from facturas where id=:'f1_id'),'pago mixto con vuelto correcto');
select t.ok((select monto_aplicado=5000 and vuelto=0 from factura_pagos where factura_id=:'f1_id' and metodo='tarjeta'),'tarjeta aplicada completa');
select t.ok((select stock_actual from items where id=:'p1')=7 and (select stock_actual from items where id=:'p2')=3,'stock descontado');
select t.ok((select count(*) from movimientos_inventario where referencia_texto=:'f1_cod' and tipo='salida_venta')=3,'3 movimientos de salida (servicio no)');
select t.ok((select cliente_nombre_snapshot from facturas where id=:'f1_id')='Juan Pérez','snapshot cliente (normalizado)');
select t.ok((select empresa_snapshot->>'nombre' from facturas where id=:'f1_id')='Ferretería Uno','snapshot empresa');
select json_agg(row_to_json(d) order by orden) as det1 from (select orden,nombre_snapshot,cantidad,precio_unitario_snapshot,descuento_linea,impuesto_linea,total_linea from factura_detalles where factura_id=:'f1_id') d \gset
\echo DETALLE_1 :det1

-- Errores sin efectos secundarios
select (select siguiente_consecutivo from empresas where id=:'emp_a') as consec_antes \gset
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',4)))$$, :'p2'),'Stock insuficiente para "Taladro"');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1),jsonb_build_object('item_id',%L,'cantidad',3)))$$, :'p2', :'p2'),'Stock insuficiente');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1)), '[{"metodo":"tarjeta","monto_recibido":999999}]')$$, :'p1'),'excede el saldo');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1)), '[{"metodo":"bitcoin","monto_recibido":1}]')$$, :'p1'),'Método de pago inválido');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1,'descuento_linea',5000)))$$, :'p1'),'no puede ser mayor');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',0)))$$, :'p1'),'mayores que cero');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1)))$$, :'item_b'),'no existe en tu empresa');
select t.expect_error($$select crear_factura_atomica('[]')$$,'al menos un artículo');
select t.ok((select siguiente_consecutivo from empresas where id=:'emp_a') = :'consec_antes'::bigint,'consecutivo intacto tras errores (rollback)');
select t.ok((select stock_actual from items where id=:'p2')=3,'stock intacto tras errores');

-- Factura 2: parcial, Factura 3: pendiente (contado general)
select (crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',:'p1','cantidad',1)),'[{"metodo":"sinpe","monto_recibido":500,"referencia":"SP1"}]'))->>'estado_pago' as ep2 \gset
select t.ok(:'ep2'='parcial','pago parcial');
select (crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',:'p1','cantidad',1)),'[]',p_clave_idempotencia=>'clave-xyz'))->>'id' as idem1 \gset
select (crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',:'p1','cantidad',1)),'[]',p_clave_idempotencia=>'clave-xyz')) as idem2 \gset
select t.ok((:'idem2'::jsonb)->>'id' = :'idem1' and (:'idem2'::jsonb)->>'reintento'='true','idempotencia: el reintento devuelve la misma factura');
select t.ok((select count(*) from facturas where clave_idempotencia='clave-xyz')=1 and (select stock_actual from items where id=:'p1')=5,'idempotencia: sin duplicar ni descontar stock dos veces');
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
select anular_factura_atomica(:'idem1','prueba idempotencia') \g /dev/null
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false) \g /dev/null
select (crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',:'p3','cantidad',2.5)))) as f3 \gset
select t.ok((:'f3'::jsonb)->>'estado_pago'='pendiente' and (:'f3'::jsonb)->>'cliente_nombre_snapshot'='Cliente Contado / General','pendiente y cliente contado');
select t.ok((select stock_actual from items where id=:'p3')=94.5,'cantidades fraccionarias');
select t.expect_error(format($$select anular_factura_atomica(%L,'error')$$, :'f1_id'),'No tienes permiso');

-- ===== Empresa B no ve ni toca A
select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false) \g /dev/null
select t.ok((select count(*) from facturas)=0 and (select count(*) from factura_detalles)=0 and (select count(*) from clientes)=0 and (select count(*) from movimientos_inventario where empresa_id=:'emp_a')=0,'aislamiento total entre empresas');
select t.expect_error(format($$select anular_factura_atomica(%L,'hack de B')$$, :'f1_id'),'no existe en tu empresa');
select t.expect_error(format($$select resumen_caja(%L)$$, :'caja1'),'no existe en tu empresa');
with u as (update items set precio_venta=1 where id=:'p1' returning 1) select t.ok(count(*)=0,'B no puede editar ítems de A') from u;

-- ===== Anulación (admin1)
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
select t.expect_error(format($$select anular_factura_atomica(%L,'x')$$, :'f1_id'),'mínimo 3');
select anular_factura_atomica(:'f1_id','Cliente devolvió todo') \g /dev/null
select t.ok((select estado='anulada' and anulada_por_nombre_snapshot='Ana Admin' and anulada_at is not null from facturas where id=:'f1_id'),'factura anulada con trazabilidad');
select t.ok((select stock_actual from items where id=:'p1')=9 and (select stock_actual from items where id=:'p2')=5 and (select stock_actual from items where id=:'p3')=97.5,'stock restaurado');
select t.ok((select count(*) from movimientos_inventario where tipo='anulacion_venta' and referencia_texto=:'f1_cod')=3,'Kardex de anulación');
select t.expect_error(format($$select anular_factura_atomica(%L,'otra vez')$$, :'f1_id'),'ya estaba anulada');
select t.ok((select count(*) from facturas where id=:'f1_id')=1,'la factura no se borra');

-- ===== Bodeguero: inventario
select set_config('request.jwt.claim.sub','44444444-4444-4444-4444-444444444444',false) \g /dev/null
select registrar_movimiento_inventario(:'p1','entrada_compra',5,'Compra proveedor X','OC-77',650) \g /dev/null
select t.ok((select stock_actual=14 and costo_unitario=650 from items where id=:'p1'),'entrada de compra suma stock y actualiza costo');
select t.expect_error(format($$select registrar_movimiento_inventario(%L,'ajuste_negativo',100,'merma')$$, :'p1'),'negativo');
select t.expect_error(format($$select registrar_movimiento_inventario(%L,'ajuste_positivo',1,'')$$, :'p1'),'motivo es obligatorio');
select t.expect_error(format($$select registrar_movimiento_inventario(%L,'ajuste_positivo',1,'algo')$$, :'s1'),'no controla inventario');
select t.expect_error(format($$select registrar_movimiento_inventario(%L,'salida_venta',1,'algo')$$, :'p1'),'Tipo de movimiento inválido');
select registrar_movimiento_inventario(:'p1','ajuste_negativo',2,'Producto dañado') \g /dev/null
select t.ok((select stock_nuevo=12 and stock_anterior=14 and cantidad=-2 and usuario_nombre_snapshot='Berta Bodega' from movimientos_inventario where tipo='ajuste_negativo'),'ajuste negativo con trazabilidad');
select t.expect_error($$select abrir_caja(1)$$,'No tienes permiso');
select t.expect_error(format($$select crear_factura_atomica(jsonb_build_array(jsonb_build_object('item_id',%L,'cantidad',1)))$$, :'p1'),'No tienes permiso');

-- ===== Cierre de caja (cajero)
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false) \g /dev/null
select resumen_caja(:'caja1') as rc \gset
\echo RESUMEN_CAJA :rc
select t.ok(((:'rc')::jsonb->>'total_sinpe_sistema')::numeric = 500 and ((:'rc')::jsonb->>'total_efectivo_sistema')::numeric = 0,'resumen: anulada excluida, sinpe 500');
select cerrar_caja_atomica(:'caja1', 49900, 'Faltan 100') as cc \gset
\echo CIERRE :cc
select t.ok(((:'cc')::jsonb->>'diferencia_efectivo')::numeric = -100 and (:'cc')::jsonb->>'estado'='cerrado' and (:'cc')::jsonb->>'usuario_cierre_nombre_snapshot'='Carlos Cajero','cierre: faltante -100 y trazabilidad');
select t.ok(((:'cc')::jsonb->>'total_anulaciones')::numeric > 0,'cierre registra anulaciones');
select t.expect_error(format($$select cerrar_caja_atomica(%L, 1)$$, :'caja1'),'ya fue cerrada');

-- ===== Reportes y tablero (admin1)
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
select reporte_ventas(now() - interval '1 day', now() + interval '1 day') as rep \gset
\echo REPORTE :rep
select t.ok(((:'rep')::jsonb->'resumen'->>'cantidad_facturas')::int = 2 and ((:'rep')::jsonb->'resumen'->>'cantidad_anuladas')::int = 2,'reporte cuenta emitidas/anuladas');
select resumen_dashboard() as dash \gset
\echo DASH :dash
select t.expect_error($$select reporte_ventas(now(), now() - interval '1 day')$$,'Rango de fechas inválido');

-- ===== Gestión de usuarios
select t.expect_error($$select actualizar_usuario_empresa('11111111-1111-1111-1111-111111111111','cajero',true)$$,'No puedes quitarte');
select actualizar_usuario_empresa('22222222-2222-2222-2222-222222222222','cajero',false) \g /dev/null
select t.expect_error($$select actualizar_usuario_empresa('33333333-3333-3333-3333-333333333333','cajero',true)$$,'no pertenece a tu empresa');
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false) \g /dev/null
select t.ok((select count(*) from facturas)=0,'usuario desactivado pierde acceso');
select t.expect_error($$select abrir_caja(1)$$,'desactivado');

-- ===== Storage
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
insert into storage.objects(bucket_id,name) values ('logos', :'emp_a' || '/logo-1.png');
select t.expect_error(format($$insert into storage.objects(bucket_id,name) values ('logos', %L)$$, :'emp_b' || '/logo.png'),'row-level security');
select set_config('request.jwt.claim.sub','44444444-4444-4444-4444-444444444444',false) \g /dev/null
select t.expect_error(format($$insert into storage.objects(bucket_id,name) values ('logos', %L)$$, :'emp_a' || '/x.png'),'row-level security');

-- ===== Anon / keep-alive
reset role; set role anon;
select set_config('request.jwt.claim.sub','',false) \g /dev/null
select ping_heartbeat('github-actions') \g /dev/null
select (ping_heartbeat('github-actions'))->>'ping_count' as pc \gset
select t.ok(:'pc'='2','heartbeat upsert (1 fila por fuente)');
select (ping_heartbeat('mal; drop table'))->>'source' as src \gset
select t.ok(:'src'='externo','source saneado');
select t.expect_error($$select * from system_heartbeat$$,'permission denied');
select t.expect_error($$select * from items$$,'permission denied');
select t.expect_error($$select crear_empresa('x','y')$$,'permission denied');
\echo TODAS_LAS_PRUEBAS_PASARON
