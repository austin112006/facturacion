import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiBarChart2, FiDownload, FiRefreshCw } from 'react-icons/fi';
import { AvisoError, Boton, Campo, Cargando, EncabezadoPagina, Entrada, Kpi, Seleccion, Tarjeta, Vacio } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { reporteVentas } from '../lib/api';
import { stockBajo } from '../lib/calc';
import { exportarCSV, exportarExcel, sufijoFecha, type Celda } from '../lib/export';
import { fecha, finDiaExclusivo, inicioDia, isoDiaLocal, money, num, pct, qty } from '../lib/format';
import { ETIQUETA_METODO, type ReporteVentas } from '../lib/types';

type Rango = 'hoy' | 'ayer' | '7d' | '30d' | 'mes' | 'mes_anterior' | 'personalizado';

function calcularRango(r: Rango, desde: string, hasta: string): [string, string] {
  const hoy = new Date();
  const d = (offset: number) => isoDiaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + offset));
  switch (r) {
    case 'hoy':
      return [d(0), d(0)];
    case 'ayer':
      return [d(-1), d(-1)];
    case '7d':
      return [d(-6), d(0)];
    case '30d':
      return [d(-29), d(0)];
    case 'mes':
      return [isoDiaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), d(0)];
    case 'mes_anterior':
      return [isoDiaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), isoDiaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0))];
    default:
      return [desde || d(0), hasta || d(0)];
  }
}

