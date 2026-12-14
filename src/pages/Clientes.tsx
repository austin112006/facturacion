import { useCallback, useEffect, useState } from 'react';
import { FiDownload, FiEdit2, FiFileText, FiPlus, FiTrash2, FiUsers } from 'react-icons/fi';
import { ModalCliente } from '../components/ClienteForm';
import { Confirmar } from '../components/Modal';
import { AvisoError, Boton, BotonIcono, Buscador, Cargando, EncabezadoPagina, Vacio } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { check } from '../lib/errors';
import { exportarCSV, exportarExcel, sufijoFecha } from '../lib/export';
import { fecha, textoBusqueda } from '../lib/format';
import { navegar } from '../lib/router';
import { supabase } from '../lib/supabase';
import type { Cliente } from '../lib/types';

const POR_PAGINA = 50;

export function Clientes() {
  const { empresa, perfil } = useEmpresa();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [qD, setQD] = useState('');
  const [filas, setFilas] = useState<Cliente[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<Cliente | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [borrando, setBorrando] = useState<Cliente | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQD(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const construir = useCallback(
    (conteo: boolean) => {
      let c = supabase.from('clientes').select('*', conteo ? { count: 'exact' } : undefined).eq('empresa_id', empresa.id).order('nombre');
      const s = textoBusqueda(qD);
      if (s) c = c.or(`nombre.ilike.%${s}%,identificacion.ilike.%${s}%,telefono.ilike.%${s}%,correo.ilike.%${s}%`);
      return c;
    },
    [empresa.id, qD],
  );

  const cargar = useCallback(
    async (desde: number) => {
      setCargando(true);
      setError(null);
      try {
        const res = await construir(true).range(desde, desde + POR_PAGINA - 1);
        const datos = check(res) as Cliente[];
        setFilas((p) => (desde === 0 ? datos : [...p, ...datos]));
        setTotal(res.count ?? datos.length);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setCargando(false);
      }
    },
    [construir],
  );

  useEffect(() => {
    void cargar(0);
  }, [cargar]);

  const exportar = async (formato: 'csv' | 'xls') => {
    try {
      const todos: Cliente[] = [];
      for (let d = 0; d < 50000; d += 1000) {
        const lote = check(await construir(false).range(d, d + 999)) as Cliente[];
        todos.push(...lote);
        if (lote.length < 1000) break;
      }
      const enc = ['Nombre', 'Identificación', 'Teléfono', 'Correo', 'Dirección', 'Registrado'];
      const filasX = todos.map((c) => [c.nombre, c.identificacion ?? '', c.telefono ?? '', c.correo ?? '', c.direccion ?? '', fecha(c.created_at)]);
      if (formato === 'csv') exportarCSV(`clientes-${sufijoFecha()}`, enc, filasX);
      else exportarExcel(`clientes-${sufijoFecha()}`, [{ nombre: 'Clientes', encabezados: enc, filas: filasX }]);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div>
      <EncabezadoPagina
        titulo="Clientes"
        subtitulo={`${total} ${total === 1 ? 'cliente' : 'clientes'} en la libreta`}
        acciones={
          <>
            <Boton variante="secundario" icono={<FiDownload />} onClick={() => void exportar('csv')}>CSV</Boton>
            <Boton variante="secundario" icono={<FiDownload />} onClick={() => void exportar('xls')}>Excel</Boton>
            <Boton icono={<FiPlus />} onClick={() => setNuevo(true)}>Nuevo cliente</Boton>
          </>
        }
      />
      <Buscador className="mb-4" valor={q} onCambio={setQ} placeholder="Buscar por nombre, identificación, teléfono o correo" />

      {error && <div className="mb-4"><AvisoError texto={error} onReintentar={() => void cargar(0)} /></div>}

      {cargando && filas.length === 0 ? (
        <Cargando />
      ) : filas.length === 0 ? (
        <Vacio icono={<FiUsers />} titulo={q ? 'Sin resultados' : 'Aún no hay clientes'} texto="Puedes facturar como “Cliente Contado / General” sin registrar datos." />
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {filas.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-900">{c.nombre}</div>
                  <div className="truncate text-xs text-slate-500">{[c.identificacion, c.telefono].filter(Boolean).join(' · ') || 'Sin identificación'}</div>
                  {c.correo && <div className="truncate text-xs text-slate-500">{c.correo}</div>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <BotonIcono etiqueta="Ver facturas" onClick={() => navegar(`/facturas?cliente=${c.id}`)}>
                    <FiFileText />
                  </BotonIcono>
                  <BotonIcono etiqueta="Editar" onClick={() => setEditando(c)}>
                    <FiEdit2 />
                  </BotonIcono>
                  {perfil.rol === 'admin' && (
                    <BotonIcono etiqueta="Eliminar" className="hover:text-red-600" onClick={() => setBorrando(c)}>
                      <FiTrash2 />
                    </BotonIcono>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {filas.length < total && (
            <div className="mt-4 flex justify-center">
              <Boton variante="secundario" cargando={cargando} onClick={() => void cargar(filas.length)}>
                Cargar más
              </Boton>
            </div>
          )}
        </>
      )}

      <ModalCliente
        abierto={nuevo || !!editando}
        cliente={editando}
        onCerrar={() => {
          setNuevo(false);
          setEditando(null);
        }}
        onGuardado={() => {
          setNuevo(false);
          setEditando(null);
          void cargar(0);
        }}
      />
      <Confirmar
        abierto={!!borrando}
        titulo="Eliminar cliente"
        mensaje={
          <p>
            ¿Eliminar a <b>{borrando?.nombre}</b> de la libreta? Sus facturas se conservan con el nombre registrado al momento de emitirlas.
          </p>
        }
        textoConfirmar="Eliminar"
        peligro
        onCancelar={() => setBorrando(null)}
        onConfirmar={async () => {
          if (!borrando) return;
          try {
            check(await supabase.from('clientes').delete().eq('id', borrando.id));
            toast.ok('Cliente eliminado.');
            setBorrando(null);
            void cargar(0);
          } catch (e) {
            toast.error(e);
          }
        }}
      />
    </div>
  );
}
