import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiDollarSign, FiFileText, FiPackage, FiShoppingCart, FiTrendingUp } from 'react-icons/fi';
import { AvisoError, Boton, Cargando, EncabezadoPagina, Insignia, Kpi, Tarjeta, Vacio } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { resumenDashboard } from '../lib/api';
import { stockBajo } from '../lib/calc';
import { check } from '../lib/errors';
import { fechaHora, money, qty } from '../lib/format';
import { Enlace, navegar } from '../lib/router';
import { supabase } from '../lib/supabase';
import type { Factura, ResumenDashboard } from '../lib/types';

export function Dashboard() {
  const { empresa, perfil } = useEmpresa();
  const { items, versiones, cajaAbierta } = useDatos();
  const [resumen, setResumen] = useState<ResumenDashboard | null>(null);
  const [recientes, setRecientes] = useState<Factura[]>([]);
  const [error, setError] = useState<string | null>(null);
  const sim = empresa.moneda_simbolo;

  const cargar = useCallback(async () => {
    try {
      setError(null);
      const [r, f] = await Promise.all([
        resumenDashboard(),
        supabase.from('facturas').select('*').eq('empresa_id', empresa.id).order('created_at', { ascending: false }).limit(6),
      ]);
      setResumen(r);
      setRecientes(check(f) as Factura[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [empresa.id]);

  useEffect(() => {
    void cargar();
  }, [cargar, versiones.facturas, versiones.caja]);

  const bajos = useMemo(() => items.filter(stockBajo), [items]);
  const puedeVender = perfil.rol === 'admin' || perfil.rol === 'cajero';
  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';

  return (
    <div>
      <EncabezadoPagina
        titulo={`${saludo}, ${perfil.nombre_completo.split(' ')[0]}`}
        subtitulo={new Date().toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'long' })}
        acciones={
          puedeVender && (
            <Boton tamano="lg" icono={<FiShoppingCart />} onClick={() => navegar('/pos')}>
              Nueva venta
            </Boton>
          )
        }
      />

      {error && <div className="mb-4"><AvisoError texto={error} onReintentar={() => void cargar()} /></div>}

      {!resumen && !error ? (
        <Cargando />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi etiqueta="Ventas de hoy" valor={money(resumen?.ventas_hoy ?? 0, sim)} color="marca" icono={<FiTrendingUp />} />
          <Kpi etiqueta="Facturas hoy" valor={resumen?.facturas_hoy ?? 0} detalle={resumen?.anuladas_hoy ? `${resumen.anuladas_hoy} anulada(s)` : undefined} icono={<FiFileText />} />
          <Kpi
            etiqueta="Stock bajo"
            valor={bajos.length}
            color={bajos.length ? 'rojo' : 'verde'}
            detalle={bajos.length ? 'Productos por reponer' : 'Todo en orden'}
            icono={<FiPackage />}
          />
          <Kpi
            etiqueta="Caja"
            valor={cajaAbierta ? 'Abierta' : 'Cerrada'}
            color={cajaAbierta ? 'verde' : 'ambar'}
            detalle={cajaAbierta ? `Desde ${fechaHora(cajaAbierta.fecha_apertura)}` : puedeVender ? 'Ábrela para facturar' : undefined}
            icono={<FiDollarSign />}
          />
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Tarjeta
          titulo={
            <span className="inline-flex items-center gap-2">
              <FiAlertTriangle className="text-amber-500" /> Productos con stock bajo
            </span>
          }
          acciones={<Enlace a="/inventario?filtro=bajo" className="text-sm font-medium text-brand-700 hover:underline">Ver inventario</Enlace>}
        >
          {bajos.length === 0 ? (
            <Vacio titulo="Sin alertas de stock" texto="Ningún producto está por debajo de su stock mínimo." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {bajos.slice(0, 8).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-800">{i.nombre}</div>
                    <div className="text-xs text-slate-500">{i.codigo_sku || i.codigo_barras || 'Sin código'} · mínimo {qty(i.stock_minimo)}</div>
                  </div>
                  <Insignia color={Number(i.stock_actual) <= 0 ? 'rojo' : 'ambar'}>{qty(i.stock_actual)} en stock</Insignia>
                </li>
              ))}
              {bajos.length > 8 && <li className="pt-2 text-xs text-slate-500">…y {bajos.length - 8} más</li>}
            </ul>
          )}
        </Tarjeta>

        <Tarjeta titulo="Últimas facturas" acciones={<Enlace a="/facturas" className="text-sm font-medium text-brand-700 hover:underline">Ver todas</Enlace>}>
          {recientes.length === 0 ? (
            <Vacio titulo="Aún no hay facturas" texto={puedeVender ? 'Emite la primera desde “Vender”.' : undefined} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {recientes.map((f) => (
                <li key={f.id}>
                  <Enlace a={`/facturas?q=${encodeURIComponent(f.codigo_unico)}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-slate-800">{f.codigo_unico}</div>
                      <div className="truncate text-xs text-slate-500">
                        {f.cliente_nombre_snapshot} · {fechaHora(f.created_at)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`font-semibold tabular-nums ${f.estado === 'anulada' ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{money(f.total_final, sim)}</div>
                      {f.estado === 'anulada' ? <Insignia color="rojo">Anulada</Insignia> : f.estado_pago !== 'pagado' ? <Insignia color="ambar">{f.estado_pago}</Insignia> : null}
                    </div>
                  </Enlace>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
    </div>
  );
}
