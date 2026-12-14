import type { PDFFont, RGB } from 'pdf-lib';
import { fechaHora, num } from '../format';
import type { Empresa, ResumenCaja } from '../types';
import { TAMANOS, bytesABlob, cargarPdfLib, colores, envolver, incrustarLogo, moneyPdf, texto, textoDerecha } from './common';

/** PDF del arqueo / cierre de caja (formato Carta). */
export async function generarCierrePdf(r: ResumenCaja, empresa: Pick<Empresa, 'nombre' | 'identificacion_fiscal' | 'logo_url' | 'direccion' | 'telefono' | 'moneda_simbolo'>): Promise<Blob> {
  const lib = await cargarPdfLib();
  const { PDFDocument, StandardFonts } = lib;
  const C = colores(lib);
  const sim = empresa.moneda_simbolo || '₡';

  const doc = await PDFDocument.create();
  doc.setTitle(`Cierre de caja ${fechaHora(r.fecha_apertura)}`);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await incrustarLogo(doc, empresa.logo_url);

  const [W, H] = TAMANOS.carta;
  const M = 48;
  const page = doc.addPage([W, H]);
  const t = (s: string, x: number, y: number, size: number, font: PDFFont = normal, color: RGB = C.texto) =>
    page.drawText(texto(s), { x, y, size, font, color });

  let y = H - M;
  let xt = M;
  if (logo) {
    const d = logo.scaleToFit(64, 52);
    page.drawImage(logo, { x: M, y: y - d.height, width: d.width, height: d.height });
    xt = M + d.width + 12;
  }
  t(empresa.nombre, xt, y - 14, 14, negrita);
  const info = [empresa.identificacion_fiscal ? `ID fiscal: ${empresa.identificacion_fiscal}` : '', empresa.direccion || '', empresa.telefono ? `Tel: ${empresa.telefono}` : ''].filter(Boolean);
  info.forEach((l, i) => t(l, xt, y - 28 - i * 11, 8.5, normal, C.suave));
  textoDerecha(page, 'CIERRE DE CAJA', W - M, y - 14, 16, negrita, C.marca);
  textoDerecha(page, r.estado === 'cerrado' ? 'Arqueo cerrado' : 'Turno ABIERTO (vista previa)', W - M, y - 30, 9, negrita, r.estado === 'cerrado' ? C.suave : C.rojo);
  y -= 72;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: C.linea });
  y -= 22;

  // Datos del turno
  const col2 = W / 2 + 10;
  const par = (l: string, v: string, x: number, yy: number) => {
    t(l, x, yy, 8, negrita, C.suave);
    t(v, x, yy - 12, 10);
  };
  par('APERTURA', `${fechaHora(r.fecha_apertura)} · ${r.usuario_apertura_nombre_snapshot}`, M, y);
  par('CIERRE', r.fecha_cierre ? `${fechaHora(r.fecha_cierre)} · ${r.usuario_cierre_nombre_snapshot ?? ''}` : '—', col2, y);
  y -= 36;
  par('FACTURAS EMITIDAS', String(num(r.cantidad_facturas)), M, y);
  par('FACTURAS ANULADAS', String(num(r.cantidad_anuladas)), col2, y);
  y -= 40;

  // Tabla por método
  const fila = (l: string, v: string, opts: { negrita?: boolean; color?: RGB; fondo?: boolean } = {}) => {
    if (opts.fondo) page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: C.fondo });
    t(l, M + 8, y, 10, opts.negrita ? negrita : normal, opts.color ?? C.texto);
    textoDerecha(page, v, W - M - 8, y, 10, opts.negrita ? negrita : normal, opts.color ?? C.texto);
    y -= 20;
  };
  t('VENTAS POR MÉTODO DE PAGO (sistema)', M, y, 8.5, negrita, C.marca);
  y -= 18;
  fila('Efectivo', moneyPdf(r.total_efectivo_sistema, sim));
  fila('Tarjeta', moneyPdf(r.total_tarjeta_sistema, sim));
  fila('SINPE Móvil', moneyPdf(r.total_sinpe_sistema, sim));
  fila('Transferencia', moneyPdf(r.total_transferencia_sistema, sim));
  fila('Otro', moneyPdf(r.total_otro_sistema, sim));
  const cobrado =
    num(r.total_efectivo_sistema) + num(r.total_tarjeta_sistema) + num(r.total_sinpe_sistema) + num(r.total_transferencia_sistema) + num(r.total_otro_sistema);
  fila('Total cobrado', moneyPdf(cobrado, sim), { negrita: true, fondo: true });
  y -= 6;
  fila('Ventas válidas (total facturado)', moneyPdf(r.total_ventas_brutas, sim), { negrita: true });
  fila('Anulaciones del turno', moneyPdf(r.total_anulaciones, sim), { color: C.rojo });
  if (num(r.saldo_pendiente_cobro) > 0) fila('Saldo pendiente de cobro (crédito)', moneyPdf(r.saldo_pendiente_cobro, sim));
  y -= 10;

  // Arqueo de efectivo
  t('ARQUEO DE EFECTIVO', M, y, 8.5, negrita, C.marca);
  y -= 18;
  fila('Fondo inicial', moneyPdf(r.monto_inicial_efectivo, sim));
  fila('+ Efectivo de ventas', moneyPdf(r.total_efectivo_sistema, sim));
  fila('= Efectivo esperado en caja', moneyPdf(r.efectivo_esperado, sim), { negrita: true, fondo: true });
  if (r.efectivo_contado_fisico !== null && r.efectivo_contado_fisico !== undefined) {
    fila('Efectivo contado físicamente', moneyPdf(r.efectivo_contado_fisico, sim), { negrita: true });
    const dif = num(r.diferencia_efectivo);
    const etiqueta = dif === 0 ? 'Caja cuadrada' : dif > 0 ? 'Sobrante' : 'Faltante';
    fila(`Diferencia (${etiqueta})`, moneyPdf(dif, sim), { negrita: true, color: dif === 0 ? C.verde : C.rojo, fondo: true });
  }
  y -= 8;

  if (r.observaciones) {
    t('OBSERVACIONES', M, y, 8.5, negrita, C.marca);
    y -= 14;
    for (const l of envolver(r.observaciones, normal, 9.5, W - 2 * M).slice(0, 8)) {
      t(l, M, y, 9.5);
      y -= 12;
    }
  }

  // Firmas
  const yf = Math.max(M + 50, Math.min(y - 50, 150));
  const anchoF = (W - 2 * M - 40) / 2;
  page.drawLine({ start: { x: M, y: yf }, end: { x: M + anchoF, y: yf }, thickness: 0.8, color: C.suave });
  page.drawLine({ start: { x: W - M - anchoF, y: yf }, end: { x: W - M, y: yf }, thickness: 0.8, color: C.suave });
  t('Firma cajero(a)', M, yf - 12, 8.5, normal, C.suave);
  t('Firma supervisor(a)', W - M - anchoF, yf - 12, 8.5, normal, C.suave);

  t(`Generado: ${fechaHora(new Date().toISOString())} · ID cierre: ${r.id}`, M, M - 16, 7, normal, C.suave);
  return bytesABlob(await doc.save());
}
