// Endpoint de salud: GET /api/health  (también /.netlify/functions/health)
// Registra un latido en system_heartbeat y responde el estado de la base de datos.
// Útil para monitores externos (UptimeRobot, cron-job.org, Better Stack…).
import { pingSupabase } from '../lib/supabase-ping.mts';

export default async (): Promise<Response> => {
  const r = await pingSupabase('netlify-health');
  return new Response(JSON.stringify({ servicio: 'pos', fecha: new Date().toISOString(), ...r }), {
    status: r.ok ? 200 : 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
};
