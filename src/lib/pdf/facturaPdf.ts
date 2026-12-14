import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { fechaHora, num, qty } from '../format';
import { ETIQUETA_METODO, type FacturaCompleta } from '../types';
import {
  ANCHO_TICKET,
  TAMANOS,
  bytesABlob,
  cargarPdfLib,
  colores,
  envolver,
  incrustarLogo,
  moneyPdf,
  recortar,
  texto,
  textoCentro,
  textoDerecha,
  type FormatoPdf,
} from './common';

const ESTADO_PAGO: Record<string, string> = { pagado: 'Pagado', parcial: 'Pago parcial', pendiente: 'Pendiente de pago' };

/** Genera el PDF de una factura en formato Carta, A4 o Ticket 80 mm. */
export async function generarFacturaPdf(data: FacturaCompleta, formato: FormatoPdf): Promise<Blob> {
  return formato === 'ticket' ? generarTicket(data) : generarPagina(data, formato);
}

export function nombreArchivoFactura(data: FacturaCompleta, formato: FormatoPdf): string {
  return `${data.factura.codigo_unico}-${formato}.pdf`.replace(/[^A-Za-z0-9._-]/g, '_');
}

// ============================================================================
//  Carta / A4
// ============================================================================
async function generarPagina(data: FacturaCompleta, formato: 'carta' | 'a4'): Promise<Blob> {
  const lib = await cargarPdfLib();
  const { PDFDocument, StandardFonts, degrees } = lib;
  const C = colores(lib);
  const { factura: f, detalles, pagos, cliente } = data;
  const emp = f.empresa_snapshot || {};
  const sim = emp.moneda_simbolo || '₡';

  const doc = await PDFDocument.create();
  doc.setTitle(`Factura ${f.codigo_unico}`);
  doc.setAuthor(emp.nombre || 'POS');
  doc.setCreator('POS Facturación');
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await incrustarLogo(doc, emp.logo_url);

  const [W, H] = TAMANOS[formato];
  const M = 40;
  const anchoUtil = W - M * 2;
  const pieAltura = 46;
  const anulada = f.estado === 'anulada';

  // Columnas de la tabla
  const cols = [
    { k: 'cant', t: 'Cant.', w: 42, der: true },
    { k: 'cod', t: 'Código', w: 66, der: false },
    { k: 'desc', t: 'Descripción', w: 0, der: false },
    { k: 'pu', t: 'P. unitario', w: 72, der: true },
    { k: 'dsc', t: 'Descuento', w: 62, der: true },
    { k: 'iva', t: 'Imp.', w: 34, der: true },
    { k: 'tot', t: 'Total', w: 78, der: true },
  ];
  cols[2].w = anchoUtil - cols.reduce((a, c) => a + c.w, 0);
  const colX: number[] = [];
  cols.reduce((x, c) => {
    colX.push(x);
    return x + c.w;
  }, M);

  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const t = (p: PDFPage, s: string, x: number, yy: number, size: number, font: PDFFont = normal, color: RGB = C.texto) =>
    p.drawText(texto(s), { x, y: yy, size, font, color });

  // ---------------- Encabezado ----------------
  const dibujarEncabezado = (p: PDFPage, logoImg: PDFImage | null) => {
    let yy = H - M;
    let xTexto = M;
    if (logoImg) {
      const dims = logoImg.scaleToFit(72, 60);
      p.drawImage(logoImg, { x: M, y: yy - dims.height, width: dims.width, height: dims.height });
      xTexto = M + dims.width + 12;
    }
    const anchoEmp = W / 2 + 20 - xTexto;
    let yEmp = yy - 13;
    for (const l of envolver(emp.nombre || 'Empresa', negrita, 14, anchoEmp).slice(0, 2)) {
      t(p, l, xTexto, yEmp, 14, negrita);
      yEmp -= 16;
    }
    const info = [
      emp.identificacion_fiscal ? `Céd./ID fiscal: ${emp.identificacion_fiscal}` : '',
      emp.direccion || '',
      [emp.telefono ? `Tel: ${emp.telefono}` : '', emp.correo || ''].filter(Boolean).join('  ·  '),
    ].filter(Boolean);
    for (const linea of info) {
      for (const l of envolver(linea, normal, 8.5, anchoEmp).slice(0, 2)) {
        t(p, l, xTexto, yEmp, 8.5, normal, C.suave);
        yEmp -= 11;
      }
    }

    // Bloque derecho
    const xd = W - M;
    textoDerecha(p, 'FACTURA', xd, yy - 16, 18, negrita, C.marca);
    textoDerecha(p, f.codigo_unico, xd, yy - 32, 11, negrita, C.texto);
    textoDerecha(p, `Fecha: ${fechaHora(f.created_at)}`, xd, yy - 46, 9, normal, C.suave);
    textoDerecha(p, `Estado: ${anulada ? 'ANULADA' : 'Emitida'}`, xd, yy - 58, 9, anulada ? negrita : normal, anulada ? C.rojo : C.suave);
    textoDerecha(p, ESTADO_PAGO[f.estado_pago] ?? f.estado_pago, xd, yy - 70, 9, normal, C.suave);

    yy = Math.min(yEmp, yy - 78) - 6;
    p.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 1, color: C.linea });
    return yy - 12;
  };

  const dibujarCabeceraTabla = (p: PDFPage, yy: number) => {
    p.drawRectangle({ x: M, y: yy - 6, width: anchoUtil, height: 18, color: C.fondo });
    cols.forEach((c, i) => {
      if (c.der) textoDerecha(p, c.t, colX[i] + c.w - 4, yy, 8.5, negrita, C.suave);
      else t(p, c.t, colX[i] + 4, yy, 8.5, negrita, C.suave);
    });
    return yy - 20;
  };

  const nuevaPagina = () => {
    page = doc.addPage([W, H]);
    let yy = H - M;
    t(page, `${emp.nombre || ''} — Factura ${f.codigo_unico} (continuación)`, M, yy - 10, 9, negrita, C.suave);
    yy -= 28;
    return dibujarCabeceraTabla(page, yy);
  };

  y = dibujarEncabezado(page, logo);

  // ---------------- Cliente / cajero ----------------
  const anchoCaja = (anchoUtil - 12) / 2;
  const lineasCliente = [
    f.cliente_nombre_snapshot,
    cliente?.identificacion ? `Identificación: ${cliente.identificacion}` : '',
    cliente?.telefono ? `Tel: ${cliente.telefono}` : '',
    cliente?.correo || '',
    cliente?.direccion || '',
  ].filter(Boolean);
  const lineasCajero = [f.cajero_nombre_snapshot, `Moneda: ${sim}`];
  const altoCaja = 22 + Math.max(lineasCliente.length, lineasCajero.length) * 11;
  page.drawRectangle({ x: M, y: y - altoCaja, width: anchoCaja, height: altoCaja + 6, borderColor: C.linea, borderWidth: 1 });
  page.drawRectangle({ x: M + anchoCaja + 12, y: y - altoCaja, width: anchoCaja, height: altoCaja + 6, borderColor: C.linea, borderWidth: 1 });
  t(page, 'CLIENTE', M + 8, y - 8, 7.5, negrita, C.suave);
  t(page, 'ATENDIDO POR', M + anchoCaja + 20, y - 8, 7.5, negrita, C.suave);
  lineasCliente.forEach((l, i) =>
    t(page, recortar(l, i === 0 ? negrita : normal, 9, anchoCaja - 16), M + 8, y - 21 - i * 11, 9, i === 0 ? negrita : normal),
  );
  lineasCajero.forEach((l, i) =>
    t(page, recortar(l, i === 0 ? negrita : normal, 9, anchoCaja - 16), M + anchoCaja + 20, y - 21 - i * 11, 9, i === 0 ? negrita : normal),
  );
  y -= altoCaja + 18;

  // ---------------- Tabla de detalle ----------------
  y = dibujarCabeceraTabla(page, y);
  const limiteInferior = M + pieAltura;
  const ordenados = [...detalles].sort((a, b) => a.orden - b.orden);
  ordenados.forEach((d, idx) => {
    const descLineas = envolver(d.nombre_snapshot + (d.tipo_snapshot === 'servicio' ? ' (servicio)' : ''), normal, 8.5, cols[2].w - 8).slice(0, 3);
    const alto = Math.max(1, descLineas.length) * 10.5 + 6;
    if (y - alto < limiteInferior) y = nuevaPagina();
    if (idx % 2 === 1) page.drawRectangle({ x: M, y: y - alto + 9, width: anchoUtil, height: alto, color: C.fondo, opacity: 0.55 });
    const vals: Record<string, string> = {
      cant: qty(d.cantidad),
      cod: d.codigo_snapshot || '',
      pu: moneyPdf(d.precio_unitario_snapshot, sim),
      dsc: num(d.descuento_linea) > 0 ? `-${moneyPdf(d.descuento_linea, sim)}` : '—',
      iva: `${qty(d.impuesto_porcentaje_snapshot)}%`,
      tot: moneyPdf(d.total_linea, sim),
    };
    cols.forEach((c, i) => {
      if (c.k === 'desc') {
        descLineas.forEach((l, j) => t(page, l, colX[i] + 4, y - j * 10.5, 8.5));
      } else if (c.der) {
        textoDerecha(page, recortar(vals[c.k], normal, 8.5, c.w - 6), colX[i] + c.w - 4, y, 8.5, normal, C.texto);
      } else {
        t(page, recortar(vals[c.k], normal, 8, c.w - 6), colX[i] + 4, y, 8, normal, C.suave);
      }
    });
    y -= alto;
  });
  page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 1, color: C.linea });
  y -= 8;

  // ---------------- Totales y pagos ----------------
  const filasTotales: [string, string, boolean?][] = [
    ['Subtotal', moneyPdf(f.subtotal, sim)],
    ['Descuentos', num(f.descuento_total) > 0 ? `-${moneyPdf(f.descuento_total, sim)}` : moneyPdf(0, sim)],
    ['Impuestos', moneyPdf(f.impuestos_total, sim)],
  ];
  if (num(f.cargo_flete) > 0) filasTotales.push(['Flete', moneyPdf(f.cargo_flete, sim)]);
  if (num(f.cargo_servicio) > 0) filasTotales.push(['Cargo por servicio', moneyPdf(f.cargo_servicio, sim)]);
  if (num(f.otros_cargos_monto) > 0) filasTotales.push([f.otros_cargos_label || 'Otros cargos', moneyPdf(f.otros_cargos_monto, sim)]);

  const filasPagos = pagos.map((p) => {
    const extra = [p.referencia ? `Ref: ${p.referencia}` : '', num(p.vuelto) > 0 ? `Recibido ${moneyPdf(p.monto_recibido, sim)}` : '']
      .filter(Boolean)
      .join(' · ');
    return { izq: `${ETIQUETA_METODO[p.metodo] ?? p.metodo}${extra ? ` (${extra})` : ''}`, der: moneyPdf(p.monto_aplicado, sim) };
  });
  const pendiente = Math.max(num(f.total_final) - num(f.monto_pagado), 0);

  const altoTotales = filasTotales.length * 14 + 42;
  const altoPagos = 18 + Math.max(filasPagos.length, 1) * 12 + (num(f.vuelto_total) > 0 ? 12 : 0) + (pendiente > 0 ? 12 : 0);
  if (y - Math.max(altoTotales, altoPagos) < limiteInferior) {
    page = doc.addPage([W, H]);
    y = H - M - 10;
  }

  // Totales (derecha)
  const xTotIzq = W - M - 230;
  let yt = y;
  for (const [l, v] of filasTotales) {
    t(page, l, xTotIzq, yt, 9.5, normal, C.suave);
    textoDerecha(page, v, W - M, yt, 9.5, normal, C.texto);
    yt -= 14;
  }
  page.drawRectangle({ x: xTotIzq - 8, y: yt - 18, width: 238, height: 24, color: C.marca });
  t(page, 'TOTAL', xTotIzq, yt - 10, 12, negrita, C.blanco);
  textoDerecha(page, moneyPdf(f.total_final, sim), W - M - 4, yt - 10, 12, negrita, C.blanco);

  // Pagos (izquierda)
  let yp = y;
  const anchoPagos = xTotIzq - M - 24;
  t(page, 'FORMA DE PAGO', M, yp, 7.5, negrita, C.suave);
  yp -= 13;
  if (!filasPagos.length) {
    t(page, 'Sin pagos registrados', M, yp, 9, normal, C.suave);
    yp -= 12;
  }
  for (const fp of filasPagos) {
    t(page, recortar(fp.izq, normal, 9, anchoPagos - 80), M, yp, 9);
    textoDerecha(page, fp.der, M + anchoPagos, yp, 9, normal, C.texto);
    yp -= 12;
  }
  if (num(f.vuelto_total) > 0) {
    t(page, 'Vuelto entregado', M, yp, 9, negrita);
    textoDerecha(page, moneyPdf(f.vuelto_total, sim), M + anchoPagos, yp, 9, negrita, C.texto);
    yp -= 12;
  }
  if (pendiente > 0) {
    t(page, 'Saldo pendiente', M, yp, 9, negrita, C.rojo);
    textoDerecha(page, moneyPdf(pendiente, sim), M + anchoPagos, yp, 9, negrita, C.rojo);
    yp -= 12;
  }

  y = Math.min(yt - 32, yp) - 14;

  // ---------------- Notas y anulación ----------------
  const bloques: { titulo: string; cuerpo: string; color: RGB }[] = [];
  if (f.notas) bloques.push({ titulo: 'NOTAS', cuerpo: f.notas, color: C.texto });
  if (anulada)
    bloques.push({
      titulo: 'FACTURA ANULADA',
      cuerpo: `Motivo: ${f.motivo_anulacion || '—'} · Anulada por ${f.anulada_por_nombre_snapshot || '—'} el ${fechaHora(f.anulada_at)}`,
      color: C.rojo,
    });
  for (const b of bloques) {
    const lineas = envolver(b.cuerpo, normal, 9, anchoUtil);
    if (y - (lineas.length * 11 + 14) < limiteInferior) {
      page = doc.addPage([W, H]);
      y = H - M - 10;
    }
    t(page, b.titulo, M, y, 7.5, negrita, b.color);
    y -= 12;
    for (const l of lineas) {
      t(page, l, M, y, 9, normal, b.color);
      y -= 11;
    }
    y -= 8;
  }

  // ---------------- Pie y marca de agua en todas las páginas ----------------
  const paginas = doc.getPages();
  paginas.forEach((p, i) => {
    if (anulada) {
      p.drawText('ANULADA', {
        x: W / 2 - 170,
        y: H / 2 - 60,
        size: 90,
        font: negrita,
        color: C.rojo,
        opacity: 0.12,
        rotate: degrees(30),
      });
    }
    p.drawLine({ start: { x: M, y: M + 26 }, end: { x: W - M, y: M + 26 }, thickness: 0.5, color: C.linea });
    if (emp.pie_pagina_factura) {
      const lp = envolver(emp.pie_pagina_factura, normal, 8, anchoUtil).slice(0, 1);
      textoCentro(p, lp[0], W / 2, M + 14, 8, normal, C.suave);
    }
    t(p, `Código de verificación: ${f.codigo_unico}`, M, M, 7.5, negrita, C.suave);
    textoDerecha(p, `Página ${i + 1} de ${paginas.length}`, W - M, M, 7.5, normal, C.suave);
  });

  return bytesABlob(await doc.save());
}

