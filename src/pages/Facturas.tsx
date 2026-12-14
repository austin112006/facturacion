import { useCallback, useEffect, useState } from 'react';
import { FiDownload, FiFileText } from 'react-icons/fi';
import { EstadoFacturaInsignias, ModalFacturaDetalle } from '../components/FacturaDetalle';
import { AvisoError, Boton, Buscador, Campo, Cargando, EncabezadoPagina, Entrada, Seleccion, Vacio } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { check } from '../lib/errors';
import { exportarCSV, exportarExcel, sufijoFecha, type Celda } from '../lib/export';
import { fechaHora, finDiaExclusivo, inicioDia, money, num, textoBusqueda } from '../lib/format';
import { useUbicacion } from '../lib/router';
import { supabase } from '../lib/supabase';
import type { Factura } from '../lib/types';

const POR_PAGINA = 50;

export function Facturas() {
  const { empresa } = useEmpresa();
  const { versiones } = useDatos();
  const toast = useToast();
  const { params } = useUbicacion();
  const sim = empresa.moneda_simbolo;

  const [q, setQ] = useState(params.get('q') ?? '');
  const [qDebounced, setQDebounced] = useState(q);
  const [estado, setEstado] = useState<'' | 'emitida' | 'anulada'>('');
  const [estadoPago, setEstadoPago] = useState<'' | 'pagado' | 'parcial' | 'pendiente'>('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const clienteId = params.get('cliente');

  const [filas, setFilas] = useState<Factura[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const nuevo = params.get('q');
    if (nuevo !== null) setQ(nuevo);
  }, [params]);

  const construir = useCallback(
    (conConteo: boolean) => {
      let c = supabase
        .from('facturas')
        .select('*', conConteo ? { count: 'exact' } : undefined)
        .eq('empresa_id', empresa.id)
        .order('created_at', { ascending: false });
      const s = textoBusqueda(qDebounced);
      if (s) c = c.or(`codigo_unico.ilike.%${s}%,cliente_nombre_snapshot.ilike.%${s}%,cajero_nombre_snapshot.ilike.%${s}%`);
      if (estado) c = c.eq('estado', estado);
      if (estadoPago) c = c.eq('estado_pago', estadoPago).eq('estado', 'emitida');
      if (desde) c = c.gte('created_at', inicioDia(desde));
      if (hasta) c = c.lt('created_at', finDiaExclusivo(hasta));
      if (clienteId) c = c.eq('cliente_id', clienteId);
      return c;
    },
    [empresa.id, qDebounced, estado, estadoPago, desde, hasta, clienteId],
  );

  const cargar = useCallback(
    async (pag: number) => {
      setCargando(true);
      setError(null);
      try {
        const res = await construir(true).range(pag * POR_PAGINA, pag * POR_PAGINA + POR_PAGINA - 1);
        const datos = check(res) as Factura[];
        setFilas((prev) => (pag === 0 ? datos : [...prev, ...datos]));
        setTotal(res.count ?? datos.length);
        setPagina(pag);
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
  }, [cargar, versiones.facturas]);

  const exportar = async (formato: 'csv' | 'xls') => {
    setExportando(true);
    try {
      const todas: Factura[] = [];
      for (let desdeIdx = 0; desdeIdx < 20000; desdeIdx += 1000) {
        const lote = check(await construir(false).range(desdeIdx, desdeIdx + 999)) as Factura[];
        todas.push(...lote);
        if (lote.length < 1000) break;
      }
      const enc = ['Código', 'Fecha', 'Cliente', 'Cajero', 'Estado', 'Estado de pago', 'Subtotal', 'Descuentos', 'Impuestos', 'Flete', 'Servicio', 'Otros cargos', 'Total', 'Pagado', 'Vuelto', 'Saldo', 'Motivo anulación'];
      const filasX: Celda[][] = todas.map((f) => [
        f.codigo_unico,
        fechaHora(f.created_at),
        f.cliente_nombre_snapshot,
        f.cajero_nombre_snapshot,
        f.estado,
        f.estado_pago,
        num(f.subtotal),
        num(f.descuento_total),
        num(f.impuestos_total),
        num(f.cargo_flete),
        num(f.cargo_servicio),
        num(f.otros_cargos_monto),
        num(f.total_final),
        num(f.monto_pagado),
        num(f.vuelto_total),
        Math.max(num(f.total_final) - num(f.monto_pagado), 0),
        f.motivo_anulacion ?? '',
      ]);
      const nombre = `facturas-${sufijoFecha()}`;
      if (formato === 'csv') exportarCSV(nombre, enc, filasX);
      else exportarExcel(nombre, [{ nombre: 'Facturas', encabezados: enc, filas: filasX }]);
      toast.ok(`${todas.length} facturas exportadas.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setExportando(false);
    }
  };

  const hayFiltros = !!(q || estado || estadoPago || desde || hasta || clienteId);

  return (
    <div>
      <EncabezadoPagina
        titulo="Facturas"
        subtitulo={`${total} ${total === 1 ? 'factura' : 'facturas'}${hayFiltros ? ' con los filtros aplicados' : ''}`}
        acciones={
          <>
            <Boton variante="secundario" icono={<FiDownload />} cargando={exportando} onClick={() => void exportar('csv')}>
              CSV
            </Boton>
            <Boton variante="secundario" icono={<FiDownload />} cargando={exportando} onClick={() => void exportar('xls')}>
              Excel
            </Boton>
          </>
        }
      />

      <div className="mb-4 grid gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-6">
        <Buscador className="sm:col-span-2" valor={q} onCambio={setQ} placeholder="Código único (FAC-…), cliente o cajero" />
        <Campo etiqueta="Estado">
          <Seleccion value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)}>
            <option value="">Todos</option>
            <option value="emitida">Emitidas</option>
            <option value="anulada">Anuladas</option>
          </Seleccion>
        </Campo>
        <Campo etiqueta="Pago">
          <Seleccion value={estadoPago} onChange={(e) => setEstadoPago(e.target.value as typeof estadoPago)}>
            <option value="">Todos</option>
            <option value="pagado">Pagadas</option>
            <option value="parcial">Parciales</option>
            <option value="pendiente">Pendientes</option>
          </Seleccion>
        </Campo>
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        {clienteId && <p className="text-xs text-brand-700 sm:col-span-2 lg:col-span-6">Mostrando solo las facturas del cliente seleccionado.</p>}
      </div>

      {error && <div className="mb-4"><AvisoError texto={error} onReintentar={() => void cargar(0)} /></div>}

      {cargando && filas.length === 0 ? (
        <Cargando />
      ) : filas.length === 0 ? (
        <Vacio icono={<FiFileText />} titulo="No hay facturas" texto={hayFiltros ? 'Prueba quitando algunos filtros.' : 'Las facturas emitidas aparecerán aquí.'} />
      ) : (
        <>
          {/* Tabla (escritorio) */}
          <div className="hidden overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Cajero</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filas.map((f) => (
                  <tr key={f.id} className="cursor-pointer hover:bg-brand-50/50" onClick={() => setSeleccion(f.id)}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">{f.codigo_unico}</td>
                    <td className="px-4 py-3 text-slate-600">{fechaHora(f.created_at)}</td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-slate-800">{f.cliente_nombre_snapshot}</td>
                    <td className="px-4 py-3 text-slate-600">{f.cajero_nombre_snapshot}</td>
                    <td className="px-4 py-3"><EstadoFacturaInsignias estado={f.estado} estadoPago={f.estado_pago} /></td>
                    <td className={`px-4 py-3 text-right font-semibold tabular-nums ${f.estado === 'anulada' ? 'text-slate-400 line-through' : ''}`}>{money(f.total_final, sim)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Tarjetas (celular) */}
          <ul className="space-y-2 md:hidden">
            {filas.map((f) => (
              <li key={f.id}>
                <button onClick={() => setSeleccion(f.id)} className="w-full rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200 active:bg-slate-50">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-slate-900">{f.codigo_unico}</div>
                      <div className="truncate text-sm text-slate-700">{f.cliente_nombre_snapshot}</div>
                      <div className="text-xs text-slate-500">{fechaHora(f.created_at)} · {f.cajero_nombre_snapshot}</div>
                    </div>
                    <div className="text-right">
                      <div className={`font-bold tabular-nums ${f.estado === 'anulada' ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{money(f.total_final, sim)}</div>
                      <EstadoFacturaInsignias estado={f.estado} estadoPago={f.estado_pago} />
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {filas.length < total && (
            <div className="mt-4 flex justify-center">
              <Boton variante="secundario" cargando={cargando} onClick={() => void cargar(pagina + 1)}>
                Cargar más ({total - filas.length} restantes)
              </Boton>
            </div>
          )}
        </>
      )}

      <ModalFacturaDetalle facturaId={seleccion} onCerrar={() => setSeleccion(null)} />
    </div>
  );
}
