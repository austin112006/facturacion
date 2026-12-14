import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  FiBarChart2,
  FiDollarSign,
  FiFileText,
  FiHome,
  FiLogOut,
  FiMenu,
  FiPackage,
  FiSettings,
  FiShoppingCart,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { useAuth, useEmpresa } from '../context/AuthContext';
import { useConexion } from '../context/ConnectionContext';
import { useDatos } from '../context/DataContext';
import { Enlace, useUbicacion } from '../lib/router';
import { ETIQUETA_ROL, type Rol } from '../lib/types';
import { ConnectionBanner } from './ConnectionBanner';
import { cx } from './ui';

interface ItemNav {
  a: string;
  etiqueta: string;
  icono: IconType;
  roles: Rol[];
}

const TODOS: Rol[] = ['admin', 'cajero', 'bodeguero'];
export const NAVEGACION: ItemNav[] = [
  { a: '/', etiqueta: 'Inicio', icono: FiHome, roles: TODOS },
  { a: '/pos', etiqueta: 'Vender', icono: FiShoppingCart, roles: ['admin', 'cajero'] },
  { a: '/facturas', etiqueta: 'Facturas', icono: FiFileText, roles: TODOS },
  { a: '/inventario', etiqueta: 'Inventario', icono: FiPackage, roles: TODOS },
  { a: '/clientes', etiqueta: 'Clientes', icono: FiUsers, roles: TODOS },
  { a: '/caja', etiqueta: 'Caja', icono: FiDollarSign, roles: ['admin', 'cajero'] },
  { a: '/reportes', etiqueta: 'Reportes', icono: FiBarChart2, roles: ['admin', 'cajero'] },
  { a: '/configuracion', etiqueta: 'Ajustes', icono: FiSettings, roles: TODOS },
];

function activo(ruta: string, a: string) {
  return a === '/' ? ruta === '/' : ruta === a || ruta.startsWith(`${a}/`);
}

function PuntoRealtime() {
  const { realtime, enLinea } = useConexion();
  const ok = enLinea && realtime === 'conectado';
  return (
    <span
      className={cx('inline-block h-2 w-2 rounded-full', ok ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse')}
      title={ok ? 'Sincronización en vivo activa' : 'Sincronización en vivo reconectando'}
    />
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { empresa, perfil } = useEmpresa();
  const { salir } = useAuth();
  const { cajaAbierta } = useDatos();
  const { ruta } = useUbicacion();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibles = NAVEGACION.filter((n) => n.roles.includes(perfil.rol));
  const actual = visibles.find((n) => activo(ruta, n.a));

  // Cerrar el menú al cambiar de página, al tocar fuera o con Escape
  useEffect(() => setMenuAbierto(false), [ruta]);
  useEffect(() => {
    if (!menuAbierto) return;
    const fuera = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAbierto(false);
    document.addEventListener('pointerdown', fuera);
    window.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      window.removeEventListener('keydown', tecla);
    };
  }, [menuAbierto]);

  const Logo = (
    <div className="flex min-w-0 items-center gap-2">
      {empresa.logo_url ? (
        <img src={empresa.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain ring-1 ring-slate-200" />
      ) : (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">
          {empresa.nombre.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-900">{empresa.nombre}</div>
        <div className="flex items-center gap-1.5 truncate text-xs text-slate-500">
          <PuntoRealtime /> {perfil.nombre_completo.split(' ')[0]} · {ETIQUETA_ROL[perfil.rol]}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      {/* Barra lateral (tablet y escritorio) */}
      <aside className="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-slate-200 bg-white md:flex md:w-20 lg:w-60">
        <div className="hidden border-b border-slate-200 p-4 lg:block">{Logo}</div>
        <div className="flex justify-center border-b border-slate-200 py-4 lg:hidden">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">{empresa.nombre.slice(0, 1).toUpperCase()}</div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2 lg:p-3">
          {visibles.map((n) => (
            <Enlace
              key={n.a}
              a={n.a}
              title={n.etiqueta}
              className={cx(
                'flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition lg:flex-row lg:gap-3 lg:px-3 lg:text-sm',
                activo(ruta, n.a) ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
              )}
            >
              <n.icono className="text-xl lg:text-lg" />
              <span>{n.etiqueta}</span>
              {n.a === '/caja' && (
                <span className={cx('hidden h-2 w-2 rounded-full lg:ml-auto lg:inline-block', cajaAbierta ? 'bg-emerald-500' : 'bg-slate-300')} />
              )}
            </Enlace>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-2 lg:p-3">
          <button
            onClick={() => void salir()}
            className="flex w-full flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 lg:flex-row lg:gap-3 lg:px-3 lg:text-sm"
          >
            <FiLogOut className="text-xl lg:text-lg" />
            <span>Salir</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Encabezado móvil con menú desplegable */}
        <header ref={menuRef} className="pt-safe sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur md:hidden">
          <div className="flex h-14 items-center justify-between gap-3 px-3">
            <div className="min-w-0 flex-1">{Logo}</div>
            <button
              onClick={() => setMenuAbierto((v) => !v)}
              aria-expanded={menuAbierto}
              aria-label={menuAbierto ? 'Cerrar menú' : 'Abrir menú'}
              className={cx(
                'flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium ring-1 transition',
                menuAbierto ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-300',
              )}
            >
              {menuAbierto ? <FiX className="text-lg" /> : <FiMenu className="text-lg" />}
              <span className="max-w-[6.5rem] truncate">{actual?.etiqueta ?? 'Menú'}</span>
            </button>
          </div>
          {menuAbierto && (
            <nav className="animar-aparecer absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white px-3 pb-3 pt-2 shadow-xl">
              <ul className="space-y-1">
                {visibles.map((n) => (
                  <li key={n.a}>
                    <Enlace
                      a={n.a}
                      onClick={() => setMenuAbierto(false)}
                      className={cx(
                        'flex items-center gap-3 rounded-xl px-3 py-3 text-base font-medium',
                        activo(ruta, n.a) ? 'bg-brand-50 text-brand-700' : 'text-slate-700 active:bg-slate-100',
                      )}
                    >
                      <n.icono className="text-xl" />
                      <span className="flex-1">{n.etiqueta}</span>
                      {n.a === '/caja' && (
                        <span className={cx('text-xs font-normal', cajaAbierta ? 'text-emerald-600' : 'text-slate-400')}>
                          {cajaAbierta ? '● Abierta' : 'Cerrada'}
                        </span>
                      )}
                    </Enlace>
                  </li>
                ))}
                <li className="border-t border-slate-100 pt-1">
                  <button
                    onClick={() => {
                      setMenuAbierto(false);
                      void salir();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-base font-medium text-red-700 active:bg-red-50"
                  >
                    <FiLogOut className="text-xl" />
                    Cerrar sesión
                  </button>
                </li>
              </ul>
            </nav>
          )}
        </header>
        <div className="sticky top-14 z-20 md:top-0">
          <ConnectionBanner />
        </div>

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-3 pb-8 pt-4 sm:px-5 lg:px-8">{children}</main>
      </div>

    </div>
  );
}
