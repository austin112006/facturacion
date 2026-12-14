import { useEffect, useState } from 'react';
import { useEmpresa } from '../../context/AuthContext';
import { useDatos } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { registrarMovimiento } from '../../lib/api';
import { num, qty, r3 } from '../../lib/format';
import type { Item } from '../../lib/types';
import { Modal } from '../Modal';
import { Boton, Campo, Entrada, EntradaNumero, Seleccion } from '../ui';

type TipoManual = 'entrada_compra' | 'ajuste_positivo' | 'ajuste_negativo';

export function ModalMovimiento({ item, onCerrar }: { item: Item | null; onCerrar: () => void }) {
  const { empresa } = useEmpresa();
  const { recargarItems } = useDatos();
  const toast = useToast();
  const [tipo, setTipo] = useState<TipoManual>('entrada_compra');
  const [cantidad, setCantidad] = useState(0);
  const [motivo, setMotivo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [costo, setCosto] = useState(0);
  const [actualizarCosto, setActualizarCosto] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (item) {
      setTipo('entrada_compra');
      setCantidad(0);
      setMotivo('');
      setReferencia('');
      setCosto(num(item.costo_unitario));
      setActualizarCosto(false);
    }
  }, [item]);

  if (!item) return null;
  const delta = tipo === 'ajuste_negativo' ? -cantidad : cantidad;
  const nuevo = r3(num(item.stock_actual) + delta);

  const guardar = async () => {
    if (enviando) return;
    if (cantidad <= 0) return toast.error('La cantidad debe ser mayor que cero.');
    if (motivo.trim().length < 3) return toast.error('Escribe el motivo del movimiento (mínimo 3 caracteres).');
    if (nuevo < 0) return toast.error('El ajuste dejaría el stock en negativo.');
    setEnviando(true);
    try {
      await registrarMovimiento({
        item_id: item.id,
        tipo,
        cantidad,
        motivo: motivo.trim(),
        referencia: referencia.trim() || null,
        costo_unitario: tipo === 'entrada_compra' && actualizarCosto ? costo : null,
      });
      toast.ok('Movimiento registrado en el Kardex.');
      void recargarItems();
      onCerrar();
    } catch (e) {
      toast.error(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Movimiento: ${item.nombre}`}
      bloquearCierre={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton cargando={enviando} onClick={() => void guardar()}>
            Registrar
          </Boton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200">
            <div className="text-[11px] uppercase text-slate-500">Actual</div>
            <div className="font-semibold tabular-nums">{qty(item.stock_actual)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200">
            <div className="text-[11px] uppercase text-slate-500">Movimiento</div>
            <div className={`font-semibold tabular-nums ${delta < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{delta > 0 ? '+' : ''}{qty(delta)}</div>
          </div>
          <div className={`rounded-xl p-2 ring-1 ${nuevo < 0 ? 'bg-red-50 ring-red-200' : 'bg-brand-50 ring-brand-200'}`}>
            <div className="text-[11px] uppercase text-slate-500">Nuevo</div>
            <div className="font-bold tabular-nums">{qty(nuevo)}</div>
          </div>
        </div>
        <Campo etiqueta="Tipo de movimiento">
          <Seleccion value={tipo} onChange={(e) => setTipo(e.target.value as TipoManual)}>
            <option value="entrada_compra">Entrada por compra</option>
            <option value="ajuste_positivo">Ajuste positivo (sobrante, devolución…)</option>
            <option value="ajuste_negativo">Ajuste negativo (merma, daño, pérdida…)</option>
          </Seleccion>
        </Campo>
        <Campo etiqueta="Cantidad">
          <EntradaNumero valor={cantidad} min={0} decimales={3} autoFocus onCambio={setCantidad} />
        </Campo>
        <Campo etiqueta="Motivo *">
          <Entrada value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder={tipo === 'entrada_compra' ? 'Ej. Compra a proveedor' : 'Ej. Conteo físico'} />
        </Campo>
        <Campo etiqueta="Referencia" ayuda="Factura del proveedor, orden de compra, etc.">
          <Entrada value={referencia} maxLength={80} onChange={(e) => setReferencia(e.target.value)} />
        </Campo>
        {tipo === 'entrada_compra' && (
          <div className="rounded-xl p-3 ring-1 ring-slate-200">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={actualizarCosto} onChange={(e) => setActualizarCosto(e.target.checked)} className="h-4 w-4 accent-brand-600" />
              Actualizar el costo unitario con esta compra
            </label>
            {actualizarCosto && (
              <Campo etiqueta="Nuevo costo unitario" className="mt-2">
                <EntradaNumero valor={costo} min={0} prefijo={empresa.moneda_simbolo} onCambio={setCosto} />
              </Campo>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
