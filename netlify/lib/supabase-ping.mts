// Utilidad compartida por las funciones de Netlify: llama a la RPC ping_heartbeat.
declare const process: { env: Record<string, string | undefined> };

export interface ResultadoPing {
  ok: boolean;
  status: number;
  latencia_ms: number;
  respuesta?: unknown;
  error?: string;
}

export async function pingSupabase(source: string): Promise<ResultadoPing> {
  // Mismas credenciales públicas que la app (las variables de entorno, si existen, tienen prioridad)
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ohnpbqvrejnqbpjntpyu.supabase.co').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_UE8N2AQrzB0203xlvdelJw_Qw1FYkbj';
  if (!url || !key) {
    return { ok: false, status: 500, latencia_ms: 0, error: 'Faltan las variables SUPABASE_URL / SUPABASE_ANON_KEY (o VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).' };
  }
  const t0 = Date.now();
  // Hasta 3 intentos: si el proyecto estaba dormido, la primera llamada puede tardar.
  let ultimoError = '';
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/ping_heartbeat`, {
        method: 'POST',
        // Claves nuevas (sb_publishable_…) van solo en "apikey"; las anon antiguas (JWT eyJ…) también en Authorization
        headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_source: source }),
        signal: AbortSignal.timeout(25_000),
      });
      const texto = await r.text();
      let respuesta: unknown = texto;
      try {
        respuesta = JSON.parse(texto);
      } catch {
        /* texto plano */
      }
      if (r.ok) return { ok: true, status: r.status, latencia_ms: Date.now() - t0, respuesta };
      ultimoError = `HTTP ${r.status}: ${texto.slice(0, 300)}`;
      if (r.status < 500) break; // errores 4xx no se arreglan reintentando
    } catch (e) {
      ultimoError = e instanceof Error ? e.message : String(e);
    }
    await new Promise((res) => setTimeout(res, 3000 * intento));
  }
  return { ok: false, status: 502, latencia_ms: Date.now() - t0, error: ultimoError };
}