// ============================================================================
//  Ticket 80 mm
// ============================================================================
async function generarTicket(data: FacturaCompleta): Promise<Blob> {
  const lib = await cargarPdfLib();
  const { PDFDocument, StandardFonts } = lib;
  const C = colores(lib);
  const { factura: f, detalles, pagos, cliente } = data;
  const emp = f.empresa_snapshot || {};
  const sim = emp.moneda_simbolo || '₡';

  const doc = await PDFDocument.create();
  doc.setTitle(`Ticket ${f.codigo_unico}`);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await incrustarLogo(doc, emp.logo_url);

  const W = ANCHO_TICKET;
  const M = 10;
  const A = W - M * 2;
  const negro = C.texto;

  type Op = { h: number; draw: (p: PDFPage, y: number) => void };
  const ops: Op[] = [];
  const centro = (s: string, size = 8, font: PDFFont = normal, color: RGB = negro) => {
    for (const l of envolver(s, font, size, A)) {
      ops.push({ h: size + 3, draw: (p, y) => textoCentro(p, l, W / 2, y - size, size, font, color) });
    }
  };
  const izqDer = (izq: string, der: string, size = 8, font: PDFFont = normal, color: RGB = negro) => {
    const anchoDer = font.widthOfTextAtSize(texto(der), size);
    const lineas = envolver(izq, font, size, A - anchoDer - 6);
    lineas.forEach((l, i) =>
      ops.push({
        h: size + 3,
        draw: (p, y) => {
          p.drawText(l, { x: M, y: y - size, size, font, color });
          if (i === 0) textoDerecha(p, der, W - M, y - size, size, font, color);
        },
      }),
    );
  };
  const izq = (s: string, size = 8, font: PDFFont = normal, color: RGB = negro) => {
    for (const l of envolver(s, font, size, A)) ops.push({ h: size + 3, draw: (p, y) => p.drawText(l, { x: M, y: y - size, size, font, color }) });
  };
  const separador = () =>
    ops.push({
      h: 8,
      draw: (p, y) => p.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.6, color: C.suave, dashArray: [2, 2] }),
    });
  const espacio = (h: number) => ops.push({ h, draw: () => undefined });

  if (logo) {
    const dims = logo.scaleToFit(110, 55);
    ops.push({ h: dims.height + 6, draw: (p, y) => p.drawImage(logo, { x: (W - dims.width) / 2, y: y - dims.height, width: dims.width, height: dims.height }) });
  }
  centro(emp.nombre || 'Empresa', 11, negrita);
  if (emp.identificacion_fiscal) centro(`Céd./ID: ${emp.identificacion_fiscal}`, 7.5);
  if (emp.direccion) centro(emp.direccion, 7.5);
  if (emp.telefono) centro(`Tel: ${emp.telefono}`, 7.5);
  if (emp.correo) centro(emp.correo, 7.5);
  separador();
  centro('FACTURA', 10, negrita);
  centro(f.codigo_unico, 9, negrita);
  centro(fechaHora(f.created_at), 7.5);
  if (f.estado === 'anulada') centro('*** ANULADA ***', 10, negrita, C.rojo);
  separador();
  izq(`Cliente: ${f.cliente_nombre_snapshot}`, 7.5);
  if (cliente?.identificacion) izq(`ID: ${cliente.identificacion}`, 7.5);
  izq(`Cajero: ${f.cajero_nombre_snapshot}`, 7.5);
  separador();

  for (const d of [...detalles].sort((a, b) => a.orden - b.orden)) {
    izq(d.nombre_snapshot, 8, negrita);
    izqDer(`${qty(d.cantidad)} x ${moneyPdf(d.precio_unitario_snapshot, sim)}${num(d.impuesto_porcentaje_snapshot) > 0 ? ` +${qty(d.impuesto_porcentaje_snapshot)}%` : ''}`, moneyPdf(d.total_linea, sim), 7.5);
    if (num(d.descuento_linea) > 0) izqDer('  Descuento', `-${moneyPdf(d.descuento_linea, sim)}`, 7, normal, C.suave);
    espacio(2);
  }
  separador();
  izqDer('Subtotal', moneyPdf(f.subtotal, sim));
  if (num(f.descuento_total) > 0) izqDer('Descuentos', `-${moneyPdf(f.descuento_total, sim)}`);
  izqDer('Impuestos', moneyPdf(f.impuestos_total, sim));
  if (num(f.cargo_flete) > 0) izqDer('Flete', moneyPdf(f.cargo_flete, sim));
  if (num(f.cargo_servicio) > 0) izqDer('Servicio', moneyPdf(f.cargo_servicio, sim));
  if (num(f.otros_cargos_monto) > 0) izqDer(f.otros_cargos_label || 'Otros cargos', moneyPdf(f.otros_cargos_monto, sim));
  espacio(2);
  izqDer('TOTAL', moneyPdf(f.total_final, sim), 11, negrita);
  separador();
  for (const p of pagos) {
    izqDer(`${ETIQUETA_METODO[p.metodo] ?? p.metodo}${p.referencia ? ` (${p.referencia})` : ''}`, moneyPdf(p.monto_recibido, sim), 7.5);
  }
  if (num(f.vuelto_total) > 0) izqDer('Vuelto', moneyPdf(f.vuelto_total, sim), 9, negrita);
  const pendiente = Math.max(num(f.total_final) - num(f.monto_pagado), 0);
  if (pendiente > 0) izqDer('Saldo pendiente', moneyPdf(pendiente, sim), 8, negrita, C.rojo);
  if (f.notas) {
    separador();
    izq(`Notas: ${f.notas}`, 7.5);
  }
  if (f.estado === 'anulada') {
    separador();
    izq(`Anulada: ${f.motivo_anulacion || ''}`, 7.5, normal, C.rojo);
  }
  separador();
  if (emp.pie_pagina_factura) centro(emp.pie_pagina_factura, 7.5);
  centro(`Verificación: ${f.codigo_unico}`, 7, negrita, C.suave);
  espacio(6);

  const H = Math.max(ops.reduce((a, o) => a + o.h, 0) + M * 2, 200);
  const page = doc.addPage([W, H]);
  let y = H - M;
  for (const o of ops) {
    o.draw(page, y);
    y -= o.h;
  }
  return bytesABlob(await doc.save());
}
