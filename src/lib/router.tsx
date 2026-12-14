/** Router mínimo basado en History API (Netlify redirige todo a index.html). */
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';

const EVENTO = 'pos:navegar';

export function navegar(ruta: string, opciones: { reemplazar?: boolean } = {}): void {
  if (ruta === window.location.pathname + window.location.search) return;
  if (opciones.reemplazar) window.history.replaceState(null, '', ruta);
  else window.history.pushState(null, '', ruta);
  window.dispatchEvent(new Event(EVENTO));
  window.scrollTo({ top: 0 });
}

export interface Ubicacion {
  ruta: string;
  params: URLSearchParams;
}

function leer(): Ubicacion {
  return { ruta: window.location.pathname.replace(/\/+$/, '') || '/', params: new URLSearchParams(window.location.search) };
}

export function useUbicacion(): Ubicacion {
  const [ub, setUb] = useState<Ubicacion>(leer);
  useEffect(() => {
    const on = () => setUb(leer());
    window.addEventListener('popstate', on);
    window.addEventListener(EVENTO, on);
    return () => {
      window.removeEventListener('popstate', on);
      window.removeEventListener(EVENTO, on);
    };
  }, []);
  return ub;
}

export function Enlace({
  a,
  className,
  children,
  onClick,
  title,
}: {
  a: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  title?: string;
}) {
  const manejar = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onClick?.();
    navegar(a);
  };
  return (
    <a href={a} className={className} onClick={manejar} title={title}>
      {children}
    </a>
  );
}
