import { useEffect, useState } from 'react';
import { useEmpresa } from '../../context/AuthContext';
import { useDatos } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { guardarItem } from '../../lib/api';
import { margen } from '../../lib/calc';
import { money, pct } from '../../lib/format';
import type { Item, TipoItem } from '../../lib/types';
import { Modal } from '../Modal';
import { AreaTexto, Boton, Campo, Entrada, EntradaNumero, Interruptor, Pestanas } from '../ui';

type Borrador = Omit<Item, 'id' | 'empresa_id' | 'created_at'> & { id?: string };

function vacio(impuesto: number): Borrador {
  return {
    codigo_sku: '',
    codigo_barras: '',
    nombre: '',
    descripcion: '',
    tipo: 'producto',
    precio_venta: 0,
    costo_unitario: 0,
    impuesto_porcentaje: impuesto,
    controla_stock: true,
    stock_actual: 0,
    stock_minimo: 0,
    activo: true,
  };
}

export function ModalItem({ abierto, item, onCerrar }: { abierto: boolean; item: Item | null; onCerrar: () => void }) {
  const { empresa } = useEmpresa();
  const { aplicarItem } = useDatos();
  const toast = useToast();
  const [f, setF] = useState<Borrador>(() => vacio(empresa.impuesto_defecto_pct));
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (abierto) setF(item ? { ...item } : vacio(Number(empresa.impuesto_defecto_pct)));
  }, [abierto, item, empresa.impuesto_defecto_pct]);

  const set = <K extends keyof Borrador>(k: K, v: Borrador[K]) => setF((s) => ({ ...s, [k]: v }));
  const m = margen(f);
  const sim = empresa.moneda_simbolo;

  const guardar = async () => {
    if (enviando) return;
    if (!f.nombre.trim()) {
      toast.error('El nombre es obligatorio.');
      return;
    }
    if (f.impuesto_porcentaje < 0 || f.impuesto_porcentaje > 100) {
      toast.error('El impuesto debe estar entre 0 y 100%.');
      return;
    }
    setEnviando(true);
    try {
      const guardado = await guardarItem(f, empresa.id);
      aplicarItem(guardado);
      toast.ok(item ? 'Artículo actualizado.' : 'Artículo creado.');
      onCerrar();
    } catch (e) {
      toast.error(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo={item ? 'Editar artículo' : 'Nuevo artículo'}
      tamano="lg"
      bloquearCierre={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton cargando={enviando} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <Pestanas<TipoItem>
          valor={f.tipo}
          onCambio={(t) => setF((s) => ({ ...s, tipo: t, controla_stock: t === 'producto' ? s.controla_stock : false }))}
          opciones={[
            { valor: 'producto', etiqueta: 'Producto físico' },
            { valor: 'servicio', etiqueta: 'Servicio' },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre *" className="sm:col-span-2">
            <Entrada autoFocus value={f.nombre} maxLength={150} onChange={(e) => set('nombre', e.target.value)} />
          </Campo>
          <Campo etiqueta="Código SKU">
            <Entrada value={f.codigo_sku ?? ''} maxLength={60} onChange={(e) => set('codigo_sku', e.target.value)} />
          </Campo>
          <Campo etiqueta="Código de barras" ayuda="Puedes escanearlo directamente aquí.">
            <Entrada value={f.codigo_barras ?? ''} maxLength={60} inputMode="numeric" onChange={(e) => set('codigo_barras', e.target.value)} />
          </Campo>
          <Campo etiqueta="Precio de venta (sin impuesto)">
            <EntradaNumero valor={f.precio_venta} min={0} prefijo={sim} onCambio={(v) => set('precio_venta', v)} />
          </Campo>
          <Campo etiqueta="Costo unitario">
            <EntradaNumero valor={f.costo_unitario} min={0} prefijo={sim} onCambio={(v) => set('costo_unitario', v)} />
          </Campo>
          <Campo etiqueta="Impuesto (%)">
            <EntradaNumero valor={f.impuesto_porcentaje} min={0} onCambio={(v) => set('impuesto_porcentaje', Math.min(v, 100))} />
          </Campo>
          <div className="flex flex-col justify-end rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">
            <span className="text-xs uppercase text-slate-500">Margen bruto estimado</span>
            <span className={m.monto < 0 ? 'font-semibold text-red-700' : 'font-semibold text-emerald-700'}>
              {money(m.monto, sim)} ({pct(m.pct)})
            </span>
          </div>

          {f.tipo === 'producto' && (
            <>
              <div className="sm:col-span-2">
                <Interruptor activo={f.controla_stock} onCambio={(v) => set('controla_stock', v)} etiqueta="Controlar inventario (stock)" />
              </div>
              {f.controla_stock && (
                <>
                  <Campo
                    etiqueta={item ? 'Stock actual' : 'Stock inicial'}
                    ayuda={item ? 'Para cambiarlo usa “Movimiento” (queda registrado en el Kardex).' : 'Se registrará en el Kardex como stock inicial.'}
                  >
                    <EntradaNumero valor={f.stock_actual} min={0} decimales={3} disabled={!!item} onCambio={(v) => set('stock_actual', v)} />
                  </Campo>
                  <Campo etiqueta="Stock mínimo (alerta)">
                    <EntradaNumero valor={f.stock_minimo} min={0} decimales={3} onCambio={(v) => set('stock_minimo', v)} />
                  </Campo>
                </>
              )}
            </>
          )}
          <Campo etiqueta="Descripción" className="sm:col-span-2">
            <AreaTexto value={f.descripcion ?? ''} maxLength={500} onChange={(e) => set('descripcion', e.target.value)} />
          </Campo>
          <div className="sm:col-span-2">
            <Interruptor activo={f.activo} onCambio={(v) => set('activo', v)} etiqueta="Activo (disponible para vender)" />
          </div>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
