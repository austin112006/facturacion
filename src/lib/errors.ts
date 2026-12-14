/** Traduce errores de red / Supabase / PostgreSQL a mensajes claros en español. */
export interface ErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
  name?: string;
}

export function esErrorDeRed(e: unknown): boolean {
  const msg = String((e as ErrorLike)?.message ?? e ?? '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('fetch failed') ||
    msg.includes('the internet connection appears to be offline') ||
    msg.includes('tiempo de espera') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  );
}

export function mensajeError(e: unknown): string {
  if (!e) return 'Ocurrió un error desconocido.';
  if (typeof e === 'string') return e;
  const err = e as ErrorLike;
  const msg = err.message ?? '';
  const code = err.code ?? '';

  if (esErrorDeRed(e)) {
    return 'No hay conexión con el servidor. Verifica tu internet e inténtalo de nuevo.';
  }

  // Autenticación (Supabase Auth)
  if (/invalid login credentials/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(msg)) return 'Debes confirmar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.';
  if (/user already registered/i.test(msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (/password should be at least/i.test(msg)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/rate limit|too many requests/i.test(msg) || err.status === 429)
    return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
  if (/jwt expired|invalid jwt|refresh token/i.test(msg)) return 'Tu sesión expiró. Inicia sesión nuevamente.';
  if (/unable to validate email address|invalid email/i.test(msg)) return 'El correo no es válido.';

  // PostgreSQL
  if (code === '23505') {
    if (/sku/i.test(msg)) return 'Ya existe un artículo con ese código SKU.';
    if (/barras/i.test(msg)) return 'Ya existe un artículo con ese código de barras.';
    if (/identificacion/i.test(msg)) return 'Ya existe un cliente con esa identificación.';
    return 'Ya existe un registro con esos datos.';
  }
  if (code === '23503') return 'El registro está relacionado con otros datos y no se puede completar la acción.';
  if (code === '23514') return 'Algún valor está fuera del rango permitido (revisa montos y porcentajes).';
  if (code === '22P02') return 'Hay un valor con formato inválido.';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
    if (msg && !/row-level security|permission denied/i.test(msg)) return msg;
    return 'No tienes permiso para realizar esta acción.';
  }
  if (code === 'PGRST116') return 'No se encontró el registro solicitado.';
  if (code === 'PGRST301') return 'Tu sesión expiró. Inicia sesión nuevamente.';
  if (code === 'PGRST202') return 'La base de datos no tiene esta función. ¿Ejecutaste el script SQL completo?';
  if (code === '42P01' || code === 'PGRST205') return 'Falta una tabla en la base de datos. Ejecuta el script SQL de instalación.';
  if (/payload too large|exceeded the maximum allowed size/i.test(msg)) return 'El archivo es demasiado grande (máximo 2 MB).';
  if (/mime type/i.test(msg)) return 'Formato de archivo no permitido. Usa PNG, JPG o WEBP.';

  // P0001: mensajes propios (ya en español) de las funciones SQL
  if (msg) return msg;
  return 'Ocurrió un error inesperado.';
}

/** Lanza un Error con mensaje en español si la respuesta de Supabase trae error. */
export function check<T>(res: { data: T; error: unknown }): T {
  if (res.error) {
    const e = new Error(mensajeError(res.error)) as Error & { original?: unknown; red?: boolean };
    e.original = res.error;
    e.red = esErrorDeRed(res.error);
    throw e;
  }
  return res.data;
}

/** Rechaza la promesa si tarda más de `ms`. */
export function conTimeout<T>(p: PromiseLike<T>, ms: number, mensaje = 'Se agotó el tiempo de espera del servidor.'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(mensaje)), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
