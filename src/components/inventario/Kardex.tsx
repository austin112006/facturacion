import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiDownload, FiList } from 'react-icons/fi';
import { useEmpresa } from '../../context/AuthContext';
import { useDatos } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { check } from '../../lib/errors';
import { exportarCSV, exportarExcel, sufijoFecha, type Celda } from '../../lib/export';
import { fechaHora, finDiaExclusivo, inicioDia, num, qty } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { ETIQUETA_MOVIMIENTO, type Movimiento, type TipoMovimiento } from '../../lib/types';
import { AvisoError, Boton, Campo, Cargando, Entrada, Insignia, Seleccion, Vacio } from '../ui';

const COLOR: Record<TipoMovimiento, 'verde' | 'rojo' | 'azul' | 'ambar' | 'marca'> = {
  entrada_compra: 'verde',
  salida_venta: 'azul',
  ajuste_positivo: 'marca',
  ajuste_negativo: 'ambar',
  anulacion_venta: 'rojo',
};
const POR_PAGINA = 100;

export function Kardex({ itemInicial }: { itemInicial?: string }) {
  const { empresa } = useEmpresa();
  const { items, itemsPorId, versiones } = useDatos();
  const toast = useToast();
  const [itemId, setItemId] = useState(itemInicial ?? '');
  const [tipo, setTipo] = useState<'' | TipoMovimiento>('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [filas, setFilas] = useState<Movimiento[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);

  useEffect(() => {
    if (itemInicial !== undefined) setItemId(itemInicial);
  }, [itemInicial]);

  const construir = useCallback(() => {
    let c = supabase.from('movimientos_inventario').select('*').eq('empresa_id', empresa.id).order('created_at', { ascending: false });
    if (itemId) c = c.eq('item_id', itemId);
    if (tipo) c = c.eq('tipo', tipo);
    if (desde) c = c.gte('created_at', inicioDia(desde));
    if (hasta) c = c.lt('created_at', finDiaExclusivo(hasta));
    return c;
  }, [empresa.id, itemId, tipo, desde, hasta]);

  const cargar = useCallback(
    async (desdeIdx: number) => {
      setCargando(true);
      setError(null);
      try {
        const datos = check(await construir().range(desdeIdx, desdeIdx + POR_PAGINA - 1)) as Movimiento[];
        setFilas((p) => (desdeIdx === 0 ? datos : [...p, ...datos]));
        setHayMas(datos.length === POR_PAGINA);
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
  }, [cargar, versiones.movimientos]);

  const productos = useMemo(() => items.filter((i) => i.tipo === 'producto'), [items]);

  const exportar = async (formato: 'csv' | 'xls') => {
    setExportando(true);
    try {
      const todos: Movimiento[] = [];
      for (let d = 0; d < 50000; d += 1000) {
        const lote = check(await construir().range(d, d + 999)) as Movimiento[];
        todos.push(...lote);
        if (lote.length < 1000) break;
      }
      const enc = ['Fecha', 'Artículo', 'SKU', 'Tipo', 'Cantidad', 'Stock anterior', 'Stock nuevo', 'Referencia', 'Motivo', 'Usuario'];
      const filasX: Celda[][] = todos.map((m) => {
        const it = itemsPorId.get(m.item_id);
        return [fechaHora(m.created_at), it?.nombre ?? '(eliminado)', it?.codigo_sku ?? '', ETIQUETA_MOVIMIENTO[m.tipo], num(m.cantidad), num(m.stock_anterior), num(m.stock_nuevo), m.referencia_texto ?? '', m.motivo ?? '', m.usuario_nombre_snapshot];
      });
      const nombre = `kardex-${sufijoFecha()}`;
      if (formato === 'csv') exportarCSV(nombre, enc, filasX);
      else exportarExcel(nombre, [{ nombre: 'Kardex', encabezados: enc, filas: filasX }]);
      toast.ok(`${todos.length} movimientos exportados.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setExportando(false);
    }
  };

  return (
    <div>
      <div className="mb-4 grid gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-5">
        <Campo etiqueta="Artículo" className="sm:col-span-2">
          <Seleccion value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">Todos los productos</option>
            {productos.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nombre} {i.codigo_sku ? `(${i.codigo_sku})` : ''}
              </option>
            ))}
          </Seleccion>
        </Campo>
        <Campo etiqueta="Tipo">
          <Seleccion value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}>
            <option value="">Todos</option>
            {(Object.keys(ETIQUETA_MOVIMIENTO) as TipoMovimiento[]).map((t) => (
              <option key={t} value={t}>
                {ETIQUETA_MOVIMIENTO[t]}
              </option>
            ))}
          </Seleccion>
        </Campo>
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
          <Boton variante="secundario" tamano="sm" icono={<FiDownload />} cargando={exportando} onClick={() => void exportar('csv')}>
            Exportar CSV
          </Boton>
          <Boton variante="secundario" tamano="sm" icono={<FiDownload />} cargando={exportando} onClick={() => void exportar('xls')}>
            Exportar Excel
          </Boton>
        </div>
      </div>

      {error && <div className="mb-4"><AvisoError texto={error} onReintentar={() => void cargar(0)} /></div>}

      {cargando && filas.length === 0 ? (
        <Cargando />
      ) : filas.length === 0 ? (
        <Vacio icono={<FiList />} titulo="Sin movimientos" texto="Las ventas, compras, ajustes y anulaciones aparecerán aquí." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">Fecha</th>
                  <th className="px-3 py-3">Artículo</th>
                  <th className="px-3 py-3">Tipo</th>
                  <th className="px-3 py-3 text-right">Cantidad</th>
                  <th className="px-3 py-3 text-right">Anterior → Nuevo</th>
                  <th className="px-3 py-3">Referencia / motivo</th>
                  <th className="px-3 py-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filas.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fechaHora(m.created_at)}</td>
                    <td className="max-w-[200px] truncate px-3 py-2 font-medium text-slate-800">{itemsPorId.get(m.item_id)?.nombre ?? '(eliminado)'}</td>
                    <td className="px-3 py-2"><Insignia color={COLOR[m.tipo]}>{ETIQUETA_MOVIMIENTO[m.tipo]}</Insignia></td>
                    <td className={`px-3 py-2 text-right font-semibold tabular-nums ${num(m.cantidad) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-600">
                      {qty(m.stock_anterior)} → <b className="text-slate-900">{qty(m.stock_nuevo)}</b>
                    </td>
                    <td className="max-w-[240px] px-3 py-2 text-slate-600">
                      {m.referencia_texto && <div className="font-mono text-xs">{m.referencia_texto}</div>}
                      {m.motivo && <div className="truncate text-xs">{m.motivo}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{m.usuario_nombre_snapshot}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hayMas && (
            <div className="mt-4 flex justify-center">
              <Boton variante="secundario" cargando={cargando} onClick={() => void cargar(filas.length)}>
                Cargar más
              </Boton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
