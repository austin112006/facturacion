import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FiAlertTriangle,
  FiCamera,
  FiCheckCircle,
  FiChevronDown,
  FiChevronUp,
  FiMinus,
  FiPackage,
  FiPlus,
  FiShoppingCart,
  FiTool,
  FiTrash2,
  FiUnlock,
  FiUser,
  FiX,
  FiZap,
  FiZapOff,
} from 'react-icons/fi';
import { ModalAbrirCaja } from '../components/AbrirCaja';
import { Modal, Confirmar } from '../components/Modal';
import { ModalCobro } from '../components/pos/ModalCobro';
import { SelectorCliente } from '../components/pos/SelectorCliente';
import { VentaExitosa } from '../components/pos/VentaExitosa';
import { AreaTexto, Boton, BotonIcono, Buscador, Campo, Cargando, Entrada, EntradaNumero, Insignia, Pestanas, Vacio, cx } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useConexion } from '../context/ConnectionContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { cargarFacturaCompleta, crearFactura } from '../lib/api';
import { CARGOS_VACIOS, calcularTotales, type Cargos, type LineaCarrito, type PagoEntrada } from '../lib/calc';
import { esErrorDeRed } from '../lib/errors';
import { money, nuevoId, num, qty, r3 } from '../lib/format';
import { CLIENTE_CONTADO, type Cliente, type FacturaCompleta, type Item } from '../lib/types';

interface LineaGuardada {
  itemId: string;
  cantidad: number;
  descuento: number;
}
interface CarritoGuardado {
  lineas: LineaGuardada[];
  cargos: Cargos;
  cliente: Cliente | null;
  notas: string;
  clave: string | null;
}

const VACIO: CarritoGuardado = { lineas: [], cargos: CARGOS_VACIOS, cliente: null, notas: '', clave: null };

function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function leerCarrito(clave: string): CarritoGuardado {
  try {
    const raw = localStorage.getItem(clave);
    if (!raw) return VACIO;
    const c = JSON.parse(raw) as CarritoGuardado;
    return { ...VACIO, ...c, cargos: { ...CARGOS_VACIOS, ...(c.cargos ?? {}) } };
  } catch {
    return VACIO;
  }
}

