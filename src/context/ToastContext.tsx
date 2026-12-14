import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { FiAlertTriangle, FiCheckCircle, FiInfo, FiX } from 'react-icons/fi';
import { mensajeError } from '../lib/errors';

type Tipo = 'ok' | 'error' | 'info';
interface Toast {
  id: number;
  tipo: Tipo;
  texto: string;
}

interface ToastApi {
  ok: (texto: string) => void;
  error: (e: unknown) => void;
  info: (texto: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const sig = useRef(1);

  const quitar = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const agregar = useCallback(
    (tipo: Tipo, texto: string) => {
      const id = sig.current++;
      setToasts((t) => [...t.slice(-3), { id, tipo, texto }]);
      setTimeout(() => quitar(id), tipo === 'error' ? 7000 : 3500);
    },
    [quitar],
  );

  const api = useMemo<ToastApi>(
    () => ({
      ok: (t) => agregar('ok', t),
      error: (e) => agregar('error', mensajeError(e)),
      info: (t) => agregar('info', t),
    }),
    [agregar],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-2 z-[70] flex flex-col items-center gap-2 px-3 md:inset-x-auto md:bottom-4 md:right-4 md:top-auto md:items-end">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tipo === 'error' ? 'alert' : 'status'}
            className={`animar-aparecer pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ring-1 ${
              t.tipo === 'ok'
                ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                : t.tipo === 'error'
                  ? 'bg-red-50 text-red-900 ring-red-200'
                  : 'bg-slate-800 text-white ring-slate-700'
            }`}
          >
            <span className="mt-0.5 shrink-0">
              {t.tipo === 'ok' ? <FiCheckCircle /> : t.tipo === 'error' ? <FiAlertTriangle /> : <FiInfo />}
            </span>
            <span className="flex-1">{t.texto}</span>
            <button onClick={() => quitar(t.id)} className="shrink-0 opacity-60 hover:opacity-100" aria-label="Cerrar">
              <FiX />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast debe usarse dentro de ToastProvider');
  return c;
}
