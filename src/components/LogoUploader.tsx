import { useEffect, useRef, useState } from 'react';
import { FiImage, FiX } from 'react-icons/fi';
import { useToast } from '../context/ToastContext';

/** Selector de logo con vista previa. `actual` es la URL ya guardada (si existe). */
export function LogoUploader({ archivo, onArchivo, actual }: { archivo: File | null; onArchivo: (f: File | null) => void; actual?: string | null }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!archivo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(archivo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  const src = preview ?? actual ?? null;

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50 text-2xl text-slate-400 ring-1 ring-slate-300 hover:ring-brand-400"
        aria-label="Elegir logo"
      >
        {src ? <img src={src} alt="Logo" className="h-full w-full object-contain" /> : <FiImage />}
      </button>
      <div className="flex flex-col gap-1 text-sm">
        <button type="button" className="text-left font-medium text-brand-700 hover:underline" onClick={() => input.current?.click()}>
          {src ? 'Cambiar logo' : 'Subir logo'}
        </button>
        {archivo && (
          <button type="button" className="inline-flex items-center gap-1 text-left text-slate-500 hover:text-red-600" onClick={() => onArchivo(null)}>
            <FiX /> Quitar selección
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = '';
          if (!f) return;
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
            toast.error('Formato no permitido. Usa PNG, JPG o WEBP.');
            return;
          }
          if (f.size > 2 * 1024 * 1024) {
            toast.error('El logo no puede pesar más de 2 MB.');
            return;
          }
          onArchivo(f);
        }}
      />
    </div>
  );
}
