import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { check, mensajeError } from '../lib/errors';
import { configuracionFaltante, supabase } from '../lib/supabase';
import type { Empresa, Perfil, Rol } from '../lib/types';

interface AuthApi {
  session: Session | null;
  perfil: Perfil | null;
  empresa: Empresa | null;
  cargando: boolean;
  errorCarga: string | null;
  recuperandoClave: boolean;
  setRecuperandoClave: (v: boolean) => void;
  recargar: () => Promise<void>;
  setEmpresa: (e: Empresa) => void;
  salir: () => Promise<void>;
  puede: (...roles: Rol[]) => boolean;
}

const Ctx = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [recuperandoClave, setRecuperandoClave] = useState(false);
  const uidCargado = useRef<string | null>(null);

  const cargarPerfil = useCallback(async (uid: string) => {
    setErrorCarga(null);
    try {
      const p = check(await supabase.from('perfiles_usuarios').select('*').eq('id', uid).maybeSingle()) as Perfil | null;
      setPerfil(p);
      if (p) {
        const e = check(await supabase.from('empresas').select('*').eq('id', p.empresa_id).maybeSingle()) as Empresa | null;
        setEmpresa(e);
      } else {
        setEmpresa(null);
      }
      uidCargado.current = uid;
    } catch (e) {
      setErrorCarga(e instanceof Error ? e.message : mensajeError(e));
    }
  }, []);

  useEffect(() => {
    if (configuracionFaltante) {
      setCargando(false);
      return;
    }
    let activo = true;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!activo) return;
      setSession(data.session);
      if (data.session) await cargarPerfil(data.session.user.id);
      if (activo) setCargando(false);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((evento: AuthChangeEvent, s: Session | null) => {
      setSession(s);
      if (evento === 'PASSWORD_RECOVERY') setRecuperandoClave(true);
      if (evento === 'SIGNED_OUT') {
        setPerfil(null);
        setEmpresa(null);
        uidCargado.current = null;
        return;
      }
      // Cargar perfil solo cuando cambia el usuario (no en cada refresco de token).
      // Se difiere para no llamar a Supabase dentro del callback de auth.
      if (s && s.user.id !== uidCargado.current) {
        setTimeout(() => {
          setCargando(true);
          void cargarPerfil(s.user.id).finally(() => setCargando(false));
        }, 0);
      }
    });
    return () => {
      activo = false;
      sub.subscription.unsubscribe();
    };
  }, [cargarPerfil]);

  const recargar = useCallback(async () => {
    const uid = session?.user.id;
    if (uid) await cargarPerfil(uid);
  }, [session, cargarPerfil]);

  const salir = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } finally {
      setSession(null);
      setPerfil(null);
      setEmpresa(null);
      uidCargado.current = null;
    }
  }, []);

  const puede = useCallback((...roles: Rol[]) => !!perfil && perfil.activo && roles.includes(perfil.rol), [perfil]);

  const api = useMemo<AuthApi>(
    () => ({
      session,
      perfil,
      empresa,
      cargando,
      errorCarga,
      recuperandoClave,
      setRecuperandoClave,
      recargar,
      setEmpresa,
      salir,
      puede,
    }),
    [session, perfil, empresa, cargando, errorCarga, recuperandoClave, recargar, salir, puede],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return c;
}

/** Para componentes que solo se montan con empresa cargada. */
export function useEmpresa(): { empresa: Empresa; perfil: Perfil } {
  const { empresa, perfil } = useAuth();
  if (!empresa || !perfil) throw new Error('No hay empresa cargada');
  return { empresa, perfil };
}
