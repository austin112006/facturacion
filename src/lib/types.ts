export type Rol = 'admin' | 'cajero' | 'bodeguero';
export type TipoItem = 'producto' | 'servicio';
export type MetodoPago = 'efectivo' | 'tarjeta' | 'transferencia' | 'sinpe' | 'otro';
export type TipoMovimiento =
  | 'entrada_compra'
  | 'salida_venta'
  | 'ajuste_positivo'
  | 'ajuste_negativo'
  | 'anulacion_venta';
export type EstadoFactura = 'emitida' | 'anulada';
export type EstadoPago = 'pagado' | 'parcial' | 'pendiente';

export interface Empresa {
  id: string;
  nombre: string;
  identificacion_fiscal: string | null;
  logo_url: string | null;
  direccion: string | null;
  telefono: string | null;
  correo: string | null;
  moneda_simbolo: string;
  impuesto_defecto_pct: number;
  prefijo_factura: string;
  siguiente_consecutivo: number;
  pie_pagina_factura: string | null;
  created_at: string;
}

export interface Perfil {
  id: string;
  empresa_id: string;
  nombre_completo: string;
  correo: string | null;
  rol: Rol;
  activo: boolean;
  created_at: string;
}

export interface Item {
  id: string;
  empresa_id: string;
  codigo_sku: string | null;
  codigo_barras: string | null;
  nombre: string;
  descripcion: string | null;
  tipo: TipoItem;
  precio_venta: number;
  costo_unitario: number;
  impuesto_porcentaje: number;
  controla_stock: boolean;
  stock_actual: number;
  stock_minimo: number;
  activo: boolean;
  created_at: string;
}

export interface Movimiento {
  id: string;
  empresa_id: string;
  item_id: string;
  usuario_id: string | null;
  usuario_nombre_snapshot: string;
  tipo: TipoMovimiento;
  cantidad: number;
  stock_anterior: number;
  stock_nuevo: number;
  referencia_texto: string | null;
  motivo: string | null;
  created_at: string;
}

export interface Cliente {
  id: string;
  empresa_id: string;
  nombre: string;
  identificacion: string | null;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  created_at: string;
}

export interface EmpresaSnapshot {
  nombre?: string;
  identificacion_fiscal?: string | null;
  logo_url?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  correo?: string | null;
  moneda_simbolo?: string;
  pie_pagina_factura?: string | null;
}

export interface Factura {
  id: string;
  empresa_id: string;
  consecutivo: number;
  codigo_unico: string;
  cierre_id: string | null;
  cliente_id: string | null;
  cliente_nombre_snapshot: string;
  cajero_id: string | null;
  cajero_nombre_snapshot: string;
  estado: EstadoFactura;
  subtotal: number;
  descuento_total: number;
  impuestos_total: number;
  cargo_flete: number;
  cargo_servicio: number;
  otros_cargos_label: string | null;
  otros_cargos_monto: number;
  total_final: number;
  monto_pagado: number;
  vuelto_total: number;
  estado_pago: EstadoPago;
  notas: string | null;
  empresa_snapshot: EmpresaSnapshot;
  motivo_anulacion: string | null;
  anulada_por: string | null;
  anulada_por_nombre_snapshot: string | null;
  anulada_at: string | null;
  created_at: string;
  reintento?: boolean;
}

export interface FacturaDetalle {
  id: string;
  factura_id: string;
  empresa_id: string;
  item_id: string | null;
  codigo_snapshot: string | null;
  nombre_snapshot: string;
  tipo_snapshot: TipoItem;
  controla_stock_snapshot: boolean;
  cantidad: number;
  precio_unitario_snapshot: number;
  costo_unitario_snapshot: number;
  descuento_linea: number;
  impuesto_porcentaje_snapshot: number;
  impuesto_linea: number;
  total_linea: number;
  orden: number;
}

export interface FacturaPago {
  id: string;
  factura_id: string;
  empresa_id: string;
  metodo: MetodoPago;
  monto_aplicado: number;
  monto_recibido: number;
  vuelto: number;
  referencia: string | null;
  created_at: string;
}

export interface FacturaCompleta {
  factura: Factura;
  detalles: FacturaDetalle[];
  pagos: FacturaPago[];
  cliente?: Cliente | null;
}

export interface CierreCaja {
  id: string;
  empresa_id: string;
  usuario_apertura_id: string | null;
  usuario_apertura_nombre_snapshot: string;
  usuario_cierre_id: string | null;
  usuario_cierre_nombre_snapshot: string | null;
  fecha_apertura: string;
  fecha_cierre: string | null;
  monto_inicial_efectivo: number;
  total_efectivo_sistema: number;
  total_tarjeta_sistema: number;
  total_transferencia_sistema: number;
  total_sinpe_sistema: number;
  total_otro_sistema: number;
  total_ventas_brutas: number;
  total_anulaciones: number;
  efectivo_contado_fisico: number | null;
  diferencia_efectivo: number | null;
  observaciones: string | null;
  estado: 'abierto' | 'cerrado';
}

export interface ResumenCaja extends CierreCaja {
  efectivo_esperado: number;
  cantidad_facturas: number;
  cantidad_anuladas: number;
  saldo_pendiente_cobro: number;
}

export interface Invitacion {
  id: string;
  empresa_id: string;
  codigo: string;
  rol: Rol;
  creada_por: string | null;
  creada_por_nombre: string | null;
  usada_por: string | null;
  usada_por_nombre: string | null;
  usada_at: string | null;
  expira_at: string;
  created_at: string;
}

export interface ResumenDashboard {
  ventas_hoy: number;
  facturas_hoy: number;
  anuladas_hoy: number;
  items_stock_bajo: number;
  caja_abierta: CierreCaja | null;
}

export interface ReporteVentas {
  resumen: {
    cantidad_facturas: number;
    cantidad_anuladas: number;
    subtotal: number;
    descuentos: number;
    impuestos: number;
    cargos: number;
    total_vendido: number;
    total_anulado: number;
    total_cobrado: number;
    pendiente_cobro: number;
    venta_neta_items: number;
    costo_total: number;
    utilidad_bruta: number;
    margen_pct: number;
    ticket_promedio: number;
  };
  por_metodo: { metodo: MetodoPago; total: number; cantidad: number }[];
  por_dia: { dia: string; facturas: number; total: number }[];
  por_cajero: { cajero: string; facturas: number; total: number }[];
  top_items: {
    item_id: string | null;
    nombre: string;
    codigo: string | null;
    tipo: TipoItem;
    cantidad: number;
    venta_neta: number;
    costo: number;
    utilidad: number;
  }[];
}

export const METODOS_PAGO: { value: MetodoPago; label: string }[] = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'sinpe', label: 'SINPE Móvil' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'otro', label: 'Otro' },
];

export const ETIQUETA_METODO: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  sinpe: 'SINPE Móvil',
  transferencia: 'Transferencia',
  otro: 'Otro',
};

export const ETIQUETA_MOVIMIENTO: Record<TipoMovimiento, string> = {
  entrada_compra: 'Entrada por compra',
  salida_venta: 'Salida por venta',
  ajuste_positivo: 'Ajuste positivo',
  ajuste_negativo: 'Ajuste negativo',
  anulacion_venta: 'Reversión por anulación',
};

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador',
  cajero: 'Cajero',
  bodeguero: 'Bodeguero',
};

export const CLIENTE_CONTADO = 'Cliente Contado / General';
