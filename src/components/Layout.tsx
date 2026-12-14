import { useState, type ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  FiBarChart2,
  FiDollarSign,
  FiFileText,
  FiHome,
  FiLogOut,
  FiMoreHorizontal,
  FiPackage,
  FiSettings,
  FiShoppingCart,
  FiUsers,
} from 'react-icons/fi';
import { useAuth, useEmpresa } from '../context/AuthContext';
import { useConexion } from '../context/ConnectionContext';
import { useDatos } from '../context/DataContext';
import { Enlace, useUbicacion } from '../lib/router';
import { ETIQUETA_ROL, type Rol } from '../lib/types';
import { ConnectionBanner } from './ConnectionBanner';
import { Modal } from './Modal';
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
  const [masAbierto, setMasAbierto] = useState(false);

  const visibles = NAVEGACION.filter((n) => n.roles.includes(perfil.rol));
  const principales = visibles.slice(0, 4);
  const resto = visibles.slice(4);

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
        {/* Encabezado móvil */}
        <header className="pt-safe sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur md:hidden">
          <div className="flex h-14 items-center justify-between gap-3 px-4">{Logo}</div>
        </header>
        <div className="sticky top-14 z-20 md:top-0">
          <ConnectionBanner />
        </div>

        <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-28 pt-4 sm:px-5 md:pb-8 lg:px-8">{children}</main>
      </div>

      {/* Barra inferior (celular) */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden">
        <div className="grid grid-cols-5">
          {principales.map((n) => (
            <Enlace
              key={n.a}
              a={n.a}
              className={cx(
                'flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
                activo(ruta, n.a) ? 'text-brand-700' : 'text-slate-500',
              )}
            >
              <n.icono className="text-xl" />
              {n.etiqueta}
            </Enlace>
          ))}
          <button
            onClick={() => setMasAbierto(true)}
            className={cx(
              'flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
              resto.some((n) => activo(ruta, n.a)) ? 'text-brand-700' : 'text-slate-500',
            )}
          >
            <FiMoreHorizontal className="text-xl" />
            Más
          </button>
        </div>
      </nav>

      <Modal abierto={masAbierto} onCerrar={() => setMasAbierto(false)} titulo="Más opciones" tamano="sm">
        <div className="grid grid-cols-3 gap-2">
          {resto.map((n) => (
            <Enlace
              key={n.a}
              a={n.a}
              onClick={() => setMasAbierto(false)}
              className={cx(
                'flex flex-col items-center gap-2 rounded-xl p-4 text-sm font-medium ring-1',
                activo(ruta, n.a) ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'text-slate-700 ring-slate-200',
              )}
            >
              <n.icono className="text-2xl" />
              {n.etiqueta}
            </Enlace>
          ))}
          <button
            onClick={() => {
              setMasAbierto(false);
              void salir();
            }}
            className="flex flex-col items-center gap-2 rounded-xl p-4 text-sm font-medium text-red-700 ring-1 ring-red-200"
          >
            <FiLogOut className="text-2xl" />
            Salir
          </button>
        </div>
      </Modal>
    </div>
  );
}
