import { useCallback, useEffect, useState } from 'react';
import { FiSlash } from 'react-icons/fi';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { anularFactura, cargarFacturaCompleta } from '../lib/api';
import { fechaHora, money, num, qty } from '../lib/format';
import { ETIQUETA_METODO, type FacturaCompleta } from '../lib/types';
import { FacturaPdfBotones } from './FacturaPdfBotones';
import { Confirmar, Modal } from './Modal';
import { AvisoError, Boton, Cargando, Insignia } from './ui';

export function EstadoFacturaInsignias({ estado, estadoPago }: { estado: string; estadoPago: string }) {
  if (estado === 'anulada') return <Insignia color="rojo">Anulada</Insignia>;
  if (estadoPago === 'pagado') return <Insignia color="verde">Pagada</Insignia>;
  if (estadoPago === 'parcial') return <Insignia color="ambar">Pago parcial</Insignia>;
  return <Insignia color="ambar">Pendiente</Insignia>;
}

export function ModalFacturaDetalle({ facturaId, onCerrar }: { facturaId: string | null; onCerrar: () => void }) {
  const { perfil } = useEmpresa();
  const { versiones, recargarItems } = useDatos();
  const toast = useToast();
  const [data, setData] = useState<FacturaCompleta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anular, setAnular] = useState(false);

  const cargar = useCallback(async () => {
    if (!facturaId) return;
    setError(null);
    try {
      setData(await cargarFacturaCompleta(facturaId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [facturaId]);

  useEffect(() => {
    setData(null);
    void cargar();
  }, [cargar]);

  // Si otro usuario anula la factura mientras está abierta, se refleja en vivo
  useEffect(() => {
    if (facturaId && data) void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versiones.facturas]);

  const f = data?.factura;
  const sim = f?.empresa_snapshot?.moneda_simbolo || '₡';
  const pendiente = f ? Math.max(num(f.total_final) - num(f.monto_pagado), 0) : 0;

  return (
    <>
      <Modal abierto={!!facturaId} onCerrar={onCerrar} titulo={f ? `Factura ${f.codigo_unico}` : 'Factura'} tamano="lg">
        {error ? (
          <AvisoError texto={error} onReintentar={() => void cargar()} />
        ) : !data || !f ? (
          <Cargando />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-mono text-lg font-bold text-slate-900">{f.codigo_unico}</div>
                <div className="text-slate-500">{fechaHora(f.created_at)}</div>
              </div>
              <EstadoFacturaInsignias estado={f.estado} estadoPago={f.estado_pago} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Cliente</div>
                <div className="font-medium text-slate-900">{f.cliente_nombre_snapshot}</div>
                {data.cliente && (
                  <div className="text-xs text-slate-500">{[data.cliente.identificacion, data.cliente.telefono, data.cliente.correo].filter(Boolean).join(' · ')}</div>
                )}
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Cajero</div>
                <div className="font-medium text-slate-900">{f.cajero_nombre_snapshot}</div>
              </div>
            </div>

            {f.estado === 'anulada' && (
              <div className="rounded-xl bg-red-50 p-3 text-red-800 ring-1 ring-red-200">
                <div className="font-semibold">Factura anulada</div>
                <div>Motivo: {f.motivo_anulacion}</div>
                <div className="text-xs">
                  Por {f.anulada_por_nombre_snapshot} · {fechaHora(f.anulada_at)} · El inventario fue restaurado automáticamente.
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
              <table className="w-full min-w-[520px] text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Artículo</th>
                    <th className="px-3 py-2 text-right">Cant.</th>
                    <th className="px-3 py-2 text-right">Precio</th>
                    <th className="px-3 py-2 text-right">Desc.</th>
                    <th className="px-3 py-2 text-right">Imp.</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.detalles.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{d.nombre_snapshot}</div>
                        <div className="text-xs text-slate-400">{d.codigo_snapshot || (d.tipo_snapshot === 'servicio' ? 'Servicio' : '')}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{qty(d.cantidad)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(d.precio_unitario_snapshot, sim)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(d.descuento_linea) > 0 ? `-${money(d.descuento_linea, sim)}` : '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(d.impuesto_linea, sim)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{money(d.total_linea, sim)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase text-slate-500">Pagos</div>
                {data.pagos.length === 0 ? (
                  <p className="text-slate-500">Sin pagos registrados.</p>
                ) : (
                  <ul className="space-y-1">
                    {data.pagos.map((p) => (
                      <li key={p.id} className="flex justify-between gap-2">
                        <span>
                          {ETIQUETA_METODO[p.metodo]}
                          {p.referencia && <span className="text-xs text-slate-400"> · {p.referencia}</span>}
                          {num(p.vuelto) > 0 && <span className="text-xs text-slate-400"> · recibido {money(p.monto_recibido, sim)}</span>}
                        </span>
                        <span className="tabular-nums">{money(p.monto_aplicado, sim)}</span>
                      </li>
                    ))}
                    {num(f.vuelto_total) > 0 && (
                      <li className="flex justify-between font-medium text-emerald-700">
                        <span>Vuelto</span>
                        <span className="tabular-nums">{money(f.vuelto_total, sim)}</span>
                      </li>
                    )}
                    {pendiente > 0 && (
                      <li className="flex justify-between font-medium text-amber-700">
                        <span>Saldo pendiente</span>
                        <span className="tabular-nums">{money(pendiente, sim)}</span>
                      </li>
                    )}
                  </ul>
                )}
              </div>
              <dl className="space-y-1">
                <div className="flex justify-between text-slate-600"><dt>Subtotal</dt><dd className="tabular-nums">{money(f.subtotal, sim)}</dd></div>
                <div className="flex justify-between text-slate-600"><dt>Descuentos</dt><dd className="tabular-nums">-{money(f.descuento_total, sim)}</dd></div>
                <div className="flex justify-between text-slate-600"><dt>Impuestos</dt><dd className="tabular-nums">{money(f.impuestos_total, sim)}</dd></div>
                {num(f.cargo_flete) > 0 && <div className="flex justify-between text-slate-600"><dt>Flete</dt><dd className="tabular-nums">{money(f.cargo_flete, sim)}</dd></div>}
                {num(f.cargo_servicio) > 0 && <div className="flex justify-between text-slate-600"><dt>Cargo por servicio</dt><dd className="tabular-nums">{money(f.cargo_servicio, sim)}</dd></div>}
                {num(f.otros_cargos_monto) > 0 && <div className="flex justify-between text-slate-600"><dt>{f.otros_cargos_label || 'Otros cargos'}</dt><dd className="tabular-nums">{money(f.otros_cargos_monto, sim)}</dd></div>}
                <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-bold text-slate-900"><dt>Total</dt><dd className="tabular-nums">{money(f.total_final, sim)}</dd></div>
              </dl>
            </div>

            {f.notas && <p className="rounded-xl bg-slate-50 p-3 text-slate-700 ring-1 ring-slate-200"><b>Notas:</b> {f.notas}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <FacturaPdfBotones data={data} compacto />
              {perfil.rol === 'admin' && f.estado === 'emitida' && (
                <Boton variante="peligro" icono={<FiSlash />} onClick={() => setAnular(true)}>
                  Anular factura
                </Boton>
              )}
            </div>
          </div>
        )}
      </Modal>
      <Confirmar
        abierto={anular}
        titulo={`Anular ${f?.codigo_unico ?? ''}`}
        mensaje={
          <div className="space-y-2">
            <p>La factura no se elimina: queda marcada como <b>anulada</b> y el stock de los productos se devuelve automáticamente al inventario.</p>
            <p className="text-red-700">Esta acción no se puede deshacer.</p>
          </div>
        }
        textoConfirmar="Anular factura"
        peligro
        pedirTexto="Motivo de la anulación"
        onCancelar={() => setAnular(false)}
        onConfirmar={async (motivo) => {
          if (!f) return;
          try {
            await anularFactura(f.id, motivo);
            toast.ok('Factura anulada y stock restaurado.');
            setAnular(false);
            await cargar();
            void recargarItems();
          } catch (e) {
            toast.error(e);
          }
        }}
      />
    </>
  );
}
