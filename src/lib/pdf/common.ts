import type { PDFDocument, PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { money, num } from '../format';

export type FormatoPdf = 'carta' | 'a4' | 'ticket';

export const TAMANOS: Record<'carta' | 'a4', [number, number]> = {
  carta: [612, 792],
  a4: [595.28, 841.89],
};
/** 80 mm en puntos PDF */
export const ANCHO_TICKET = 226.77;

export type PdfLib = typeof import('pdf-lib');

let pdfLibPromise: Promise<PdfLib> | null = null;
/** Carga diferida de pdf-lib (solo cuando se genera un PDF). */
export function cargarPdfLib(): Promise<PdfLib> {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

// Caracteres soportados por WinAnsi (fuentes estándar del PDF)
const EXTRA_WINANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const REEMPLAZOS: Record<string, string> = {
  '₡': '¢',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  '\t': ' ',
  '≥': '>=',
  '≤': '<=',
  '×': 'x',
  '✓': 'v',
};

/** Deja el texto apto para fuentes estándar del PDF (₡ se imprime como ¢). */
export function texto(s: unknown): string {
  const str = s === null || s === undefined ? '' : String(s);
  let out = '';
  for (const ch of str) {
    const r = REEMPLAZOS[ch];
    if (r !== undefined) {
      out += r;
      continue;
    }
    const c = ch.codePointAt(0) ?? 0;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || EXTRA_WINANSI.includes(ch)) out += ch;
    else if (ch === '\n' || ch === '\r') out += ' ';
    else {
      const sinTilde = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      const c2 = sinTilde.codePointAt(0) ?? 0;
      out += c2 >= 0x20 && c2 <= 0x7e ? sinTilde : '?';
    }
  }
  return out;
}

export function moneyPdf(v: unknown, simbolo: string): string {
  return texto(money(num(v), simbolo));
}

/** Parte un texto en líneas que caben en `ancho`. */
export function envolver(t: string, font: PDFFont, size: number, ancho: number): string[] {
  const limpio = texto(t);
  if (!limpio) return [''];
  const palabras = limpio.split(/\s+/);
  const lineas: string[] = [];
  let actual = '';
  const cabe = (s: string) => font.widthOfTextAtSize(s, size) <= ancho;
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (cabe(prueba)) {
      actual = prueba;
      continue;
    }
    if (actual) lineas.push(actual);
    if (cabe(p)) {
      actual = p;
    } else {
      // palabra más ancha que la columna: cortar por caracteres
      let trozo = '';
      for (const ch of p) {
        if (cabe(trozo + ch)) trozo += ch;
        else {
          lineas.push(trozo);
          trozo = ch;
        }
      }
      actual = trozo;
    }
  }
  if (actual) lineas.push(actual);
  return lineas.length ? lineas : [''];
}

export function recortar(t: string, font: PDFFont, size: number, ancho: number): string {
  let s = texto(t);
  if (font.widthOfTextAtSize(s, size) <= ancho) return s;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}…`, size) > ancho) s = s.slice(0, -1);
  return `${s}…`;
}

/** Descarga el logo y lo incrusta (PNG/JPG directo; WEBP u otros se convierten a PNG). */
export async function incrustarLogo(doc: PDFDocument, url: string | null | undefined): Promise<PDFImage | null> {
  if (!url) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal, cache: 'force-cache' });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return await doc.embedPng(buf);
    if (buf[0] === 0xff && buf[1] === 0xd8) return await doc.embedJpg(buf);
    const png = await convertirAPng(new Blob([buf]));
    return png ? await doc.embedPng(png) : null;
  } catch {
    return null; // sin logo si falla (CORS, red, formato)
  }
}

async function convertirAPng(blob: Blob): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  try {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export interface Fuentes {
  normal: PDFFont;
  negrita: PDFFont;
}

export interface Colores {
  texto: RGB;
  suave: RGB;
  linea: RGB;
  fondo: RGB;
  marca: RGB;
  rojo: RGB;
  verde: RGB;
  blanco: RGB;
}

export function colores(lib: PdfLib): Colores {
  const { rgb } = lib;
  return {
    texto: rgb(0.09, 0.11, 0.15),
    suave: rgb(0.39, 0.45, 0.53),
    linea: rgb(0.85, 0.87, 0.9),
    fondo: rgb(0.95, 0.96, 0.97),
    marca: rgb(0.06, 0.46, 0.43),
    rojo: rgb(0.8, 0.12, 0.12),
    verde: rgb(0.05, 0.5, 0.25),
    blanco: rgb(1, 1, 1),
  };
}

/** Texto alineado a la derecha. */
export function textoDerecha(page: PDFPage, t: string, xDerecha: number, y: number, size: number, font: PDFFont, color: RGB) {
  const s = texto(t);
  page.drawText(s, { x: xDerecha - font.widthOfTextAtSize(s, size), y, size, font, color });
}

export function textoCentro(page: PDFPage, t: string, xCentro: number, y: number, size: number, font: PDFFont, color: RGB) {
  const s = texto(t);
  page.drawText(s, { x: xCentro - font.widthOfTextAtSize(s, size) / 2, y, size, font, color });
}

export function bytesABlob(bytes: Uint8Array): Blob {
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  return new Blob([copia.buffer], { type: 'application/pdf' });
}
