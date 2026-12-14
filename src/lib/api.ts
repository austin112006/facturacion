/** Llamadas tipadas a Supabase (RPC y consultas compartidas entre páginas). */
import { check, conTimeout } from './errors';
import { supabase, ZONA_HORARIA } from './supabase';
import type {
  CierreCaja,
  Cliente,
  Empresa,
  Factura,
  FacturaCompleta,
  FacturaDetalle,
  FacturaPago,
  Invitacion,
  Item,
  MetodoPago,
  Movimiento,
  Perfil,
  ReporteVentas,
  ResumenCaja,
  ResumenDashboard,
  Rol,
} from './types';

const TIMEOUT_COBRO = 30_000;

export interface NuevaFacturaPayload {
  items: { item_id: string; cantidad: number; descuento_linea: number }[];
  pagos: { metodo: MetodoPago; monto_recibido: number; referencia: string | null }[];
  cliente_id: string | null;
  cliente_nombre: string | null;
  descuento_general: number;
  cargo_flete: number;
  cargo_servicio: number;
  otros_cargos_label: string | null;
  otros_cargos_monto: number;
  notas: string | null;
  clave_idempotencia: string;
}

export async function crearFactura(p: NuevaFacturaPayload): Promise<Factura> {
  const res = await conTimeout(
    supabase.rpc('crear_factura_atomica', {
      p_items: p.items,
      p_pagos: p.pagos,
      p_cliente_id: p.cliente_id,
      p_cliente_nombre: p.cliente_nombre,
      p_descuento_general: p.descuento_general,
      p_cargo_flete: p.cargo_flete,
      p_cargo_servicio: p.cargo_servicio,
      p_otros_cargos_label: p.otros_cargos_label,
      p_otros_cargos_monto: p.otros_cargos_monto,
      p_notas: p.notas,
      p_clave_idempotencia: p.clave_idempotencia,
    }),
    TIMEOUT_COBRO,
    'El servidor tardó demasiado en responder. Revisa la conexión; el cobro se puede reintentar sin duplicarse.',
  );
  return check(res as { data: unknown; error: unknown }) as Factura;
}

export async function anularFactura(id: string, motivo: string): Promise<Factura> {
  return check(await supabase.rpc('anular_factura_atomica', { p_factura_id: id, p_motivo: motivo })) as Factura;
}

export async function cargarFacturaCompleta(id: string): Promise<FacturaCompleta> {
  const [f, d, p] = await Promise.all([
    supabase.from('facturas').select('*').eq('id', id).single(),
    supabase.from('factura_detalles').select('*').eq('factura_id', id).order('orden', { ascending: true }),
    supabase.from('factura_pagos').select('*').eq('factura_id', id).order('created_at', { ascending: true }),
  ]);
  const factura = check(f) as Factura;
  const detalles = check(d) as FacturaDetalle[];
  const pagos = check(p) as FacturaPago[];
  let cliente: Cliente | null = null;
  if (factura.cliente_id) {
    const c = await supabase.from('clientes').select('*').eq('id', factura.cliente_id).maybeSingle();
    cliente = (c.data as Cliente | null) ?? null;
  }
  return { factura, detalles, pagos, cliente };
}

export async function registrarMovimiento(args: {
  item_id: string;
  tipo: 'entrada_compra' | 'ajuste_positivo' | 'ajuste_negativo';
  cantidad: number;
  motivo: string;
  referencia: string | null;
  costo_unitario: number | null;
}): Promise<Movimiento> {
  return check(
    await supabase.rpc('registrar_movimiento_inventario', {
      p_item_id: args.item_id,
      p_tipo: args.tipo,
      p_cantidad: args.cantidad,
      p_motivo: args.motivo,
      p_referencia: args.referencia,
      p_costo_unitario: args.costo_unitario,
    }),
  ) as Movimiento;
}

export async function abrirCaja(montoInicial: number): Promise<CierreCaja> {
  return check(await supabase.rpc('abrir_caja', { p_monto_inicial_efectivo: montoInicial })) as CierreCaja;
}

export async function resumenCaja(id: string): Promise<ResumenCaja> {
  return check(await supabase.rpc('resumen_caja', { p_cierre_id: id })) as ResumenCaja;
}

export async function cerrarCaja(id: string, contado: number, observaciones: string | null): Promise<ResumenCaja> {
  return check(
    await supabase.rpc('cerrar_caja_atomica', {
      p_cierre_id: id,
      p_efectivo_contado_fisico: contado,
      p_observaciones: observaciones,
    }),
  ) as ResumenCaja;
}

export async function reporteVentas(desdeIso: string, hastaIso: string): Promise<ReporteVentas> {
  return check(
    await supabase.rpc('reporte_ventas', { p_desde: desdeIso, p_hasta: hastaIso, p_tz: ZONA_HORARIA }),
  ) as ReporteVentas;
}

