import { createClient } from '@supabase/supabase-js';

// Credenciales del proyecto. La Publishable key es pública por diseño (los datos los protege RLS),
// por eso puede ir en el código. Si defines VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, tienen prioridad.
const URL_POR_DEFECTO = 'https://ohnpbqvrejnqbpjntpyu.supabase.co';
const CLAVE_POR_DEFECTO = 'sb_publishable_UE8N2AQrzB0203xlvdelJw_Qw1FYkbj';

const url = ((import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || URL_POR_DEFECTO).trim();
const anonKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || CLAVE_POR_DEFECTO).trim();

/** true cuando faltan las variables de entorno (se muestra una pantalla de ayuda). */
export const configuracionFaltante = !url || !anonKey;

export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'falta-configurar', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: { eventsPerSecond: 10 },
  },
});

export const BUCKET_LOGOS = 'logos';

/** Zona horaria usada para agrupar reportes por día. */
export const ZONA_HORARIA: string =
  (import.meta.env.VITE_TZ as string | undefined) ||
  (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Costa_Rica';
    } catch {
      return 'America/Costa_Rica';
    }
  })();
