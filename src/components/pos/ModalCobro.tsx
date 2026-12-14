import { useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiPlus, FiTrash2 } from 'react-icons/fi';
import { aplicarPagos, type PagoEntrada } from '../../lib/calc';
import { money, nuevoId, r2 } from '../../lib/format';
import { METODOS_PAGO, type MetodoPago } from '../../lib/types';
import { Modal } from '../Modal';
import { Boton, BotonIcono, Entrada, EntradaNumero, Interruptor, Seleccion, cx } from '../ui';

/** Billetes sugeridos para pago rápido en efectivo (redondeo hacia arriba). */
function sugerencias(total: number): number[] {
  const pasos = [1000, 2000, 5000, 10000, 20000, 50000];
  const set = new Set<number>();
  for (const p of pasos) {
    const v = Math.ceil(total / p) * p;
    if (v > total) set.add(v);
  }
  return [...set].sort((a, b) => a - b).slice(0, 4);
}

export function ModalCobro({
  abierto,
  total,
  simbolo,
  procesando,
  tieneCliente,
  onCerrar,
  onConfirmar,
}: {
  abierto: boolean;
  total: number;
  simbolo: string;
  procesando: boolean;
  tieneCliente: boolean;
  onCerrar: () => void;
  onConfirmar: (pagos: PagoEntrada[]) => void;
}) {
  const [pagos, setPagos] = useState<PagoEntrada[]>([]);
  const [permitirSaldo, setPermitirSaldo] = useState(false);

  useEffect(() => {
    if (abierto) {
      setPagos([{ id: nuevoId(), metodo: 'efectivo', monto: r2(total), referencia: '' }]);
      setPermitirSaldo(false);
    }
  }, [abierto, total]);

  const res = useMemo(() => aplicarPagos(total, pagos.filter((p) => p.monto > 0)), [total, pagos]);
  const hayMontosCero = pagos.some((p) => !(p.monto > 0));
  const faltante = res.pendiente > 0;
  const puedeConfirmar = !procesando && res.errores.length === 0 && (!faltante || permitirSaldo);

  const actualizar = (id: string, cambios: Partial<PagoEntrada>) => setPagos((ps) => ps.map((p) => (p.id === id ? { ...p, ...cambios } : p)));
  const agregar = (metodo: MetodoPago = 'tarjeta') =>
    setPagos((ps) => [...ps, { id: nuevoId(), metodo, monto: Math.max(res.pendiente, 0), referencia: '' }]);

  const confirmar = () => {
    if (!puedeConfirmar) return;
    onConfirmar(pagos.filter((p) => p.monto > 0));
  };

  const efectivoUnico = pagos.length === 1 && pagos[0].metodo === 'efectivo';

  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      bloquearCierre={procesando}
      titulo="Cobrar"
      tamano="md"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={procesando}>
            Volver
          </Boton>
          <Boton variante="exito" tamano="lg" icono={<FiCheck />} cargando={procesando} disabled={!puedeConfirmar} onClick={confirmar} className="min-w-48">
            {procesando ? 'Procesando cobro…' : faltante ? 'Emitir con saldo pendiente' : 'Confirmar cobro'}
          </Boton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl bg-slate-900 p-4 text-center text-white">
          <div className="text-xs uppercase tracking-wider text-slate-300">Total a cobrar</div>
          <div className="text-3xl font-bold tabular-nums sm:text-4xl">{money(total, simbolo)}</div>
        </div>

        <div className="space-y-3">
          {pagos.map((p, i) => {
            const calc = res.pagos.find((x) => x.id === p.id);
            return (
              <div key={p.id} className="rounded-xl p-3 ring-1 ring-slate-200">
                <div className="flex items-center gap-2">
                  <Seleccion
                    value={p.metodo}
                    onChange={(e) => actualizar(p.id, { metodo: e.target.value as MetodoPago })}
                    className="w-40 shrink-0"
                    aria-label={`Método del pago ${i + 1}`}
                    disabled={procesando}
                  >
                    {METODOS_PAGO.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </Seleccion>
                  <EntradaNumero
                    className="flex-1"
                    valor={p.monto}
                    min={0}
                    prefijo={simbolo}
                    onCambio={(v) => actualizar(p.id, { monto: v })}
                    onEnter={confirmar}
                    ariaLabel={p.metodo === 'efectivo' ? 'Efectivo recibido' : 'Monto'}
                    disabled={procesando}
                    autoFocus={i === 0}
                  />
                  {pagos.length > 1 && (
                    <BotonIcono etiqueta="Quitar pago" onClick={() => setPagos((ps) => ps.filter((x) => x.id !== p.id))} disabled={procesando}>
                      <FiTrash2 />
                    </BotonIcono>
                  )}
                </div>
                {p.metodo !== 'efectivo' && (
                  <Entrada
                    className="mt-2"
                    placeholder="Referencia / autorización (opcional)"
                    value={p.referencia}
                    maxLength={60}
                    onChange={(e) => actualizar(p.id, { referencia: e.target.value })}
                    disabled={procesando}
                  />
                )}
                {p.metodo === 'efectivo' && efectivoUnico && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium hover:bg-slate-200" onClick={() => actualizar(p.id, { monto: r2(total) })}>
                      Exacto
                    </button>
                    {sugerencias(total).map((v) => (
                      <button key={v} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium tabular-nums hover:bg-slate-200" onClick={() => actualizar(p.id, { monto: v })}>
                        {money(v, simbolo).replace(/,00$/, '')}
                      </button>
                    ))}
                  </div>
                )}
                {calc && p.monto > 0 && (
                  <div className="mt-2 flex justify-between text-xs text-slate-500">
                    <span>Aplicado: {money(calc.aplicado, simbolo)}</span>
                    {calc.vuelto > 0 && <span className="font-semibold text-emerald-700">Vuelto: {money(calc.vuelto, simbolo)}</span>}
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Boton variante="fantasma" tamano="sm" icono={<FiPlus />} onClick={() => agregar('tarjeta')} disabled={procesando}>
              Agregar otro método (pago mixto)
            </Boton>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200">
            <div className="text-[11px] uppercase text-slate-500">Pagado</div>
            <div className="font-semibold tabular-nums">{money(res.pagado, simbolo)}</div>
          </div>
          <div className={cx('rounded-xl p-2 ring-1', faltante ? 'bg-amber-50 ring-amber-200' : 'bg-slate-50 ring-slate-200')}>
            <div className="text-[11px] uppercase text-slate-500">Pendiente</div>
            <div className={cx('font-semibold tabular-nums', faltante && 'text-amber-700')}>{money(res.pendiente, simbolo)}</div>
          </div>
          <div className={cx('rounded-xl p-2 ring-1', res.vuelto > 0 ? 'bg-emerald-50 ring-emerald-200' : 'bg-slate-50 ring-slate-200')}>
            <div className="text-[11px] uppercase text-slate-500">Vuelto</div>
            <div className={cx('text-lg font-bold tabular-nums', res.vuelto > 0 && 'text-emerald-700')}>{money(res.vuelto, simbolo)}</div>
          </div>
        </div>

        {res.errores.map((e) => (
          <p key={e} className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            <FiAlertTriangle className="mt-0.5 shrink-0" /> {e}
          </p>
        ))}
        {hayMontosCero && pagos.length > 1 && <p className="text-xs text-slate-500">Los pagos en cero se ignoran.</p>}

        {faltante && (
          <div className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
            <Interruptor
              activo={permitirSaldo}
              onCambio={setPermitirSaldo}
              etiqueta={<span>Emitir con saldo pendiente de <b>{money(res.pendiente, simbolo)}</b> (crédito)</span>}
              disabled={procesando}
            />
            {!tieneCliente && permitirSaldo && (
              <p className="mt-2 text-xs text-amber-800">Recomendación: selecciona un cliente para identificar quién debe el saldo.</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
