import { FiCheckCircle, FiShoppingCart } from 'react-icons/fi';
import { money, num } from '../../lib/format';
import type { FacturaCompleta } from '../../lib/types';
import { FacturaPdfBotones } from '../FacturaPdfBotones';
import { Modal } from '../Modal';
import { Boton } from '../ui';

export function VentaExitosa({ data, onNuevaVenta }: { data: FacturaCompleta | null; onNuevaVenta: () => void }) {
  if (!data) return null;
  const f = data.factura;
  const sim = f.empresa_snapshot?.moneda_simbolo || '₡';
  const pendiente = Math.max(num(f.total_final) - num(f.monto_pagado), 0);
  return (
    <Modal
      abierto
      onCerrar={onNuevaVenta}
      titulo="Venta registrada"
      tamano="md"
      pie={
        <Boton tamano="lg" icono={<FiShoppingCart />} onClick={onNuevaVenta} autoFocus>
          Nueva venta
        </Boton>
      }
    >
      <div className="space-y-4 text-center">
        <FiCheckCircle className="mx-auto text-5xl text-emerald-500" />
        {f.reintento && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
            Este cobro ya se había registrado antes de perder la conexión. No se duplicó la factura.
          </p>
        )}
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-500">Factura</div>
          <div className="font-mono text-xl font-bold text-slate-900">{f.codigo_unico}</div>
          <div className="text-sm text-slate-500">{f.cliente_nombre_snapshot}</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="text-xs uppercase text-slate-500">Total</div>
            <div className="text-xl font-bold tabular-nums">{money(f.total_final, sim)}</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
            <div className="text-xs uppercase text-emerald-700">Vuelto</div>
            <div className="text-2xl font-black tabular-nums text-emerald-700">{money(f.vuelto_total, sim)}</div>
          </div>
        </div>
        {pendiente > 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 ring-1 ring-amber-200">
            Saldo pendiente: {money(pendiente, sim)}
          </p>
        )}
        <div className="flex justify-center">
          <FacturaPdfBotones data={data} />
        </div>
      </div>
    </Modal>
  );
}
