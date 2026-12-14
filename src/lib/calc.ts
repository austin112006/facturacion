/**
 * Cálculo de totales de factura — espejo EXACTO de crear_factura_atomica (SQL).
 * El servidor recalcula y es la fuente de verdad; esto sirve para la vista previa.
 *
 *  bruto_linea    = round(cantidad * precio, 2)
 *  neto_pre       = bruto_linea - descuento_linea
 *  prorrateo      = round(desc_general * neto_pre / Σneto_pre, 2)
 *                   (la línea de mayor neto_pre recibe el residuo de redondeo)
 *  neto           = neto_pre - prorrateo
 *  impuesto_linea = round(neto * impuesto% / 100, 2)
 *  total_linea    = neto + impuesto_linea
 *  total_final    = subtotal - descuento_total + impuestos + flete + servicio + otros
 */
import { num, r2 } from './format';
import type { Item, MetodoPago } from './types';

export interface LineaCarrito {
  item: Item;
  cantidad: number;
  descuento: number; // monto (no porcentaje)
}

export interface Cargos {
  descuentoGeneral: number;
  flete: number;
  servicio: number;
  otrosLabel: string;
  otrosMonto: number;
}

export interface LineaCalculada {
  itemId: string;
  bruto: number;
  descuentoLinea: number;
  prorrateo: number;
  descuentoTotal: number;
  neto: number;
  impuesto: number;
  total: number;
}

export interface TotalesFactura {
  lineas: LineaCalculada[];
  subtotal: number;
  descuentoTotal: number;
  impuestosTotal: number;
  cargosTotal: number;
  totalFinal: number;
  errores: string[];
}

export const CARGOS_VACIOS: Cargos = {
  descuentoGeneral: 0,
  flete: 0,
  servicio: 0,
  otrosLabel: '',
  otrosMonto: 0,
};

export function calcularTotales(lineas: LineaCarrito[], cargos: Cargos): TotalesFactura {
  const errores: string[] = [];
  const dg = r2(num(cargos.descuentoGeneral));
  const flete = r2(num(cargos.flete));
  const servicio = r2(num(cargos.servicio));
  const otros = r2(num(cargos.otrosMonto));

  if (dg < 0 || flete < 0 || servicio < 0 || otros < 0) {
    errores.push('Descuentos y cargos no pueden ser negativos.');
  }

  // Primera pasada
  let sumNetoPre = 0;
  let maxNetoPre = -1;
  let idxMax = -1;
  const pre = lineas.map((l, idx) => {
    const cantidad = num(l.cantidad);
    const precio = num(l.item.precio_venta);
    const bruto = r2(cantidad * precio);
    const desc = r2(num(l.descuento));
    if (cantidad <= 0) errores.push(`La cantidad de "${l.item.nombre}" debe ser mayor que cero.`);
    if (desc < 0) errores.push(`El descuento de "${l.item.nombre}" no puede ser negativo.`);
    if (desc > bruto) errores.push(`El descuento de "${l.item.nombre}" no puede ser mayor que el importe de la línea.`);
    const netoPre = r2(bruto - desc);
    sumNetoPre = r2(sumNetoPre + netoPre);
    if (netoPre > maxNetoPre) {
      maxNetoPre = netoPre;
      idxMax = idx;
    }
    return { l, bruto, desc, netoPre };
  });

  if (dg > sumNetoPre) {
    errores.push('El descuento general no puede ser mayor que el subtotal con descuentos.');
  }

  // Segunda pasada: prorrateo (residuo a la línea de mayor neto)
  let asignado = 0;
  const shares = pre.map((p, idx) => {
    if (dg === 0 || sumNetoPre === 0 || idx === idxMax) return 0;
    const s = r2((dg * p.netoPre) / sumNetoPre);
    asignado = r2(asignado + s);
    return s;
  });
  if (dg > 0 && sumNetoPre > 0 && idxMax >= 0) {
    shares[idxMax] = r2(dg - asignado);
  }

  let subtotal = 0;
  let descuentoTotal = 0;
  let impuestosTotal = 0;
  const calculadas: LineaCalculada[] = pre.map((p, idx) => {
    const prorrateo = shares[idx];
    const neto = r2(p.netoPre - prorrateo);
    const impuesto = r2((neto * num(p.l.item.impuesto_porcentaje)) / 100);
    subtotal = r2(subtotal + p.bruto);
    descuentoTotal = r2(descuentoTotal + p.desc + prorrateo);
    impuestosTotal = r2(impuestosTotal + impuesto);
    return {
      itemId: p.l.item.id,
      bruto: p.bruto,
      descuentoLinea: p.desc,
      prorrateo,
      descuentoTotal: r2(p.desc + prorrateo),
      neto,
      impuesto,
      total: r2(neto + impuesto),
    };
  });

  const cargosTotal = r2(flete + servicio + otros);
  const totalFinal = r2(subtotal - descuentoTotal + impuestosTotal + cargosTotal);

  return { lineas: calculadas, subtotal, descuentoTotal, impuestosTotal, cargosTotal, totalFinal, errores };
}

