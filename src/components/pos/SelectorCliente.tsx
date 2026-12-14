import { useEffect, useState } from 'react';
import { FiUser, FiUserPlus } from 'react-icons/fi';
import { useEmpresa } from '../../context/AuthContext';
import { check } from '../../lib/errors';
import { textoBusqueda } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { CLIENTE_CONTADO, type Cliente } from '../../lib/types';
import { ModalCliente } from '../ClienteForm';
import { Modal } from '../Modal';
import { Boton, Buscador, Cargando, Vacio } from '../ui';

export function SelectorCliente({
  abierto,
  onCerrar,
  onElegir,
}: {
  abierto: boolean;
  onCerrar: () => void;
  onElegir: (c: Cliente | null) => void;
}) {
  const { empresa } = useEmpresa();
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<Cliente[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    const t = setTimeout(async () => {
      setCargando(true);
      setError(null);
      try {
        let consulta = supabase.from('clientes').select('*').eq('empresa_id', empresa.id).order('nombre').limit(40);
        const s = textoBusqueda(q);
        if (s) consulta = consulta.or(`nombre.ilike.%${s}%,identificacion.ilike.%${s}%,telefono.ilike.%${s}%`);
        const data = check(await consulta) as Cliente[];
        if (vigente) setLista(data);
      } catch (e) {
        if (vigente) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (vigente) setCargando(false);
      }
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [q, abierto, empresa.id]);

  return (
    <>
      <Modal abierto={abierto && !nuevo} onCerrar={onCerrar} titulo="Seleccionar cliente" tamano="md">
        <div className="space-y-3">
          <Buscador valor={q} onCambio={setQ} placeholder="Nombre, identificación o teléfono" autoFocus />
          <div className="grid grid-cols-2 gap-2">
            <Boton variante="secundario" icono={<FiUser />} onClick={() => onElegir(null)}>
              {CLIENTE_CONTADO.split(' / ')[0]}
            </Boton>
            <Boton variante="secundario" icono={<FiUserPlus />} onClick={() => setNuevo(true)}>
              Nuevo cliente
            </Boton>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {cargando ? (
            <Cargando />
          ) : lista.length === 0 ? (
            <Vacio titulo="Sin resultados" texto="Crea el cliente con “Nuevo cliente”." />
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
              {lista.map((c) => (
                <li key={c.id}>
                  <button className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-brand-50" onClick={() => onElegir(c)}>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-800">{c.nombre}</div>
                      <div className="truncate text-xs text-slate-500">{[c.identificacion, c.telefono, c.correo].filter(Boolean).join(' · ') || 'Sin datos adicionales'}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
      <ModalCliente
        abierto={abierto && nuevo}
        nombreInicial={q}
        onCerrar={() => setNuevo(false)}
        onGuardado={(c) => {
          setNuevo(false);
          onElegir(c);
        }}
      />
    </>
  );
}
