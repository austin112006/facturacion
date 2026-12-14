import { useState } from 'react';
import { FiUnlock } from 'react-icons/fi';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { abrirCaja } from '../lib/api';
import { Modal } from './Modal';
import { Boton, Campo, EntradaNumero } from './ui';

export function ModalAbrirCaja({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const { empresa } = useEmpresa();
  const { setCajaAbierta, recargarCaja } = useDatos();
  const toast = useToast();
  const [monto, setMonto] = useState(0);
  const [enviando, setEnviando] = useState(false);

  const abrir = async () => {
    if (enviando) return;
    setEnviando(true);
    try {
      const c = await abrirCaja(monto);
      setCajaAbierta(c);
      toast.ok('Caja abierta. ¡Buen turno!');
      setMonto(0);
      onCerrar();
    } catch (e) {
      toast.error(e);
      void recargarCaja();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo="Abrir caja"
      tamano="sm"
      bloquearCierre={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton icono={<FiUnlock />} cargando={enviando} onClick={() => void abrir()}>
            Abrir caja
          </Boton>
        </>
      }
    >
      <Campo etiqueta="Fondo inicial en efectivo" ayuda="Dinero con el que inicia el turno (sencillo / cambio).">
        <EntradaNumero valor={monto} min={0} onCambio={setMonto} prefijo={empresa.moneda_simbolo} autoFocus onEnter={() => void abrir()} />
      </Campo>
    </Modal>
  );
}
