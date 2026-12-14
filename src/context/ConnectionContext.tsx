/**
 * Estado de conexión: red del dispositivo + estado del servidor Supabase.
 * Si el proyecto gratuito estaba pausado/dormido, la primera petición tarda:
 * mostramos "El servidor está despertando…" y reintentamos con espera progresiva.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { configuracionFaltante, supabase } from '../lib/supabase';

export type EstadoServidor = 'verificando' | 'ok' | 'despertando' | 'caido';
export type EstadoRealtime = 'conectando' | 'conectado' | 'desconectado';

interface ConnectionApi {
  enLinea: boolean;
  servidor: EstadoServidor;
  realtime: EstadoRealtime;
  setRealtime: (e: EstadoRealtime) => void;
  verificar: () => void;
}

const Ctx = createContext<ConnectionApi | null>(null);

const UMBRAL_LENTO_MS = 2500;

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [enLinea, setEnLinea] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [servidor, setServidor] = useState<EstadoServidor>('verificando');
  const [realtime, setRealtime] = useState<EstadoRealtime>('conectando');
  const intento = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enCurso = useRef(false);

  const verificar = useCallback(async () => {
    if (configuracionFaltante || enCurso.current) return;
    enCurso.current = true;
    if (timer.current) clearTimeout(timer.current);
    const lento = setTimeout(() => setServidor((s) => (s === 'ok' ? s : 'despertando')), UMBRAL_LENTO_MS);
    try {
      const { error } = await supabase.rpc('ping_heartbeat', { p_source: 'app' });
      clearTimeout(lento);
      if (error) throw error;
      intento.current = 0;
      setServidor('ok');
    } catch {
      clearTimeout(lento);
      intento.current += 1;
      // Mientras el proyecto despierta (hasta ~1-2 min) seguimos mostrando "despertando"
      setServidor(intento.current <= 6 ? 'despertando' : 'caido');
      const espera = Math.min(30_000, 2000 * 2 ** Math.min(intento.current, 4));
      timer.current = setTimeout(() => {
        void verificar();
      }, espera);
    } finally {
      enCurso.current = false;
    }
  }, []);

  useEffect(() => {
    void verificar();
    const on = () => {
      setEnLinea(true);
      void verificar();
    };
    const off = () => setEnLinea(false);
    const vis = () => {
      if (document.visibilityState === 'visible') void verificar();
    };
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', vis);
    // Latido cada 10 minutos mientras la app esté abierta
    const latido = setInterval(() => {
      if (document.visibilityState === 'visible') void verificar();
    }, 10 * 60 * 1000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', vis);
      clearInterval(latido);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [verificar]);

  const api = useMemo<ConnectionApi>(
    () => ({ enLinea, servidor, realtime, setRealtime, verificar: () => void verificar() }),
    [enLinea, servidor, realtime, verificar],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useConexion(): ConnectionApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConexion debe usarse dentro de ConnectionProvider');
  return c;
}
