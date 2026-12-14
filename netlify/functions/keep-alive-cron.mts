// Función PROGRAMADA de Netlify (Scheduled Function): cada 12 horas hace una
// operación ligera de escritura en Supabase (upsert en system_heartbeat) para
// evitar que el proyecto del plan gratuito se pause por inactividad.
import { pingSupabase } from '../lib/supabase-ping.mts';

export default async (): Promise<Response> => {
  const r = await pingSupabase('netlify-cron');
  console.log(`[keep-alive] ${r.ok ? 'OK' : 'FALLÓ'} · status ${r.status} · ${r.latencia_ms} ms${r.error ? ` · ${r.error}` : ''}`);
  return new Response(JSON.stringify(r), { status: r.ok ? 200 : 502 });
};

export const config = {
  schedule: '0 */12 * * *',
};