function Barra({ valor, max, color = 'bg-brand-500' }: { valor: number; max: number; color?: string }) {
  const w = max > 0 ? Math.max(2, Math.round((valor / max) * 100)) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-slate-100">
      <div className={`h-2 rounded-full ${color}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export function Reportes() {
  const { empresa, perfil } = useEmpresa();
  const { items, versiones } = useDatos();
  const toast = useToast();
  const sim = empresa.moneda_simbolo;
  const verMargen = perfil.rol === 'admin';

  const [rango, setRango] = useState<Rango>('7d');
  const [desdeP, setDesdeP] = useState(isoDiaLocal());
  const [hastaP, setHastaP] = useState(isoDiaLocal());
  const [rep, setRep] = useState<ReporteVentas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [desde, hasta] = calcularRango(rango, desdeP, hastaP);

  const cargar = useCallback(async () => {
    if (desde > hasta) {
      setError('La fecha inicial no puede ser posterior a la final.');
      return;
    }
    setCargando(true);
    setError(null);
    try {
      setRep(await reporteVentas(inicioDia(desde), finDiaExclusivo(hasta)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCargando(false);
    }
  }, [desde, hasta]);

  useEffect(() => {
    void cargar();
  }, [cargar, versiones.facturas]);

  const bajos = useMemo(() => items.filter(stockBajo), [items]);
  const maxDia = Math.max(0, ...(rep?.por_dia.map((d) => num(d.total)) ?? [0]));
  const maxMetodo = Math.max(0, ...(rep?.por_metodo.map((d) => num(d.total)) ?? [0]));

  const exportar = (formato: 'csv' | 'xls') => {
    if (!rep) return;
    const r = rep.resumen;
    const resumen: Celda[][] = [
      ['Periodo', `${fecha(desde)} a ${fecha(hasta)}`],
      ['Facturas emitidas', num(r.cantidad_facturas)],
      ['Facturas anuladas', num(r.cantidad_anuladas)],
      ['Subtotal', num(r.subtotal)],
      ['Descuentos', num(r.descuentos)],
      ['Impuestos', num(r.impuestos)],
      ['Cargos adicionales', num(r.cargos)],
      ['Total vendido', num(r.total_vendido)],
      ['Total cobrado', num(r.total_cobrado)],
      ['Pendiente de cobro', num(r.pendiente_cobro)],
      ['Total anulado', num(r.total_anulado)],
      ['Ticket promedio', num(r.ticket_promedio)],
      ...(verMargen
        ? ([
            ['Venta neta (sin impuestos ni cargos)', num(r.venta_neta_items)],
            ['Costo de lo vendido', num(r.costo_total)],
            ['Utilidad bruta', num(r.utilidad_bruta)],
            ['Margen bruto %', num(r.margen_pct)],
          ] as Celda[][])
        : []),
    ];
    const metodos: Celda[][] = rep.por_metodo.map((m) => [ETIQUETA_METODO[m.metodo] ?? m.metodo, num(m.cantidad), num(m.total)]);
    const dias: Celda[][] = rep.por_dia.map((d) => [d.dia, num(d.facturas), num(d.total)]);
    const top: Celda[][] = rep.top_items.map((t) => [t.codigo ?? '', t.nombre, t.tipo, num(t.cantidad), num(t.venta_neta), ...(verMargen ? [num(t.costo), num(t.utilidad), num(t.venta_neta) > 0 ? Math.round((num(t.utilidad) * 10000) / num(t.venta_neta)) / 100 : 0] : [])]);
    const cajeros: Celda[][] = rep.por_cajero.map((c) => [c.cajero, num(c.facturas), num(c.total)]);
    const nombre = `reporte-ventas-${desde}_${hasta}-${sufijoFecha()}`;
    const encTop = ['Código', 'Artículo', 'Tipo', 'Cantidad', 'Venta neta', ...(verMargen ? ['Costo', 'Utilidad', 'Margen %'] : [])];
    if (formato === 'xls') {
      exportarExcel(nombre, [
        { nombre: 'Resumen', encabezados: ['Concepto', 'Valor'], filas: resumen },
        { nombre: 'Métodos de pago', encabezados: ['Método', 'Pagos', 'Total'], filas: metodos },
        { nombre: 'Ventas por día', encabezados: ['Día', 'Facturas', 'Total'], filas: dias },
        { nombre: 'Artículos', encabezados: encTop, filas: top },
        { nombre: 'Cajeros', encabezados: ['Cajero', 'Facturas', 'Total'], filas: cajeros },
      ]);
    } else {
      const filas: Celda[][] = [
        ...resumen,
        [],
        ['MÉTODO DE PAGO', 'PAGOS', 'TOTAL'],
        ...metodos,
        [],
        ['DÍA', 'FACTURAS', 'TOTAL'],
        ...dias,
        [],
        encTop.map((e) => e.toUpperCase()),
        ...top,
      ];
      exportarCSV(nombre, ['Concepto', 'Valor'], filas);
    }
    toast.ok('Reporte exportado.');
  };

  const r = rep?.resumen;

  return (
    <div>
      <EncabezadoPagina
        titulo="Reportes"
        subtitulo={`${fecha(desde)} — ${fecha(hasta)}`}
        acciones={
          <>
            <Boton variante="secundario" icono={<FiRefreshCw />} onClick={() => void cargar()} cargando={cargando}>Actualizar</Boton>
            <Boton variante="secundario" icono={<FiDownload />} onClick={() => exportar('csv')} disabled={!rep}>CSV</Boton>
            <Boton variante="secundario" icono={<FiDownload />} onClick={() => exportar('xls')} disabled={!rep}>Excel</Boton>
          </>
        }
      />

      <div className="mb-4 grid gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 sm:grid-cols-3">
        <Campo etiqueta="Periodo">
          <Seleccion value={rango} onChange={(e) => setRango(e.target.value as Rango)}>
            <option value="hoy">Hoy</option>
            <option value="ayer">Ayer</option>
            <option value="7d">Últimos 7 días</option>
            <option value="30d">Últimos 30 días</option>
            <option value="mes">Este mes</option>
            <option value="mes_anterior">Mes anterior</option>
            <option value="personalizado">Personalizado</option>
          </Seleccion>
        </Campo>
        {rango === 'personalizado' && (
          <>
            <Campo etiqueta="Desde">
              <Entrada type="date" value={desdeP} onChange={(e) => setDesdeP(e.target.value)} />
            </Campo>
            <Campo etiqueta="Hasta">
              <Entrada type="date" value={hastaP} onChange={(e) => setHastaP(e.target.value)} />
            </Campo>
          </>
        )}
      </div>

      {error && <div className="mb-4"><AvisoError texto={error} onReintentar={() => void cargar()} /></div>}

      {cargando && !rep ? (
        <Cargando />
      ) : !rep || !r ? null : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiqueta="Total vendido" valor={money(r.total_vendido, sim)} color="marca" detalle={`${r.cantidad_facturas} facturas · ticket prom. ${money(r.ticket_promedio, sim)}`} />
            <Kpi etiqueta="Cobrado" valor={money(r.total_cobrado, sim)} detalle={num(r.pendiente_cobro) > 0 ? `Pendiente ${money(r.pendiente_cobro, sim)}` : 'Sin saldos pendientes'} />
            {verMargen ? (
              <>
                <Kpi etiqueta="Utilidad bruta" valor={money(r.utilidad_bruta, sim)} color={num(r.utilidad_bruta) >= 0 ? 'verde' : 'rojo'} detalle={`Margen ${pct(r.margen_pct)} sobre venta neta`} />
                <Kpi etiqueta="Costo de lo vendido" valor={money(r.costo_total, sim)} detalle={`Venta neta ${money(r.venta_neta_items, sim)}`} />
              </>
            ) : (
              <>
                <Kpi etiqueta="Impuestos" valor={money(r.impuestos, sim)} />
                <Kpi etiqueta="Descuentos" valor={money(r.descuentos, sim)} />
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiqueta="Subtotal" valor={money(r.subtotal, sim)} />
            <Kpi etiqueta="Impuestos" valor={money(r.impuestos, sim)} />
            <Kpi etiqueta="Cargos (flete/servicio/otros)" valor={money(r.cargos, sim)} />
            <Kpi etiqueta="Anulado" valor={money(r.total_anulado, sim)} color={num(r.total_anulado) > 0 ? 'rojo' : 'slate'} detalle={`${r.cantidad_anuladas} factura(s)`} />
          </div>

          {r.cantidad_facturas === 0 ? (
            <Tarjeta>
              <Vacio icono={<FiBarChart2 />} titulo="Sin ventas en este periodo" />
            </Tarjeta>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Tarjeta titulo="Desglose por método de pago">
                  <ul className="space-y-3">
                    {rep.por_metodo.map((m) => (
                      <li key={m.metodo}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-slate-700">{ETIQUETA_METODO[m.metodo] ?? m.metodo} <span className="text-xs text-slate-400">({m.cantidad})</span></span>
                          <b className="tabular-nums">{money(m.total, sim)}</b>
                        </div>
                        <Barra valor={num(m.total)} max={maxMetodo} />
                      </li>
                    ))}
                  </ul>
                </Tarjeta>
                <Tarjeta titulo="Ventas por día">
                  <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {rep.por_dia.map((d) => (
                      <li key={d.dia}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-slate-700">{fecha(d.dia)} <span className="text-xs text-slate-400">({d.facturas})</span></span>
                          <b className="tabular-nums">{money(d.total, sim)}</b>
                        </div>
                        <Barra valor={num(d.total)} max={maxDia} color="bg-sky-500" />
                      </li>
                    ))}
                  </ul>
                </Tarjeta>
              </div>

              <Tarjeta titulo={verMargen ? 'Artículos vendidos · ingresos vs. costo y margen' : 'Artículos más vendidos'}>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Artículo</th>
                        <th className="py-2 pr-3 text-right">Cantidad</th>
                        <th className="py-2 pr-3 text-right">Venta neta</th>
                        {verMargen && <th className="py-2 pr-3 text-right">Costo</th>}
                        {verMargen && <th className="py-2 pr-3 text-right">Utilidad</th>}
                        {verMargen && <th className="py-2 text-right">Margen</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rep.top_items.map((t) => {
                        const m = num(t.venta_neta) > 0 ? (num(t.utilidad) * 100) / num(t.venta_neta) : 0;
                        return (
                          <tr key={`${t.item_id}-${t.nombre}`}>
                            <td className="py-2 pr-3">
                              <div className="font-medium text-slate-800">{t.nombre}</div>
                              <div className="text-xs text-slate-400">{t.codigo || t.tipo}</div>
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">{qty(t.cantidad)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">{money(t.venta_neta, sim)}</td>
                            {verMargen && <td className="py-2 pr-3 text-right tabular-nums text-slate-600">{money(t.costo, sim)}</td>}
                            {verMargen && <td className={`py-2 pr-3 text-right tabular-nums ${num(t.utilidad) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{money(t.utilidad, sim)}</td>}
                            {verMargen && <td className="py-2 text-right tabular-nums">{pct(Math.round(m * 100) / 100)}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Tarjeta>

              <div className="grid gap-4 lg:grid-cols-2">
                <Tarjeta titulo="Ventas por cajero">
                  <ul className="divide-y divide-slate-100 text-sm">
                    {rep.por_cajero.map((c) => (
                      <li key={c.cajero} className="flex justify-between py-2">
                        <span>{c.cajero} <span className="text-xs text-slate-400">({c.facturas})</span></span>
                        <b className="tabular-nums">{money(c.total, sim)}</b>
                      </li>
                    ))}
                  </ul>
                </Tarjeta>
                <Tarjeta titulo="Alertas de stock bajo">
                  {bajos.length === 0 ? (
                    <p className="text-sm text-slate-500">Ningún producto bajo el mínimo.</p>
                  ) : (
                    <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
                      {bajos.map((i) => (
                        <li key={i.id} className="flex justify-between py-2">
                          <span className="truncate pr-2">{i.nombre}</span>
                          <span className="whitespace-nowrap text-red-700">{qty(i.stock_actual)} / mín. {qty(i.stock_minimo)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Tarjeta>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