export async function resumenDashboard(): Promise<ResumenDashboard> {
  return check(await supabase.rpc('resumen_dashboard', { p_tz: ZONA_HORARIA })) as ResumenDashboard;
}

export async function crearEmpresa(args: {
  nombre: string;
  nombre_completo: string;
  identificacion_fiscal: string;
  direccion: string;
  telefono: string;
  correo: string;
  moneda_simbolo: string;
  impuesto_defecto_pct: number;
  prefijo_factura: string;
  pie_pagina_factura: string;
}): Promise<Empresa> {
  return check(
    await supabase.rpc('crear_empresa', {
      p_nombre: args.nombre,
      p_nombre_completo: args.nombre_completo,
      p_identificacion_fiscal: args.identificacion_fiscal,
      p_direccion: args.direccion,
      p_telefono: args.telefono,
      p_correo: args.correo,
      p_moneda_simbolo: args.moneda_simbolo,
      p_impuesto_defecto_pct: args.impuesto_defecto_pct,
      p_prefijo_factura: args.prefijo_factura,
      p_pie_pagina_factura: args.pie_pagina_factura,
    }),
  ) as Empresa;
}

export async function unirseAEmpresa(codigo: string, nombre: string): Promise<Perfil> {
  return check(await supabase.rpc('unirse_a_empresa', { p_codigo: codigo, p_nombre_completo: nombre })) as Perfil;
}

export async function crearInvitacion(rol: Rol, dias: number): Promise<Invitacion> {
  return check(await supabase.rpc('crear_invitacion', { p_rol: rol, p_dias_vigencia: dias })) as Invitacion;
}

export async function revocarInvitacion(id: string): Promise<void> {
  check(await supabase.rpc('revocar_invitacion', { p_invitacion_id: id }));
}

export async function actualizarUsuario(id: string, rol: Rol, activo: boolean): Promise<Perfil> {
  return check(await supabase.rpc('actualizar_usuario_empresa', { p_usuario_id: id, p_rol: rol, p_activo: activo })) as Perfil;
}

export async function actualizarMiNombre(nombre: string): Promise<Perfil> {
  return check(await supabase.rpc('actualizar_mi_nombre', { p_nombre_completo: nombre })) as Perfil;
}

/** Sube el logo a Storage (logos/<empresa_id>/logo-<ts>.<ext>) y devuelve la URL pública. */
export async function subirLogo(empresaId: string, archivo: File): Promise<string> {
  const permitidos = ['image/png', 'image/jpeg', 'image/webp'];
  if (!permitidos.includes(archivo.type)) throw new Error('Formato de logo no permitido. Usa PNG, JPG o WEBP.');
  if (archivo.size > 2 * 1024 * 1024) throw new Error('El logo no puede pesar más de 2 MB.');
  const ext = archivo.type === 'image/png' ? 'png' : archivo.type === 'image/webp' ? 'webp' : 'jpg';
  const ruta = `${empresaId}/logo-${Date.now()}.${ext}`;
  check(await supabase.storage.from('logos').upload(ruta, archivo, { upsert: true, contentType: archivo.type, cacheControl: '3600' }));
  const { data } = supabase.storage.from('logos').getPublicUrl(ruta);
  return data.publicUrl;
}

export async function guardarItem(item: Partial<Item> & { id?: string }, empresaId: string): Promise<Item> {
  const campos = {
    codigo_sku: item.codigo_sku || null,
    codigo_barras: item.codigo_barras || null,
    nombre: item.nombre,
    descripcion: item.descripcion || null,
    tipo: item.tipo,
    precio_venta: item.precio_venta,
    costo_unitario: item.costo_unitario,
    impuesto_porcentaje: item.impuesto_porcentaje,
    controla_stock: item.tipo === 'servicio' ? false : item.controla_stock,
    stock_minimo: item.stock_minimo,
    activo: item.activo,
  };
  if (item.id) {
    return check(await supabase.from('items').update(campos).eq('id', item.id).select('*').single()) as Item;
  }
  return check(
    await supabase
      .from('items')
      .insert({ ...campos, empresa_id: empresaId, stock_actual: item.tipo === 'servicio' ? 0 : item.stock_actual ?? 0 })
      .select('*')
      .single(),
  ) as Item;
}

export async function guardarCliente(c: Partial<Cliente>, empresaId: string): Promise<Cliente> {
  const campos = {
    nombre: (c.nombre ?? '').trim(),
    identificacion: c.identificacion?.trim() || null,
    telefono: c.telefono?.trim() || null,
    correo: c.correo?.trim() || null,
    direccion: c.direccion?.trim() || null,
  };
  if (!campos.nombre) throw new Error('El nombre del cliente es obligatorio.');
  if (c.id) return check(await supabase.from('clientes').update(campos).eq('id', c.id).select('*').single()) as Cliente;
  return check(await supabase.from('clientes').insert({ ...campos, empresa_id: empresaId }).select('*').single()) as Cliente;
}
