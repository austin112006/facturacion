import { useMemo, useState } from 'react';
import { FiAlertTriangle, FiDownload, FiEdit2, FiList, FiPackage, FiPlus, FiRepeat, FiTool, FiUpload } from 'react-icons/fi';
import { ModalImportarItems } from '../components/inventario/ImportarItems';
import { Kardex } from '../components/inventario/Kardex';
import { ModalItem } from '../components/inventario/ItemForm';
import { ModalMovimiento } from '../components/inventario/MovimientoForm';
import { AvisoError, Boton, BotonIcono, Buscador, Cargando, EncabezadoPagina, Insignia, Interruptor, Kpi, Pestanas, Seleccion, Vacio, cx } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { margen, stockBajo } from '../lib/calc';
import { exportarCSV, exportarExcel, sufijoFecha, type Celda } from '../lib/export';
import { money, num, pct, qty, r2 } from '../lib/format';
import { useUbicacion } from '../lib/router';
import type { Item } from '../lib/types';

function normalizar(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function Inventario() {
  const { empresa, perfil } = useEmpresa();
  const { items, cargandoItems, errorItems, recargarItems } = useDatos();
  const toast = useToast();
  const { params } = useUbicacion();
  const sim = empresa.moneda_simbolo;
  const puedeEditar = perfil.rol === 'admin' || perfil.rol === 'bodeguero';
  const verCostos = perfil.rol !== 'cajero';

  const [vista, setVista] = useState<'items' | 'kardex'>('items');
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState<'' | 'producto' | 'servicio'>('');
  const [soloBajo, setSoloBajo] = useState(params.get('filtro') === 'bajo');
  const [verInactivos, setVerInactivos] = useState(false);
  const [editando, setEditando] = useState<Item | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [moviendo, setMoviendo] = useState<Item | null>(null);
  const [kardexItem, setKardexItem] = useState<string | undefined>(undefined);
  const [importar, setImportar] = useState(false);

  const filtrados = useMemo(() => {
    const s = normalizar(q.trim());
    const palabras = s ? s.split(/\s+/) : [];
    return items.filter((i) => {
      if (!verInactivos && !i.activo) return false;
      if (tipo && i.tipo !== tipo) return false;
      if (soloBajo && !stockBajo(i)) return false;
      if (!palabras.length) return true;
      const t = normalizar(`${i.nombre} ${i.codigo_sku ?? ''} ${i.codigo_barras ?? ''}`);
      return palabras.every((p) => t.includes(p));
    });
  }, [items, q, tipo, soloBajo, verInactivos]);

  const resumen = useMemo(() => {
    const activos = items.filter((i) => i.activo);
    const conStock = activos.filter((i) => i.tipo === 'producto' && i.controla_stock);
    return {
      total: activos.length,
      bajos: activos.filter(stockBajo).length,
      valorCosto: r2(conStock.reduce((a, i) => a + num(i.stock_actual) * num(i.costo_unitario), 0)),
      valorVenta: r2(conStock.reduce((a, i) => a + num(i.stock_actual) * num(i.precio_venta), 0)),
    };
  }, [items]);

  const exportar = (formato: 'csv' | 'xls') => {
    const enc = ['SKU', 'Código de barras', 'Nombre', 'Tipo', 'Precio venta', ...(verCostos ? ['Costo unitario', 'Margen', 'Margen %'] : []), 'Impuesto %', 'Controla stock', 'Stock actual', 'Stock mínimo', 'Stock bajo', 'Activo'];
    const filas: Celda[][] = filtrados.map((i) => {
      const m = margen(i);
      return [
        i.codigo_sku ?? '',
        i.codigo_barras ?? '',
        i.nombre,
        i.tipo,
        num(i.precio_venta),
        ...(verCostos ? [num(i.costo_unitario), m.monto, m.pct] : []),
        num(i.impuesto_porcentaje),
        i.controla_stock,
        i.controla_stock ? num(i.stock_actual) : '',
        i.controla_stock ? num(i.stock_minimo) : '',
        stockBajo(i),
        i.activo,
      ];
    });
    const nombre = `inventario-${sufijoFecha()}`;
    if (formato === 'csv') exportarCSV(nombre, enc, filas);
    else exportarExcel(nombre, [{ nombre: 'Inventario', encabezados: enc, filas }]);
    toast.ok(`${filas.length} artículos exportados.`);
  };

  return (
    <div>
      <EncabezadoPagina
        titulo="Inventario"
        subtitulo="Productos, servicios y Kardex sincronizados en tiempo real"
        acciones={
          <>
            <Pestanas
              valor={vista}
              onCambio={(v) => {
                setVista(v);
                if (v === 'items') setKardexItem(undefined);
              }}
              opciones={[
                { valor: 'items', etiqueta: <span className="inline-flex items-center gap-1.5"><FiPackage /> Artículos</span> },
                { valor: 'kardex', etiqueta: <span className="inline-flex items-center gap-1.5"><FiList /> Kardex</span> },
              ]}
            />
            {puedeEditar && vista === 'items' && (
              <>
                <Boton variante="secundario" icono={<FiUpload />} onClick={() => setImportar(true)}>
                  Importar
                </Boton>
                <Boton icono={<FiPlus />} onClick={() => setNuevo(true)}>
                  Nuevo
                </Boton>
              </>
            )}
          </>
        }
      />

      {vista === 'kardex' ? (
        <Kardex itemInicial={kardexItem} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiqueta="Artículos activos" valor={resumen.total} />
            <Kpi etiqueta="Stock bajo" valor={resumen.bajos} color={resumen.bajos ? 'rojo' : 'verde'} icono={<FiAlertTriangle />} />
            {verCostos && <Kpi etiqueta="Inventario al costo" valor={money(resumen.valorCosto, sim)} />}
            {verCostos && <Kpi etiqueta="Inventario a precio venta" valor={money(resumen.valorVenta, sim)} detalle={`Margen potencial ${money(resumen.valorVenta - resumen.valorCosto, sim)}`} />}
          </div>

          <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 lg:flex-row lg:items-center">
            <Buscador className="flex-1" valor={q} onCambio={setQ} placeholder="Nombre, SKU o código de barras" />
            <div className="flex flex-wrap items-center gap-3">
              <Seleccion value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} className="w-40">
                <option value="">Todos los tipos</option>
                <option value="producto">Productos</option>
                <option value="servicio">Servicios</option>
              </Seleccion>
              <Interruptor activo={soloBajo} onCambio={setSoloBajo} etiqueta="Solo stock bajo" />
              <Interruptor activo={verInactivos} onCambio={setVerInactivos} etiqueta="Inactivos" />
              <Boton variante="secundario" tamano="sm" icono={<FiDownload />} onClick={() => exportar('csv')}>
                CSV
              </Boton>
              <Boton variante="secundario" tamano="sm" icono={<FiDownload />} onClick={() => exportar('xls')}>
                Excel
              </Boton>
            </div>
          </div>

          {errorItems && <div className="mb-4"><AvisoError texto={errorItems} onReintentar={() => void recargarItems()} /></div>}

          {cargandoItems ? (
            <Cargando />
          ) : filtrados.length === 0 ? (
            <Vacio
              icono={<FiPackage />}
              titulo={items.length ? 'Sin resultados' : 'Aún no hay artículos'}
              texto={items.length ? 'Ajusta la búsqueda o los filtros.' : 'Crea tu primer producto o servicio.'}
              accion={
                puedeEditar && !items.length ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Boton icono={<FiPlus />} onClick={() => setNuevo(true)}>Nuevo artículo</Boton>
                    <Boton variante="secundario" icono={<FiUpload />} onClick={() => setImportar(true)}>Importar desde Excel</Boton>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Tabla escritorio */}
              <div className="hidden overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Artículo</th>
                      <th className="px-4 py-3 text-right">Precio</th>
                      {verCostos && <th className="px-4 py-3 text-right">Costo</th>}
                      {verCostos && <th className="px-4 py-3 text-right">Margen</th>}
                      <th className="px-4 py-3 text-right">Stock</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtrados.map((i) => {
                      const m = margen(i);
                      const bajo = stockBajo(i);
                      return (
                        <tr key={i.id} className={cx(!i.activo && 'opacity-50', bajo && 'bg-red-50/40')}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="text-slate-400">{i.tipo === 'servicio' ? <FiTool /> : <FiPackage />}</span>
                              <div className="min-w-0">
                                <div className="truncate font-medium text-slate-900">{i.nombre}</div>
                                <div className="text-xs text-slate-500">{[i.codigo_sku, i.codigo_barras].filter(Boolean).join(' · ') || 'Sin código'} · Imp. {pct(i.impuesto_porcentaje)}</div>
                              </div>
                              {!i.activo && <Insignia>Inactivo</Insignia>}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{money(i.precio_venta, sim)}</td>
                          {verCostos && <td className="px-4 py-3 text-right tabular-nums text-slate-600">{money(i.costo_unitario, sim)}</td>}
                          {verCostos && (
                            <td className={cx('px-4 py-3 text-right tabular-nums', m.monto < 0 ? 'text-red-700' : 'text-emerald-700')}>
                              {pct(m.pct)}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right">
                            {i.tipo === 'producto' && i.controla_stock ? (
                              <div className="flex flex-col items-end">
                                <Insignia color={num(i.stock_actual) <= 0 ? 'rojo' : bajo ? 'ambar' : 'verde'}>
                                  {bajo && <FiAlertTriangle />} {qty(i.stock_actual)}
                                </Insignia>
                                <span className="mt-0.5 text-[11px] text-slate-400">mín. {qty(i.stock_minimo)}</span>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">No aplica</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-1">
                              {i.tipo === 'producto' && i.controla_stock && (
                                <BotonIcono
                                  etiqueta="Ver Kardex"
                                  onClick={() => {
                                    setKardexItem(i.id);
                                    setVista('kardex');
                                  }}
                                >
                                  <FiList />
                                </BotonIcono>
                              )}
                              {puedeEditar && i.tipo === 'producto' && i.controla_stock && (
                                <BotonIcono etiqueta="Registrar movimiento" onClick={() => setMoviendo(i)}>
                                  <FiRepeat />
                                </BotonIcono>
                              )}
                              {puedeEditar && (
                                <BotonIcono etiqueta="Editar" onClick={() => setEditando(i)}>
                                  <FiEdit2 />
                                </BotonIcono>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Tarjetas celular */}
              <ul className="space-y-2 md:hidden">
                {filtrados.map((i) => {
                  const bajo = stockBajo(i);
                  return (
                    <li key={i.id} className={cx('rounded-2xl bg-white p-3 shadow-sm ring-1', bajo ? 'ring-red-200' : 'ring-slate-200', !i.activo && 'opacity-60')}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900">{i.nombre}</div>
                          <div className="text-xs text-slate-500">{i.codigo_sku || i.codigo_barras || (i.tipo === 'servicio' ? 'Servicio' : 'Sin código')}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold tabular-nums">{money(i.precio_venta, sim)}</div>
                          {verCostos && <div className="text-[11px] text-slate-500">margen {pct(margen(i).pct)}</div>}
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {i.tipo === 'producto' && i.controla_stock ? (
                          <Insignia color={num(i.stock_actual) <= 0 ? 'rojo' : bajo ? 'ambar' : 'verde'}>
                            {bajo && <FiAlertTriangle />} Stock {qty(i.stock_actual)} / mín. {qty(i.stock_minimo)}
                          </Insignia>
                        ) : (
                          <Insignia>{i.tipo === 'servicio' ? 'Servicio' : 'Sin control de stock'}</Insignia>
                        )}
                        <div className="flex gap-1">
                          {puedeEditar && i.tipo === 'producto' && i.controla_stock && (
                            <BotonIcono etiqueta="Movimiento" onClick={() => setMoviendo(i)}>
                              <FiRepeat />
                            </BotonIcono>
                          )}
                          {puedeEditar && (
                            <BotonIcono etiqueta="Editar" onClick={() => setEditando(i)}>
                              <FiEdit2 />
                            </BotonIcono>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}

      <ModalItem abierto={nuevo || !!editando} item={editando} onCerrar={() => { setNuevo(false); setEditando(null); }} />
      <ModalMovimiento item={moviendo} onCerrar={() => setMoviendo(null)} />
      <ModalImportarItems abierto={importar} onCerrar={() => setImportar(false)} />
    </div>
  );
}
