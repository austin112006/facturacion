import { useEffect, useState } from 'react';
import { useEmpresa } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { guardarCliente } from '../lib/api';
import type { Cliente } from '../lib/types';
import { Modal } from './Modal';
import { Boton, Campo, Entrada } from './ui';

export function ModalCliente({
  abierto,
  cliente,
  nombreInicial,
  onCerrar,
  onGuardado,
}: {
  abierto: boolean;
  cliente?: Cliente | null;
  nombreInicial?: string;
  onCerrar: () => void;
  onGuardado: (c: Cliente) => void;
}) {
  const { empresa } = useEmpresa();
  const toast = useToast();
  const [f, setF] = useState<Partial<Cliente>>({});
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (abierto) setF(cliente ? { ...cliente } : { nombre: nombreInicial ?? '' });
  }, [abierto, cliente, nombreInicial]);

  const set = (k: keyof Cliente, v: string) => setF((s) => ({ ...s, [k]: v }));

  const guardar = async () => {
    if (enviando) return;
    setEnviando(true);
    try {
      const c = await guardarCliente(f, empresa.id);
      toast.ok(cliente ? 'Cliente actualizado.' : 'Cliente creado.');
      onGuardado(c);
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
      titulo={cliente ? 'Editar cliente' : 'Nuevo cliente'}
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
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <Campo etiqueta="Nombre *" className="sm:col-span-2">
          <Entrada autoFocus value={f.nombre ?? ''} onChange={(e) => set('nombre', e.target.value)} />
        </Campo>
        <Campo etiqueta="Identificación">
          <Entrada value={f.identificacion ?? ''} onChange={(e) => set('identificacion', e.target.value)} />
        </Campo>
        <Campo etiqueta="Teléfono">
          <Entrada inputMode="tel" value={f.telefono ?? ''} onChange={(e) => set('telefono', e.target.value)} />
        </Campo>
        <Campo etiqueta="Correo">
          <Entrada type="email" value={f.correo ?? ''} onChange={(e) => set('correo', e.target.value)} />
        </Campo>
        <Campo etiqueta="Dirección">
          <Entrada value={f.direccion ?? ''} onChange={(e) => set('direccion', e.target.value)} />
        </Campo>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
