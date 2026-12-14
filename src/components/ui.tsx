import {
  forwardRef,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { FiInbox, FiLoader, FiSearch, FiX } from 'react-icons/fi';

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Botones
// ---------------------------------------------------------------------------
type Variante = 'primario' | 'secundario' | 'peligro' | 'fantasma' | 'exito';
type Tamano = 'sm' | 'md' | 'lg';

const VARIANTES: Record<Variante, string> = {
  primario: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 shadow-sm',
  secundario: 'bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 active:bg-slate-100',
  peligro: 'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 shadow-sm',
  fantasma: 'text-slate-600 hover:bg-slate-100 active:bg-slate-200',
  exito: 'bg-emerald-600 text-white hover:bg-emerald-700 active:bg-emerald-800 shadow-sm',
};
const TAMANOS: Record<Tamano, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-base gap-2 rounded-xl',
};

export interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  tamano?: Tamano;
  cargando?: boolean;
  icono?: ReactNode;
  bloque?: boolean;
}

export const Boton = forwardRef<HTMLButtonElement, BotonProps>(function Boton(
  { variante = 'primario', tamano = 'md', cargando, icono, bloque, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || cargando}
      className={cx(
        'inline-flex select-none items-center justify-center font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTES[variante],
        TAMANOS[tamano],
        bloque && 'w-full',
        className,
      )}
      {...rest}
    >
      {cargando ? <FiLoader className="animate-spin" /> : icono}
      {children}
    </button>
  );
});

