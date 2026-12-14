import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FiX } from 'react-icons/fi';
import { AreaTexto, Boton, Campo, cx } from './ui';

let abiertos = 0;

export function Modal({
  abierto,
  onCerrar,
  titulo,
  children,
  pie,
  tamano = 'md',
  bloquearCierre,
}: {
  abierto: boolean;
  onCerrar: () => void;
  titulo: ReactNode;
  children: ReactNode;
  pie?: ReactNode;
  tamano?: 'sm' | 'md' | 'lg' | 'xl';
  bloquearCierre?: boolean;
}) {
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  const bloqueadoRef = useRef(bloquearCierre);
  bloqueadoRef.current = bloquearCierre;

  useEffect(() => {
    if (!abierto) return;
    abiertos += 1;
    document.body.style.overflow = 'hidden';
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bloqueadoRef.current) cerrarRef.current();
    };
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('keydown', tecla);
      abiertos -= 1;
      if (abiertos <= 0) {
        abiertos = 0;
        document.body.style.overflow = '';
      }
    };
  }, [abierto]);

  if (!abierto) return null;
  const ancho = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[tamano];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0" onClick={() => !bloquearCierre && onCerrar()} />
      <div className={cx('animar-aparecer relative flex max-h-[94dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-h-[90vh] sm:rounded-2xl', ancho)}>
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
          <h2 className="text-base font-semibold text-slate-900">{titulo}</h2>
          <button
            type="button"
            onClick={onCerrar}
            disabled={bloquearCierre}
            aria-label="Cerrar"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <FiX />
          </button>
        </div>
        <div className="scroll-fino flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {pie && <div className="pb-safe flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-5">{pie}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Diálogo de confirmación, opcionalmente con un campo de texto obligatorio (ej. motivo). */
export function Confirmar({
  abierto,
  titulo,
  mensaje,
  textoConfirmar = 'Confirmar',
  peligro,
  pedirTexto,
  minimoTexto = 3,
  onCancelar,
  onConfirmar,
}: {
  abierto: boolean;
  titulo: string;
  mensaje: ReactNode;
  textoConfirmar?: string;
  peligro?: boolean;
  pedirTexto?: string;
  minimoTexto?: number;
  onCancelar: () => void;
  onConfirmar: (texto: string) => Promise<void> | void;
}) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (abierto) setTexto('');
  }, [abierto]);
  const valido = !pedirTexto || texto.trim().length >= minimoTexto;
  return (
    <Modal
      abierto={abierto}
      onCerrar={onCancelar}
      titulo={titulo}
      tamano="sm"
      bloquearCierre={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton
            variante={peligro ? 'peligro' : 'primario'}
            disabled={!valido}
            cargando={enviando}
            onClick={async () => {
              setEnviando(true);
              try {
                await onConfirmar(texto.trim());
              } finally {
                setEnviando(false);
              }
            }}
          >
            {textoConfirmar}
          </Boton>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <div>{mensaje}</div>
        {pedirTexto && (
          <Campo etiqueta={pedirTexto} ayuda={`Mínimo ${minimoTexto} caracteres.`}>
            <AreaTexto autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} />
          </Campo>
        )}
      </div>
    </Modal>
  );
}