// ----------------------------------------------------------------------------
// Pagos mixtos
// ----------------------------------------------------------------------------
export interface PagoEntrada {
  id: string;
  metodo: MetodoPago;
  monto: number; // monto recibido
  referencia: string;
}

export interface PagoCalculado extends PagoEntrada {
  aplicado: number;
  vuelto: number;
}

export interface ResultadoPagos {
  pagos: PagoCalculado[];
  pagado: number;
  vuelto: number;
  pendiente: number;
  estado: 'pagado' | 'parcial' | 'pendiente';
  errores: string[];
}

/** Igual que el servidor: primero los pagos no-efectivo, luego el efectivo. */
export function aplicarPagos(total: number, entradas: PagoEntrada[]): ResultadoPagos {
  const errores: string[] = [];
  let restante = r2(total);
  const ordenados = entradas
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(a.p.metodo === 'efectivo') - Number(b.p.metodo === 'efectivo') || a.i - b.i);

  const calculados: (PagoCalculado & { i: number })[] = [];
  let pagado = 0;
  let vuelto = 0;

  for (const { p, i } of ordenados) {
    const recibido = r2(num(p.monto));
    if (recibido <= 0) {
      errores.push('Cada pago debe tener un monto mayor que cero.');
      calculados.push({ ...p, aplicado: 0, vuelto: 0, i });
      continue;
    }
    let aplicado: number;
    let v = 0;
    if (p.metodo === 'efectivo') {
      aplicado = Math.min(recibido, Math.max(restante, 0));
      v = r2(recibido - aplicado);
    } else {
      if (recibido > restante) {
        errores.push(
          `El pago por ${p.metodo} excede el saldo pendiente. Solo el efectivo puede generar vuelto.`,
        );
      }
      aplicado = recibido;
    }
    aplicado = r2(aplicado);
    restante = r2(restante - aplicado);
    pagado = r2(pagado + aplicado);
    vuelto = r2(vuelto + v);
    calculados.push({ ...p, aplicado, vuelto: v, i });
  }

  calculados.sort((a, b) => a.i - b.i);
  const pendiente = r2(Math.max(r2(total) - pagado, 0));
  const estado = pagado >= r2(total) ? 'pagado' : pagado > 0 ? 'parcial' : 'pendiente';
  return {
    pagos: calculados.map(({ i: _i, ...rest }) => rest),
    pagado,
    vuelto,
    pendiente,
    estado,
    errores: Array.from(new Set(errores)),
  };
}

/** Margen bruto unitario y porcentaje sobre el precio de venta. */
export function margen(item: Pick<Item, 'precio_venta' | 'costo_unitario'>): { monto: number; pct: number } {
  const precio = num(item.precio_venta);
  const costo = num(item.costo_unitario);
  const monto = r2(precio - costo);
  return { monto, pct: precio > 0 ? r2((monto * 100) / precio) : 0 };
}

export function stockBajo(item: Item): boolean {
  return item.tipo === 'producto' && item.controla_stock && item.activo && num(item.stock_actual) <= num(item.stock_minimo);
}