export function Pos() {
  const { empresa, perfil } = useEmpresa();
  const { items, itemsPorId, cargandoItems, cajaAbierta, cargandoCaja, recargarItems } = useDatos();
  const { enLinea, realtime } = useConexion();
  const toast = useToast();
  const sim = empresa.moneda_simbolo;
  const claveStorage = `pos-carrito-${empresa.id}-${perfil.id}`;

  const [carrito, setCarrito] = useState<CarritoGuardado>(() => leerCarrito(claveStorage));
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState<'todos' | 'producto' | 'servicio'>('todos');
  const [carritoMovil, setCarritoMovil] = useState(false);
  const [selCliente, setSelCliente] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [exito, setExito] = useState<FacturaCompleta | null>(null);
  const [abrirCaja, setAbrirCaja] = useState(false);
  const [confirmVaciar, setConfirmVaciar] = useState(false);
  const [escaneando, setEscaneando] = useState(false);
  const mostrarCamara = useMemo(() => {
    try {
      return escanerDisponible() || window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }, []);
  const enviandoRef = useRef(false);
  const buscadorRef = useRef<HTMLInputElement>(null);

  // Persistencia local del carrito (sobrevive recargas / cortes de red)
  useEffect(() => {
    try {
      localStorage.setItem(claveStorage, JSON.stringify(carrito));
    } catch {
      /* almacenamiento no disponible */
    }
  }, [carrito, claveStorage]);

  // Líneas resueltas con datos en vivo del catálogo (precio y stock actualizados)
  const { lineas, idxCalc } = useMemo(() => {
    const ls: LineaCarrito[] = [];
    const mapa: number[] = [];
    carrito.lineas.forEach((l, i) => {
      const item = itemsPorId.get(l.itemId);
      if (item) {
        mapa[i] = ls.length;
        ls.push({ item, cantidad: l.cantidad, descuento: l.descuento });
      } else {
        mapa[i] = -1;
      }
    });
    return { lineas: ls, idxCalc: mapa };
  }, [carrito.lineas, itemsPorId]);
  const lineasHuerfanas = !cargandoItems && carrito.lineas.length !== lineas.length;

  const totales = useMemo(() => calcularTotales(lineas, carrito.cargos), [lineas, carrito.cargos]);

  const cantidadEnCarrito = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of carrito.lineas) m.set(l.itemId, (m.get(l.itemId) ?? 0) + l.cantidad);
    return m;
  }, [carrito.lineas]);

  const problemasStock = useMemo(
    () =>
      lineas
        .filter((l) => l.item.tipo === 'producto' && l.item.controla_stock)
        .filter((l, idx, arr) => arr.findIndex((x) => x.item.id === l.item.id) === idx)
        .filter((l) => (cantidadEnCarrito.get(l.item.id) ?? 0) > num(l.item.stock_actual))
        .map((l) => `"${l.item.nombre}": disponible ${qty(l.item.stock_actual)}, en carrito ${qty(cantidadEnCarrito.get(l.item.id))}`),
    [lineas, cantidadEnCarrito],
  );
  const inactivos = lineas.filter((l) => !l.item.activo).map((l) => l.item.nombre);

  // ---------------- Búsqueda ----------------
  const resultados = useMemo(() => {
    const s = normalizar(q.trim());
    const base = items.filter((i) => i.activo && (tipo === 'todos' || i.tipo === tipo));
    if (!s) return base.slice(0, 60);
    const palabras = s.split(/\s+/);
    return base
      .filter((i) => {
        const texto = normalizar(`${i.nombre} ${i.codigo_sku ?? ''} ${i.codigo_barras ?? ''} ${i.descripcion ?? ''}`);
        return palabras.every((p) => texto.includes(p));
      })
      .slice(0, 60);
  }, [items, q, tipo]);

  const agregar = useCallback(
    (item: Item, cantidad = 1) => {
      if (!item.activo) {
        toast.error(`"${item.nombre}" está inactivo.`);
        return;
      }
      const yaEn = cantidadEnCarrito.get(item.id) ?? 0;
      if (item.tipo === 'producto' && item.controla_stock && yaEn + cantidad > num(item.stock_actual)) {
        toast.error(`Stock insuficiente para "${item.nombre}" (disponible ${qty(item.stock_actual)}).`);
        return;
      }
      setCarrito((c) => {
        const i = c.lineas.findIndex((l) => l.itemId === item.id);
        if (i >= 0) {
          const ls = [...c.lineas];
          ls[i] = { ...ls[i], cantidad: r3(ls[i].cantidad + cantidad) };
          return { ...c, lineas: ls };
        }
        return { ...c, lineas: [...c.lineas, { itemId: item.id, cantidad, descuento: 0 }] };
      });
    },
    [cantidadEnCarrito, toast],
  );

  /** Enter en el buscador: coincidencia exacta por código de barras / SKU (lectores de código) */
  const alEnter = () => {
    const s = q.trim().toLowerCase();
    if (!s) return;
    const exacto = items.find((i) => i.activo && (i.codigo_barras?.toLowerCase() === s || i.codigo_sku?.toLowerCase() === s));
    if (exacto) {
      agregar(exacto);
      setQ('');
      return;
    }
    if (resultados.length === 1) {
      agregar(resultados[0]);
      setQ('');
      return;
    }
    toast.info(resultados.length ? 'Varios resultados: elige uno de la lista.' : 'No se encontró ningún artículo con ese código.');
  };

  /** Código leído con la cámara: busca por código de barras o SKU y lo agrega al carrito. */
  const agregarPorCodigo = (codigo: string): RespuestaEscaneo => {
    const c = codigo.trim().toLowerCase();
    const item = items.find((i) => i.codigo_barras?.toLowerCase() === c || i.codigo_sku?.toLowerCase() === c);
    if (!item) return { ok: false, texto: `No hay ningún artículo con el código ${codigo}.` };
    if (!item.activo) return { ok: false, texto: `"${item.nombre}" está inactivo.` };
    const yaEn = cantidadEnCarrito.get(item.id) ?? 0;
    if (item.tipo === 'producto' && item.controla_stock && yaEn + 1 > num(item.stock_actual)) {
      return { ok: false, texto: `Sin stock suficiente de "${item.nombre}" (disponible ${qty(item.stock_actual)}).` };
    }
    agregar(item);
    return { ok: true, texto: `${item.nombre} agregado · ${qty(yaEn + 1)} en el carrito` };
  };

  const setLinea = (idx: number, cambios: Partial<LineaGuardada>) =>
    setCarrito((c) => ({ ...c, lineas: c.lineas.map((l, i) => (i === idx ? { ...l, ...cambios } : l)) }));
  const quitarLinea = (idx: number) => setCarrito((c) => ({ ...c, lineas: c.lineas.filter((_, i) => i !== idx) }));
  const setCargos = (cambios: Partial<Cargos>) => setCarrito((c) => ({ ...c, cargos: { ...c.cargos, ...cambios } }));
  const vaciar = () => {
    setCarrito(VACIO);
    setConfirmVaciar(false);
  };

  // ---------------- Cobro ----------------
  const bloqueoCobro: string | null = !cajaAbierta
    ? 'La caja está cerrada. Ábrela para poder facturar.'
    : !enLinea
      ? 'Sin conexión: no se puede facturar hasta recuperar internet.'
      : lineas.length === 0
        ? null
        : lineasHuerfanas
          ? 'Hay artículos en el carrito que ya no existen. Quítalos para continuar.'
          : inactivos.length
            ? `Hay artículos inactivos en el carrito: ${inactivos.join(', ')}.`
            : problemasStock.length
              ? 'Hay artículos sin stock suficiente.'
              : totales.errores[0] ?? null;

  const iniciarCobro = () => {
    if (bloqueoCobro || lineas.length === 0) {
      if (bloqueoCobro) toast.error(bloqueoCobro);
      return;
    }
    // La clave de idempotencia se fija al iniciar el primer intento de cobro
    if (!carrito.clave) setCarrito((c) => ({ ...c, clave: nuevoId() }));
    setCobrando(true);
  };

  const confirmarCobro = async (pagos: PagoEntrada[]) => {
    if (enviandoRef.current) return; // evita doble clic
    enviandoRef.current = true;
    setProcesando(true);
    const clave = carrito.clave ?? nuevoId();
    if (!carrito.clave) setCarrito((c) => ({ ...c, clave }));
    try {
      const factura = await crearFactura({
        items: carrito.lineas
          .filter((l) => itemsPorId.has(l.itemId))
          .map((l) => ({ item_id: l.itemId, cantidad: l.cantidad, descuento_linea: l.descuento })),
        pagos: pagos.map((p) => ({ metodo: p.metodo, monto_recibido: p.monto, referencia: p.referencia.trim() || null })),
        cliente_id: carrito.cliente?.id ?? null,
        cliente_nombre: carrito.cliente ? null : CLIENTE_CONTADO,
        descuento_general: carrito.cargos.descuentoGeneral,
        cargo_flete: carrito.cargos.flete,
        cargo_servicio: carrito.cargos.servicio,
        otros_cargos_label: carrito.cargos.otrosLabel.trim() || null,
        otros_cargos_monto: carrito.cargos.otrosMonto,
        notas: carrito.notas.trim() || null,
        clave_idempotencia: clave,
      });
      // Venta confirmada: limpiar carrito y mostrar resultado
      setCarrito(VACIO);
      setCobrando(false);
      setCarritoMovil(false);
      let completa: FacturaCompleta;
      try {
        completa = await cargarFacturaCompleta(factura.id);
        completa.factura.reintento = factura.reintento;
      } catch {
        completa = { factura, detalles: [], pagos: [] };
      }
      setExito(completa);
      if (realtime !== 'conectado') void recargarItems();
    } catch (e) {
      if (esErrorDeRed(e)) {
        toast.error('No se pudo confirmar el cobro por un problema de conexión. Puedes reintentar: la factura no se duplicará.');
      } else {
        toast.error(e);
        void recargarItems();
      }
    } finally {
      setProcesando(false);
      enviandoRef.current = false;
    }
  };

  const puedeAbrirCaja = perfil.rol === 'admin' || perfil.rol === 'cajero';

  // ---------------- Render ----------------
  const panelCarrito = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <button
          onClick={() => setSelCliente(true)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200 hover:ring-brand-300"
        >
          <FiUser className="shrink-0 text-slate-500" />
          <span className="min-w-0">
            <span className="block text-[11px] uppercase text-slate-500">Cliente</span>
            <span className="block truncate text-sm font-medium text-slate-800">{carrito.cliente?.nombre ?? CLIENTE_CONTADO}</span>
          </span>
        </button>
        {carrito.cliente && (
          <BotonIcono etiqueta="Quitar cliente" onClick={() => setCarrito((c) => ({ ...c, cliente: null }))}>
            <FiX />
          </BotonIcono>
        )}
        {carrito.lineas.length > 0 && (
          <BotonIcono etiqueta="Vaciar carrito" onClick={() => setConfirmVaciar(true)} className="text-red-600 hover:bg-red-50">
            <FiTrash2 />
          </BotonIcono>
        )}
      </div>

      <div className="scroll-fino flex-1 overflow-y-auto px-4 py-3">
        {!cajaAbierta && !cargandoCaja && (
          <div className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
            <p className="flex items-center gap-2 font-medium">
              <FiAlertTriangle /> La caja está cerrada
            </p>
            <p className="mt-1 text-xs">Para facturar debes abrir la caja con el fondo inicial.</p>
            {puedeAbrirCaja && (
              <Boton tamano="sm" className="mt-2" icono={<FiUnlock />} onClick={() => setAbrirCaja(true)}>
                Abrir caja
              </Boton>
            )}
          </div>
        )}

        {carrito.lineas.length === 0 ? (
          <Vacio icono={<FiShoppingCart />} titulo="Carrito vacío" texto="Busca o escanea un artículo para agregarlo." />
        ) : (
          <ul className="space-y-2">
            {carrito.lineas.map((l, idx) => {
              const item = itemsPorId.get(l.itemId);
              const calc = idxCalc[idx] >= 0 ? totales.lineas[idxCalc[idx]] : undefined;
              if (!item) {
                return (
                  <li key={`${l.itemId}-${idx}`} className="flex items-center justify-between rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200">
                    Artículo eliminado del catálogo
                    <Boton tamano="sm" variante="secundario" onClick={() => quitarLinea(idx)}>
                      Quitar
                    </Boton>
                  </li>
                );
              }
              const excede = item.tipo === 'producto' && item.controla_stock && (cantidadEnCarrito.get(item.id) ?? 0) > num(item.stock_actual);
              return (
                <li key={`${l.itemId}-${idx}`} className={cx('rounded-xl p-3 ring-1', excede ? 'bg-red-50 ring-red-200' : 'bg-white ring-slate-200')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">{item.nombre}</div>
                      <div className="text-xs text-slate-500">
                        {money(item.precio_venta, sim)} c/u
                        {num(item.impuesto_porcentaje) > 0 && ` + ${qty(item.impuesto_porcentaje)}% imp.`}
                        {item.controla_stock && item.tipo === 'producto' && (
                          <span className={excede ? 'font-semibold text-red-700' : ''}> · stock {qty(item.stock_actual)}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right text-sm font-semibold tabular-nums text-slate-900">{money(calc?.total ?? 0, sim)}</div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex items-center rounded-xl ring-1 ring-slate-300">
                      <BotonIcono
                        etiqueta="Restar"
                        onClick={() => (l.cantidad <= 1 ? quitarLinea(idx) : setLinea(idx, { cantidad: r3(l.cantidad - 1) }))}
                      >
                        <FiMinus />
                      </BotonIcono>
                      <EntradaNumero
                        className="w-16 [&_input]:h-9 [&_input]:border-0 [&_input]:px-1 [&_input]:text-center [&_input]:focus:ring-0"
                        valor={l.cantidad}
                        decimales={3}
                        min={0}
                        ariaLabel="Cantidad"
                        onCambio={(v) => setLinea(idx, { cantidad: v })}
                      />
                      <BotonIcono etiqueta="Sumar" onClick={() => setLinea(idx, { cantidad: r3(l.cantidad + 1) })}>
                        <FiPlus />
                      </BotonIcono>
                    </div>
                    <EntradaNumero
                      className="flex-1"
                      valor={l.descuento}
                      min={0}
                      prefijo="-"
                      placeholder="Desc."
                      ariaLabel="Descuento de línea"
                      onCambio={(v) => setLinea(idx, { descuento: v })}
                    />
                    <BotonIcono etiqueta="Quitar" onClick={() => quitarLinea(idx)} className="text-slate-400 hover:text-red-600">
                      <FiTrash2 />
                    </BotonIcono>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {carrito.lineas.length > 0 && <AjustesVenta cargos={carrito.cargos} notas={carrito.notas} sim={sim} onCargos={setCargos} onNotas={(n) => setCarrito((c) => ({ ...c, notas: n }))} />}
      </div>

      <div className="border-t border-slate-200 bg-slate-50 px-4 py-3">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>Subtotal</dt>
            <dd className="tabular-nums">{money(totales.subtotal, sim)}</dd>
          </div>
          {totales.descuentoTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <dt>Descuentos</dt>
              <dd className="tabular-nums">-{money(totales.descuentoTotal, sim)}</dd>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <dt>Impuestos</dt>
            <dd className="tabular-nums">{money(totales.impuestosTotal, sim)}</dd>
          </div>
          {totales.cargosTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <dt>Cargos adicionales</dt>
              <dd className="tabular-nums">{money(totales.cargosTotal, sim)}</dd>
            </div>
          )}
          <div className="flex justify-between pt-1 text-lg font-bold text-slate-900">
            <dt>Total</dt>
            <dd className="tabular-nums">{money(totales.totalFinal, sim)}</dd>
          </div>
        </dl>
        {(problemasStock.length > 0 || (bloqueoCobro && lineas.length > 0)) && (
          <div className="mt-2 space-y-1 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
            {bloqueoCobro && <p>{bloqueoCobro}</p>}
            {problemasStock.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        )}
        <Boton
          variante="exito"
          tamano="lg"
          bloque
          className="mt-3"
          disabled={lineas.length === 0 || !!bloqueoCobro || procesando}
          cargando={procesando}
          onClick={iniciarCobro}
        >
          {procesando ? 'Procesando cobro…' : `Cobrar ${money(totales.totalFinal, sim)}`}
        </Boton>
      </div>
    </div>
  );

  return (
    <div className="lg:grid lg:h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
      {/* Catálogo */}
      <div className="flex min-h-0 flex-col">
        <div className="sticky top-14 z-10 -mx-3 space-y-2 bg-slate-50/95 px-3 pb-3 pt-1 backdrop-blur sm:-mx-5 sm:px-5 md:top-0 lg:static lg:mx-0 lg:bg-transparent lg:px-0">
          <div className="flex gap-2">
            <Buscador
              className="min-w-0 flex-1"
              inputRef={buscadorRef}
              valor={q}
              onCambio={setQ}
              onEnter={alEnter}
              autoFocus={typeof window !== 'undefined' && window.innerWidth >= 1024}
              placeholder="Buscar por nombre, SKU o escanear código de barras…"
            />
            {mostrarCamara && (
              <button
                type="button"
                onClick={() => setEscaneando(true)}
                aria-label="Escanear con la cámara"
                title="Escanear con la cámara"
                className="flex h-11 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-xl text-white shadow-sm active:bg-brand-800"
              >
                <FiCamera />
              </button>
            )}
          </div>
          <Pestanas
            valor={tipo}
            onCambio={setTipo}
            opciones={[
              { valor: 'todos', etiqueta: 'Todos' },
              { valor: 'producto', etiqueta: 'Productos' },
              { valor: 'servicio', etiqueta: 'Servicios' },
            ]}
          />
        </div>

        <div className="scroll-fino min-h-0 flex-1 pb-20 lg:overflow-y-auto lg:pb-0 lg:pr-1">
          {cargandoItems ? (
            <Cargando texto="Cargando catálogo…" />
          ) : resultados.length === 0 ? (
            <Vacio titulo={q ? 'Sin resultados' : 'No hay artículos'} texto={q ? 'Prueba con otro nombre o código.' : 'Agrega productos o servicios en Inventario.'} />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {resultados.map((i) => {
                const enCarrito = cantidadEnCarrito.get(i.id) ?? 0;
                const controla = i.tipo === 'producto' && i.controla_stock;
                const agotado = controla && num(i.stock_actual) - enCarrito <= 0;
                const bajo = controla && num(i.stock_actual) <= num(i.stock_minimo);
                return (
                  <button
                    key={i.id}
                    disabled={agotado}
                    onClick={() => agregar(i)}
                    className={cx(
                      'relative flex min-h-28 flex-col justify-between rounded-2xl bg-white p-3 text-left shadow-sm ring-1 transition active:scale-[0.98]',
                      agotado ? 'cursor-not-allowed opacity-50 ring-slate-200' : 'ring-slate-200 hover:ring-brand-400',
                      enCarrito > 0 && 'ring-2 ring-brand-500',
                    )}
                  >
                    {enCarrito > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white">
                        {qty(enCarrito)}
                      </span>
                    )}
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        {i.tipo === 'servicio' ? <FiTool /> : <FiPackage />}
                        <span className="truncate">{i.codigo_sku || i.codigo_barras || (i.tipo === 'servicio' ? 'Servicio' : 'Producto')}</span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-sm font-medium leading-tight text-slate-900">{i.nombre}</div>
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-1">
                      <span className="text-sm font-bold tabular-nums text-brand-700">{money(i.precio_venta, sim)}</span>
                      {controla && (
                        <Insignia color={agotado ? 'rojo' : bajo ? 'ambar' : 'gris'} className="text-[10px]">
                          {agotado ? 'Agotado' : qty(i.stock_actual)}
                        </Insignia>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Carrito (escritorio) */}
      <aside className="hidden min-h-0 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 lg:block">{panelCarrito}</aside>

      {/* Barra de carrito (celular/tablet) */}
      <div className="fixed inset-x-0 bottom-[calc(3.6rem+env(safe-area-inset-bottom))] z-30 px-3 pb-2 md:bottom-0 md:left-20 md:pb-4 lg:hidden">
        <button
          onClick={() => setCarritoMovil(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-brand-700 px-4 py-3 text-white shadow-lg active:bg-brand-800"
        >
          <span className="flex items-center gap-2 font-medium">
            <FiShoppingCart />
            {carrito.lineas.length} {carrito.lineas.length === 1 ? 'artículo' : 'artículos'}
          </span>
          <span className="flex items-center gap-2 text-lg font-bold tabular-nums">
            {money(totales.totalFinal, sim)} <FiChevronUp />
          </span>
        </button>
      </div>

      <Modal abierto={carritoMovil} onCerrar={() => setCarritoMovil(false)} titulo="Carrito" tamano="lg">
        <div className="-mx-4 -my-4 h-[78dvh] sm:-mx-5">{panelCarrito}</div>
      </Modal>

      <SelectorCliente
        abierto={selCliente}
        onCerrar={() => setSelCliente(false)}
        onElegir={(c) => {
          setCarrito((s) => ({ ...s, cliente: c }));
          setSelCliente(false);
        }}
      />
      <ModalCobro
        abierto={cobrando}
        total={totales.totalFinal}
        simbolo={sim}
        procesando={procesando}
        tieneCliente={!!carrito.cliente}
        onCerrar={() => !procesando && setCobrando(false)}
        onConfirmar={(p) => void confirmarCobro(p)}
      />
      <VentaExitosa
        data={exito}
        onNuevaVenta={() => {
          setExito(null);
          setTimeout(() => buscadorRef.current?.focus(), 50);
        }}
      />
      <ModalAbrirCaja abierto={abrirCaja} onCerrar={() => setAbrirCaja(false)} />
      <EscanerCodigo abierto={escaneando} onCerrar={() => setEscaneando(false)} onCodigo={agregarPorCodigo} titulo="Escanear productos" />
      <Confirmar
        abierto={confirmVaciar}
        titulo="Vaciar carrito"
        mensaje="Se quitarán todos los artículos, el cliente y los cargos de esta venta."
        textoConfirmar="Vaciar"
        peligro
        onCancelar={() => setConfirmVaciar(false)}
        onConfirmar={vaciar}
      />
    </div>
  );
}

function AjustesVenta({
  cargos,
  notas,
  sim,
  onCargos,
  onNotas,
}: {
  cargos: Cargos;
  notas: string;
  sim: string;
  onCargos: (c: Partial<Cargos>) => void;
  onNotas: (n: string) => void;
}) {
  const conValores = cargos.descuentoGeneral > 0 || cargos.flete > 0 || cargos.servicio > 0 || cargos.otrosMonto > 0 || !!notas;
  const [abierto, setAbierto] = useState(conValores);
  return (
    <div className="mt-3 rounded-xl ring-1 ring-slate-200">
      <button className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-medium text-slate-700" onClick={() => setAbierto((a) => !a)}>
        <span>Descuento general, cargos y notas {conValores && <Insignia color="marca" className="ml-1">con valores</Insignia>}</span>
        {abierto ? <FiChevronUp /> : <FiChevronDown />}
      </button>
      {abierto && (
        <div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-3">
          <Campo etiqueta="Descuento general">
            <EntradaNumero valor={cargos.descuentoGeneral} min={0} prefijo={sim} onCambio={(v) => onCargos({ descuentoGeneral: v })} />
          </Campo>
          <Campo etiqueta="Flete">
            <EntradaNumero valor={cargos.flete} min={0} prefijo={sim} onCambio={(v) => onCargos({ flete: v })} />
          </Campo>
          <Campo etiqueta="Cargo por servicio">
            <EntradaNumero valor={cargos.servicio} min={0} prefijo={sim} onCambio={(v) => onCargos({ servicio: v })} />
          </Campo>
          <Campo etiqueta="Otros cargos">
            <EntradaNumero valor={cargos.otrosMonto} min={0} prefijo={sim} onCambio={(v) => onCargos({ otrosMonto: v })} />
          </Campo>
          {cargos.otrosMonto > 0 && (
            <Campo etiqueta="Concepto de otros cargos" className="col-span-2">
              <Entrada value={cargos.otrosLabel} maxLength={60} placeholder="Ej. Empaque especial" onChange={(e) => onCargos({ otrosLabel: e.target.value })} />
            </Campo>
          )}
          <Campo etiqueta="Notas de la factura" className="col-span-2">
            <AreaTexto value={notas} maxLength={500} onChange={(e) => onNotas(e.target.value)} />
          </Campo>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Escáner de códigos de barras con la cámara (Chrome en Android, BarcodeDetector)
// ============================================================================
// Tipos mínimos de la API BarcodeDetector (no incluida en las definiciones de TypeScript)
interface CodigoDetectado {
  rawValue: string;
  format: string;
}
interface DetectorCodigos {
  detect(fuente: HTMLVideoElement): Promise<CodigoDetectado[]>;
}
interface ConstructorDetector {
  new (opciones?: { formats: string[] }): DetectorCodigos;
  getSupportedFormats?: () => Promise<string[]>;
}

const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'];

function constructorDetector(): ConstructorDetector | null {
  const w = window as unknown as { BarcodeDetector?: ConstructorDetector };
  return w.BarcodeDetector ?? null;
}

/** true si este navegador puede escanear con la cámara. */
function escanerDisponible(): boolean {
  return typeof window !== 'undefined' && !!constructorDetector() && !!navigator.mediaDevices?.getUserMedia;
}

interface RespuestaEscaneo {
  ok: boolean;
  texto: string;
}

let audioCtx: AudioContext | null = null;
function pitido(ok: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    const osc = audioCtx.createOscillator();
    const gan = audioCtx.createGain();
    osc.frequency.value = ok ? 1250 : 300;
    gan.gain.value = 0.08;
    osc.connect(gan).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + (ok ? 0.09 : 0.25));
  } catch {
    /* sin audio */
  }
}

function EscanerCodigo({
  abierto,
  onCerrar,
  onCodigo,
  modo = 'continuo',
  titulo = 'Escanear código de barras',
}: {
  abierto: boolean;
  onCerrar: () => void;
  /** Devuelve el resultado a mostrar (ej. "Martillo agregado"). */
  onCodigo: (codigo: string) => RespuestaEscaneo | void;
  modo?: 'continuo' | 'unico';
  titulo?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onCodigoRef = useRef(onCodigo);
  onCodigoRef.current = onCodigo;
  const ultimo = useRef<{ codigo: string; t: number }>({ codigo: '', t: 0 });

  const [error, setError] = useState<string | null>(null);
  const [iniciando, setIniciando] = useState(true);
  const [linterna, setLinterna] = useState<boolean | null>(null); // null = no disponible
  const [aviso, setAviso] = useState<RespuestaEscaneo | null>(null);
  const [conteo, setConteo] = useState(0);

  useEffect(() => {
    if (!abierto) return;
    let activo = true;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    setError(null);
    setAviso(null);
    setConteo(0);
    setIniciando(true);
    setLinterna(null);
    ultimo.current = { codigo: '', t: 0 };

    const Detector = constructorDetector();
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no tiene lector de códigos integrado. Usa Google Chrome en un teléfono Android.');
      setIniciando(false);
      return;
    }

    void (async () => {
      try {
        let formatos = FORMATOS;
        if (Detector.getSupportedFormats) {
          const soportados = await Detector.getSupportedFormats();
          formatos = FORMATOS.filter((f) => soportados.includes(f));
          if (!formatos.length) throw new Error('El lector del teléfono no soporta códigos de barras de productos.');
        }
        const detector = new Detector({ formats: formatos });
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!activo) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setIniciando(false);

        const pista = stream.getVideoTracks()[0];
        const capacidades = (pista.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (capacidades.torch) setLinterna(false);

        const ciclo = async () => {
          if (!activo) return;
          try {
            if (video.readyState >= 2) {
              const codigos = await detector.detect(video);
              const valor = codigos[0]?.rawValue?.trim();
              const ahora = Date.now();
              // Ignora el mismo código durante 1,5 s para no agregarlo dos veces sin querer
              if (valor && (valor !== ultimo.current.codigo || ahora - ultimo.current.t > 1500)) {
                ultimo.current = { codigo: valor, t: ahora };
                const r = onCodigoRef.current(valor) ?? { ok: true, texto: `Código leído: ${valor}` };
                navigator.vibrate?.(r.ok ? 80 : [60, 60, 60]);
                pitido(r.ok);
                setAviso(r);
                if (r.ok) setConteo((c) => c + 1);
                if (modo === 'unico' && r.ok) return; // el formulario cierra el escáner
              }
            }
          } catch {
            /* fotograma no legible: seguir intentando */
          }
          temporizador = setTimeout(() => void ciclo(), 120);
        };
        void ciclo();
      } catch (e) {
        const nombre = (e as { name?: string })?.name;
        setError(
          nombre === 'NotAllowedError'
            ? 'No se dio permiso para usar la cámara. Toca el candado junto a la dirección del sitio → Permisos → Cámara → Permitir, y vuelve a intentarlo.'
            : nombre === 'NotFoundError' || nombre === 'OverconstrainedError'
              ? 'No se encontró una cámara en este dispositivo.'
              : nombre === 'NotReadableError' || nombre === 'AbortError'
                ? 'La cámara está siendo usada por otra aplicación. Ciérrala e inténtalo de nuevo.'
                : nombre === 'NotSupportedError' || nombre === 'SecurityError'
                  ? 'El navegador no permite usar la cámara aquí. Abre el sistema desde su dirección https (tu sitio de Netlify) en Google Chrome.'
                  : `No se pudo iniciar la cámara${e instanceof Error && e.message ? ` (${e.message})` : ''}. Cierra y vuelve a intentarlo.`,
        );
        setIniciando(false);
      }
    })();

    return () => {
      activo = false;
      if (temporizador) clearTimeout(temporizador);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [abierto, modo]);

  const alternarLinterna = async () => {
    const pista = streamRef.current?.getVideoTracks()[0];
    if (!pista || linterna === null) return;
    try {
      await pista.applyConstraints({ advanced: [{ torch: !linterna } as MediaTrackConstraintSet] });
      setLinterna(!linterna);
    } catch {
      setLinterna(null);
    }
  };

  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo={titulo}
      tamano="md"
      pie={
        <Boton onClick={onCerrar} bloque>
          {modo === 'continuo' && conteo > 0 ? `Listo (${conteo} escaneado${conteo === 1 ? '' : 's'})` : 'Cerrar'}
        </Boton>
      }
    >
      {error ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <FiAlertTriangle className="text-4xl text-amber-500" />
          <p className="text-sm text-slate-700">{error}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: '4 / 3' }}>
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" aria-label="Vista de la cámara" />
            {/* Guía de encuadre */}
            <div className="pointer-events-none absolute inset-x-[10%] top-1/2 h-[38%] -translate-y-1/2 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
              <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-red-500/80" />
            </div>
            {iniciando && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white">
                <FiCamera className="animate-pulse" /> Iniciando cámara…
              </div>
            )}
            {linterna !== null && (
              <BotonIcono
                etiqueta={linterna ? 'Apagar linterna' : 'Encender linterna'}
                onClick={() => void alternarLinterna()}
                className="absolute right-2 top-2 bg-black/50 text-white hover:bg-black/70"
              >
                {linterna ? <FiZapOff /> : <FiZap />}
              </BotonIcono>
            )}
          </div>
          <p className="text-center text-xs text-slate-500">Centra el código dentro del recuadro, a unos 10–20 cm de la cámara.</p>
          {aviso && (
            <div
              role="status"
              className={cx(
                'flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ring-1',
                aviso.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-800 ring-red-200',
              )}
            >
              {aviso.ok ? <FiCheckCircle className="shrink-0" /> : <FiAlertTriangle className="shrink-0" />}
              <span>{aviso.texto}</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
