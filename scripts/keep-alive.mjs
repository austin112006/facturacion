#!/usr/bin/env node
// Keep-alive manual / para cron del sistema:  npm run keepalive
// Lee SUPABASE_URL/SUPABASE_ANON_KEY (o VITE_*) del entorno o de .env.local / .env
// Ejemplo de crontab (cada 12 h):  0 */12 * * * cd /ruta/proyecto && /usr/bin/node scripts/keep-alive.mjs
import { existsSync, readFileSync } from 'node:fs';

for (const archivo of ['.env.local', '.env']) {
  if (!existsSync(archivo)) continue;
  for (const linea of readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://ohnpbqvrejnqbpjntpyu.supabase.co').replace(/\/+$/, '');
const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_UE8N2AQrzB0203xlvdelJw_Qw1FYkbj';
if (!url || !key) {
  console.error('Faltan SUPABASE_URL / SUPABASE_ANON_KEY (o VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
  process.exit(1);
}

const t0 = Date.now();
try {
  const r = await fetch(`${url}/rest/v1/rpc/ping_heartbeat`, {
    method: 'POST',
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_source: 'script-local' }),
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await r.text();
  console.log(`${r.ok ? '✔' : '✖'} HTTP ${r.status} en ${Date.now() - t0} ms → ${texto}`);
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  console.error('✖ Error de red:', e instanceof Error ? e.message : e);
  process.exit(1);
}
