/** Convierte cualquier valor (número, string numérico, null) a número finito. */
export function num(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/**
 * Redondeo a 2 decimales "mitad lejos de cero" (igual que round() de PostgreSQL
 * para numeric), tolerante a errores de coma flotante.
 */
export function r2(v: number): number {
  const s = v < 0 ? -1 : 1;
  return (s * Math.round(Math.abs(v) * 100 + 1e-6)) / 100;
}

export function r3(v: number): number {
  const s = v < 0 ? -1 : 1;
  return (s * Math.round(Math.abs(v) * 1000 + 1e-6)) / 1000;
}

const fmt2 = new Intl.NumberFormat('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQ = new Intl.NumberFormat('es-CR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });

export function money(v: unknown, simbolo = '₡'): string {
  const n = num(v);
  const signo = n < 0 ? '-' : '';
  return `${signo}${simbolo}${fmt2.format(Math.abs(n))}`;
}

export function qty(v: unknown): string {
  return fmtQ.format(num(v));
}

export function pct(v: unknown): string {
  return `${fmtQ.format(num(v))}%`;
}

export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-CR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** yyyy-mm-dd en hora local (para inputs type=date). */
export function isoDiaLocal(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Inicio del día local (yyyy-mm-dd) como ISO UTC. */
export function inicioDia(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).toISOString();
}

/** Inicio del día siguiente (límite exclusivo) como ISO UTC. */
export function finDiaExclusivo(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(y, (m || 1) - 1, (d || 1) + 1, 0, 0, 0, 0).toISOString();
}

/** Texto seguro para filtros `or()` de PostgREST (quita caracteres reservados). */
export function textoBusqueda(q: string): string {
  return q.replace(/[,()%*\\:"']/g, ' ').trim().slice(0, 60);
}

export function nuevoId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* sin crypto.randomUUID (contexto no seguro) */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