export function BotonIcono({
  etiqueta,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { etiqueta: string }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      className={cx(
        'inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200 disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Campos de formulario
// ---------------------------------------------------------------------------
export function Campo({
  etiqueta,
  ayuda,
  error,
  children,
  className,
  htmlFor,
}: {
  etiqueta?: ReactNode;
  ayuda?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      {etiqueta && (
        <label htmlFor={htmlFor} className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {etiqueta}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-red-600">{error}</p> : ayuda ? <p className="text-xs text-slate-500">{ayuda}</p> : null}
    </div>
  );
}

const baseInput =
  'rounded-xl border border-slate-300 bg-white px-3 text-[16px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 disabled:bg-slate-100 disabled:text-slate-500 sm:text-sm';

/** Ancho completo salvo que el className ya defina un ancho (w-*) — evita clases en conflicto. */
function ancho(className?: string): string {
  return className && /(^|\s)(w-|flex-1)/.test(className) ? '' : 'w-full';
}

export const Entrada = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Entrada(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx(baseInput, ancho(className), 'h-10', className)} {...rest} />;
});

export function Seleccion({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(baseInput, ancho(className), 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function AreaTexto({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(baseInput, ancho(className), 'min-h-[72px] py-2', className)} {...rest} />;
}

/**
 * Entrada numérica tolerante (acepta coma o punto decimal). Mantiene el texto
 * mientras se escribe y entrega el número al padre.
 */
export function EntradaNumero({
  valor,
  onCambio,
  min,
  decimales = 2,
  className,
  placeholder,
  disabled,
  autoFocus,
  id,
  prefijo,
  onEnter,
  ariaLabel,
}: {
  valor: number;
  onCambio: (v: number) => void;
  min?: number;
  decimales?: number;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  prefijo?: string;
  onEnter?: () => void;
  ariaLabel?: string;
}) {
  const [texto, setTexto] = useState(valor ? String(valor) : '');
  useEffect(() => {
    const actual = Number(texto.replace(',', '.'));
    if (!Number.isFinite(actual) || actual !== valor) setTexto(valor ? String(valor) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <div className={cx('relative', className)}>
      {prefijo && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">{prefijo}</span>}
      <input
        id={id}
        aria-label={ariaLabel}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder ?? '0'}
        className={cx(baseInput, 'h-10 w-full text-right tabular-nums', prefijo && 'pl-8')}
        value={texto}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        onChange={(e) => {
          const limpio = e.target.value.replace(/[^\d.,-]/g, '');
          setTexto(limpio);
          const n = Number(limpio.replace(',', '.'));
          if (limpio === '' || limpio === '-') onCambio(0);
          else if (Number.isFinite(n)) {
            const f = 10 ** decimales;
            let v = Math.round(n * f) / f;
            if (min !== undefined && v < min) v = min;
            onCambio(v);
          }
        }}
      />
    </div>
  );
}

export function Buscador({
  valor,
  onCambio,
  placeholder = 'Buscar…',
  autoFocus,
  className,
  onEnter,
  inputRef,
}: {
  valor: string;
  onCambio: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  onEnter?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className={cx('relative', className)}>
      <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoFocus={autoFocus}
        className={cx(baseInput, 'h-11 w-full pl-9 pr-9')}
        placeholder={placeholder}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      {valor && (
        <button
          type="button"
          aria-label="Limpiar búsqueda"
          onClick={() => onCambio('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
        >
          <FiX />
        </button>
      )}
    </div>
  );
}

export function Interruptor({ activo, onCambio, etiqueta, disabled }: { activo: boolean; onCambio: (v: boolean) => void; etiqueta: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx('flex cursor-pointer select-none items-center gap-3', disabled && 'opacity-50')}>
      <span className="relative inline-flex">
        <input id={id} type="checkbox" className="peer sr-only" checked={activo} disabled={disabled} onChange={(e) => onCambio(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-brand-600 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-300" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
      <span className="text-sm text-slate-700">{etiqueta}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Contenedores y estados
// ---------------------------------------------------------------------------
export function Tarjeta({ children, className, titulo, acciones }: { children: ReactNode; className?: string; titulo?: ReactNode; acciones?: ReactNode }) {
  return (
    <section className={cx('rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5', className)}>
      {(titulo || acciones) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {titulo && <h2 className="text-base font-semibold text-slate-800">{titulo}</h2>}
          {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type ColorInsignia = 'gris' | 'verde' | 'rojo' | 'ambar' | 'azul' | 'marca';
const COLORES: Record<ColorInsignia, string> = {
  gris: 'bg-slate-100 text-slate-700 ring-slate-200',
  verde: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rojo: 'bg-red-50 text-red-700 ring-red-200',
  ambar: 'bg-amber-50 text-amber-800 ring-amber-200',
  azul: 'bg-sky-50 text-sky-700 ring-sky-200',
  marca: 'bg-brand-50 text-brand-700 ring-brand-200',
};
export function Insignia({ color = 'gris', children, className }: { color?: ColorInsignia; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1', COLORES[color], className)}>{children}</span>;
}

export function Cargando({ texto = 'Cargando…', className }: { texto?: string; className?: string }) {
  return (
    <div className={cx('flex items-center justify-center gap-2 py-10 text-sm text-slate-500', className)}>
      <FiLoader className="animate-spin" /> {texto}
    </div>
  );
}

export function Vacio({ titulo, texto, accion, icono }: { titulo: string; texto?: ReactNode; accion?: ReactNode; icono?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <div className="text-4xl text-slate-300">{icono ?? <FiInbox />}</div>
      <p className="font-medium text-slate-700">{titulo}</p>
      {texto && <p className="max-w-sm text-sm text-slate-500">{texto}</p>}
      {accion && <div className="mt-2">{accion}</div>}
    </div>
  );
}

export function AvisoError({ texto, onReintentar }: { texto: string; onReintentar?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
      <span>{texto}</span>
      {onReintentar && (
        <Boton tamano="sm" variante="secundario" onClick={onReintentar}>
          Reintentar
        </Boton>
      )}
    </div>
  );
}

export function Pestanas<T extends string>({ valor, opciones, onCambio, className }: { valor: T; opciones: { valor: T; etiqueta: ReactNode }[]; onCambio: (v: T) => void; className?: string }) {
  return (
    <div className={cx('inline-flex rounded-xl bg-slate-100 p-1', className)} role="tablist">
      {opciones.map((o) => (
        <button
          key={o.valor}
          role="tab"
          aria-selected={valor === o.valor}
          onClick={() => onCambio(o.valor)}
          className={cx(
            'whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition',
            valor === o.valor ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

export function EncabezadoPagina({ titulo, subtitulo, acciones }: { titulo: ReactNode; subtitulo?: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{titulo}</h1>
        {subtitulo && <p className="mt-0.5 text-sm text-slate-500">{subtitulo}</p>}
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </div>
  );
}

export function Kpi({ etiqueta, valor, detalle, color = 'slate', icono }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; color?: 'slate' | 'verde' | 'rojo' | 'ambar' | 'marca'; icono?: ReactNode }) {
  const c = {
    slate: 'text-slate-900',
    verde: 'text-emerald-700',
    rojo: 'text-red-700',
    ambar: 'text-amber-700',
    marca: 'text-brand-700',
  }[color];
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <span>{etiqueta}</span>
        {icono && <span className="text-base text-slate-400">{icono}</span>}
      </div>
      <div className={cx('mt-1 text-xl font-bold tabular-nums sm:text-2xl', c)}>{valor}</div>
      {detalle && <div className="mt-0.5 text-xs text-slate-500">{detalle}</div>}
    </div>
  );
}
