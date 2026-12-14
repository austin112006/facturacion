/** Exportación a CSV (UTF-8 con BOM) y a Excel (SpreadsheetML .xls, varias hojas). */

export type Celda = string | number | boolean | null | undefined;

export interface Hoja {
  nombre: string;
  encabezados: string[];
  filas: Celda[][];
}

function descargar(blob: Blob, nombreArchivo: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function descargarBlob(blob: Blob, nombreArchivo: string): void {
  descargar(blob, nombreArchivo);
}

function csvCelda(v: Celda): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? String(v) : String(v);
  if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportarCSV(nombreArchivo: string, encabezados: string[], filas: Celda[][]): void {
  const lineas = [encabezados.map(csvCelda).join(','), ...filas.map((f) => f.map(csvCelda).join(','))];
  const blob = new Blob(['﻿' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  descargar(blob, nombreArchivo.endsWith('.csv') ? nombreArchivo : `${nombreArchivo}.csv`);
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function nombreHoja(n: string, usados: Set<string>): string {
  let base = n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Hoja';
  let nombre = base;
  let i = 2;
  while (usados.has(nombre.toLowerCase())) {
    const suf = ` (${i++})`;
    nombre = base.slice(0, 31 - suf.length) + suf;
  }
  usados.add(nombre.toLowerCase());
  return nombre;
}

/** Genera un libro de Excel (XML 2003) que Excel, LibreOffice y Google Sheets abren directamente. */
export function exportarExcel(nombreArchivo: string, hojas: Hoja[]): void {
  const usados = new Set<string>();
  const celda = (v: Celda, estilo?: string) => {
    const st = estilo ? ` ss:StyleID="${estilo}"` : '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<Cell${st}><Data ss:Type="Number">${v}</Data></Cell>`;
    if (typeof v === 'boolean') return `<Cell${st}><Data ss:Type="String">${v ? 'Sí' : 'No'}</Data></Cell>`;
    return `<Cell${st}><Data ss:Type="String">${xmlEsc(v === null || v === undefined ? '' : String(v))}</Data></Cell>`;
  };
  const xmlHojas = hojas
    .map((h) => {
      const filas = [
        `<Row>${h.encabezados.map((e) => celda(e, 'enc')).join('')}</Row>`,
        ...h.filas.map((f) => `<Row>${f.map((c) => celda(c)).join('')}</Row>`),
      ].join('');
      return `<Worksheet ss:Name="${xmlEsc(nombreHoja(h.nombre, usados))}"><Table>${filas}</Table></Worksheet>`;
    })
    .join('');
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Styles><Style ss:ID="enc"><Font ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style></Styles>` +
    xmlHojas +
    `</Workbook>`;
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  descargar(blob, nombreArchivo.endsWith('.xls') ? nombreArchivo : `${nombreArchivo}.xls`);
}

export function sufijoFecha(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
