/**
 * Importación masiva de productos y servicios.
 * - Pegar celdas copiadas de Excel / Google Sheets, o subir un archivo CSV.
 * - Vista previa con validación por fila antes de guardar.
 * - Si el SKU ya existe: se puede actualizar el artículo y sumar el stock como entrada por compra (Kardex).
 * No requiere cambios en la base de datos: usa las mismas reglas de seguridad (RLS) del inventario.
 */
import { useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheckCircle, FiDownload, FiUpload } from 'react-icons/fi';
import { useEmpresa } from '../../context/AuthContext';
import { useDatos } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { registrarMovimiento } from '../../lib/api';
import { check, mensajeError } from '../../lib/errors';
import { exportarCSV, exportarExcel } from '../../lib/export';
import { money, qty } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import type { Item, TipoItem } from '../../lib/types';
import { Modal } from '../Modal';
import { AreaTexto, Boton, Insignia, Interruptor, cx } from '../ui';

// ---------------------------------------------------------------------------
// Columnas aceptadas (encabezados flexibles, sin importar mayúsculas ni tildes)
// ---------------------------------------------------------------------------
type Campo = 'nombre' | 'tipo' | 'sku' | 'barras' | 'precio' | 'costo' | 'impuesto' | 'stock' | 'minimo' | 'controla' | 'descripcion' | 'activo';

const ALIAS: Record<Campo, string[]> = {
  nombre: ['nombre', 'producto', 'articulo', 'descripcion corta', 'item'],
  tipo: ['tipo'],
  sku: ['sku', 'codigo', 'codigo sku', 'codigo_sku', 'cod', 'referencia'],
  barras: ['codigo barras', 'codigo de barras', 'codigo_barras', 'barras', 'ean', 'upc'],
  precio: ['precio', 'precio venta', 'precio de venta', 'precio_venta', 'pvp'],
  costo: ['costo', 'costo unitario', 'costo_unitario', 'precio costo', 'precio de costo'],
  impuesto: ['impuesto', 'impuesto %', 'impuesto_pct', 'impuesto pct', 'iva', 'iva %', '% impuesto'],
  stock: ['stock', 'stock inicial', 'stock_inicial', 'cantidad', 'existencia', 'existencias', 'inventario'],
  minimo: ['stock minimo', 'stock_minimo', 'minimo', 'min'],
  controla: ['controla stock', 'controla_stock', 'control de stock', 'controla inventario'],
  descripcion: ['descripcion', 'detalle', 'notas'],
  activo: ['activo', 'estado'],
};

const PLANTILLA_ENC = ['nombre', 'tipo', 'sku', 'codigo_barras', 'precio_venta', 'costo_unitario', 'impuesto_pct', 'stock_inicial', 'stock_minimo', 'controla_stock', 'descripcion'];
const PLANTILLA_EJ: (string | number)[][] = [
  ['Martillo de uña 16 oz', 'producto', 'P-001', '7440001000011', 4500, 2700, 13, 25, 5, 'si', 'Mango de fibra'],
  ['Tornillo 1" (unidad)', 'producto', 'P-002', '', 35, 12, 13, 500, 100, 'si', ''],
  ['Instalación eléctrica (hora)', 'servicio', 'S-001', '', 15000, 0, 0, '', '', 'no', ''],
];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function campoDe(encabezado: string): Campo | null {
  const h = norm(encabezado);
  for (const [campo, lista] of Object.entries(ALIAS) as [Campo, string[]][]) {
    if (lista.some((a) => norm(a) === h)) return campo;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Lectura de texto tabular (TSV pegado de Excel o CSV con , o ;)
// ---------------------------------------------------------------------------
function detectarSeparador(texto: string): string {
  const primera = texto.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const cuenta = (c: string) => primera.split(c).length - 1;
  if (cuenta('\t') > 0) return '\t';
  return cuenta(';') > cuenta(',') ? ';' : ',';
}

function parsearTabla(texto: string): string[][] {
  const sep = detectarSeparador(texto);
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (comillas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          celda += '"';
          i++;
        } else comillas = false;
      } else celda += ch;
    } else if (ch === '"' && celda === '') {
      comillas = true;
    } else if (ch === sep) {
      fila.push(celda);
      celda = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = '';
    } else celda += ch;
  }
  if (celda !== '' || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas.map((f) => f.map((c) => c.trim())).filter((f) => f.some((c) => c !== ''));
}

/** Convierte "₡1 234,50", "1,234.50", "1.234,50", "13%" → número. null si está vacío; NaN si es inválido. */
function numero(v: string | undefined): number | null {
  if (v === undefined) return null;
  let s = v.replace(/[₡$¢€%\s  ]/g, '').replace(/^(CRC|USD|US)/i, '');
  if (!s) return null;
  if (!/^-?[\d.,]+$/.test(s)) return NaN; // texto que no es un número
  const ultPunto = s.lastIndexOf('.');
  const ultComa = s.lastIndexOf(',');
  if (ultPunto >= 0 && ultComa >= 0) {
    // el último separador es el decimal
    if (ultComa > ultPunto) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (ultComa >= 0) {
    // solo comas: "1,234,567" miles; "12,5" decimal
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    s = s.replace(/\./g, ''); // "1.234.567" miles
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function booleano(v: string | undefined, porDefecto: boolean): boolean {
  if (v === undefined || v.trim() === '') return porDefecto;
  const s = norm(v);
  if (['si', 's', 'yes', 'y', 'true', '1', 'x', 'activo'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'inactivo'].includes(s)) return false;
  return porDefecto;
}

// ---------------------------------------------------------------------------
interface FilaImport {
  linea: number;
  accion: 'crear' | 'actualizar' | 'error';
  errores: string[];
  existente: Item | null;
  datos: {
    nombre: string;
    tipo: TipoItem;
    codigo_sku: string | null;
    codigo_barras: string | null;
    precio_venta: number;
    costo_unitario: number;
    impuesto_porcentaje: number;
    controla_stock: boolean;
    stock: number;
    stock_minimo: number;
    descripcion: string | null;
    activo: boolean;
  };
  columnasPresentes: Set<Campo>;
}

interface Resultado {
  creados: number;
  actualizados: number;
  stockSumado: number;
  fallidos: { linea: number; nombre: string; error: string }[];
}

export function ModalImportarItems({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const { empresa } = useEmpresa();
  const { items, recargarItems } = useDatos();
  const toast = useToast();
  const sim = empresa.moneda_simbolo;
  const archivoRef = useRef<HTMLInputElement>(null);

  const [texto, setTexto] = useState('');
  const [actualizarExistentes, setActualizarExistentes] = useState(true);
  const [sumarStock, setSumarStock] = useState(false);
  const [importando, setImportando] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const cerrar = () => {
    if (importando) return;
    setTexto('');
    setResultado(null);
    setProgreso(0);
    onCerrar();
  };

  // -------------------- Análisis y validación --------------------
  const analisis = useMemo(() => {
    const tabla = parsearTabla(texto);
    if (tabla.length === 0) return { filas: [] as FilaImport[], errorGeneral: null as string | null, columnas: [] as Campo[], ignoradas: [] as string[] };
    const encabezados = tabla[0];
    const mapa = encabezados.map(campoDe);
    const columnas = mapa.filter((c): c is Campo => c !== null);
    const ignoradas = encabezados.filter((_, i) => mapa[i] === null && encabezados[i] !== '');
    if (!columnas.includes('nombre')) {
      return {
        filas: [],
        columnas,
        ignoradas,
        errorGeneral: 'La primera fila debe tener los encabezados y al menos la columna "nombre" (y normalmente "precio_venta"). Descarga la plantilla para ver el formato.',
      };
    }

    const porSku = new Map(items.filter((i) => i.codigo_sku).map((i) => [i.codigo_sku!.toLowerCase(), i]));
    const porBarras = new Map(items.filter((i) => i.codigo_barras).map((i) => [i.codigo_barras!, i]));
    const skusArchivo = new Map<string, number>();
    const barrasArchivo = new Map<string, number>();
    const impDefecto = Number(empresa.impuesto_defecto_pct) || 0;

    const filas: FilaImport[] = tabla.slice(1).map((celdas, idx) => {
      const linea = idx + 2;
      const val: Partial<Record<Campo, string>> = {};
      mapa.forEach((c, i) => {
        if (c && val[c] === undefined) val[c] = celdas[i] ?? '';
      });
      const errores: string[] = [];
      const presentes = new Set<Campo>(columnas.filter((c) => (val[c] ?? '').trim() !== ''));

      const nombre = (val.nombre ?? '').trim();
      if (!nombre) errores.push('Falta el nombre');
      if (nombre.length > 150) errores.push('Nombre de más de 150 caracteres');

      const tipoTxt = norm(val.tipo ?? '');
      let tipo: TipoItem = 'producto';
      if (tipoTxt.startsWith('serv')) tipo = 'servicio';
      else if (tipoTxt && !tipoTxt.startsWith('prod')) errores.push(`Tipo "${val.tipo}" no válido (usa producto o servicio)`);

      const n = (campo: Campo, etiqueta: string, porDefecto: number, max?: number) => {
        const v = numero(val[campo]);
        if (v === null) return porDefecto;
        if (Number.isNaN(v)) {
          errores.push(`${etiqueta} no es un número ("${val[campo]}")`);
          return porDefecto;
        }
        if (v < 0) errores.push(`${etiqueta} no puede ser negativo`);
        if (max !== undefined && v > max) errores.push(`${etiqueta} no puede ser mayor que ${max}`);
        return v;
      };
      const precio = Math.round(n('precio', 'Precio', 0) * 100) / 100;
      const costo = Math.round(n('costo', 'Costo', 0) * 100) / 100;
      const impuesto = n('impuesto', 'Impuesto', impDefecto, 100);
      const stock = Math.round(n('stock', 'Stock', 0) * 1000) / 1000;
      const minimo = Math.round(n('minimo', 'Stock mínimo', 0) * 1000) / 1000;
      const controla = tipo === 'servicio' ? false : booleano(val.controla, true);
      const activo = booleano(val.activo, true);

      const sku = (val.sku ?? '').trim() || null;
      const barras = (val.barras ?? '').replace(/\s/g, '') || null;
      if (sku && sku.length > 60) errores.push('SKU de más de 60 caracteres');
      if (sku) {
        const k = sku.toLowerCase();
        if (skusArchivo.has(k)) errores.push(`SKU repetido en la línea ${skusArchivo.get(k)}`);
        else skusArchivo.set(k, linea);
      }
      const existente = sku ? porSku.get(sku.toLowerCase()) ?? null : null;
      if (barras) {
        if (barrasArchivo.has(barras)) errores.push(`Código de barras repetido en la línea ${barrasArchivo.get(barras)}`);
        else barrasArchivo.set(barras, linea);
        const otro = porBarras.get(barras);
        if (otro && otro.id !== existente?.id) errores.push(`El código de barras ya lo usa "${otro.nombre}"`);
      }

      let accion: FilaImport['accion'] = existente ? 'actualizar' : 'crear';
      if (existente && !actualizarExistentes) errores.push('El SKU ya existe (activa “Actualizar existentes” para modificarlo)');
      if (errores.length) accion = 'error';

      return {
        linea,
        accion,
        errores,
        existente,
        columnasPresentes: presentes,
        datos: {
          nombre,
          tipo,
          codigo_sku: sku,
          codigo_barras: barras,
          precio_venta: precio,
          costo_unitario: costo,
          impuesto_porcentaje: impuesto,
          controla_stock: controla,
          stock: tipo === 'servicio' || !controla ? 0 : stock,
          stock_minimo: tipo === 'servicio' ? 0 : minimo,
          descripcion: (val.descripcion ?? '').trim() || null,
          activo,
        },
      };
    });
    return { filas, columnas, ignoradas, errorGeneral: null };
  }, [texto, items, actualizarExistentes, empresa.impuesto_defecto_pct]);

  const nCrear = analisis.filas.filter((f) => f.accion === 'crear').length;
  const nActualizar = analisis.filas.filter((f) => f.accion === 'actualizar').length;
  const nError = analisis.filas.filter((f) => f.accion === 'error').length;
  const validas = nCrear + nActualizar;

  // -------------------- Archivo / plantilla --------------------
  const leerArchivo = async (f: File) => {
    if (/\.(xlsx|xls)$/i.test(f.name)) {
      toast.error('Para archivos de Excel: selecciona las celdas, cópialas (Ctrl+C) y pégalas en el cuadro. O guarda el archivo como CSV.');
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      toast.error('El archivo es demasiado grande (máximo 5 MB).');
      return;
    }
    const buf = await f.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf); // CSV guardado por Excel en Windows
    setTexto(t.replace(/^﻿/, ''));
    setResultado(null);
  };

  // -------------------- Importar --------------------
  const importar = async () => {
    if (importando || validas === 0) return;
    setImportando(true);
    setProgreso(0);
    const res: Resultado = { creados: 0, actualizados: 0, stockSumado: 0, fallidos: [] };
    const nuevos = analisis.filas.filter((f) => f.accion === 'crear');
    const actualizar = analisis.filas.filter((f) => f.accion === 'actualizar');
    const total = nuevos.length + actualizar.length;
    let hechos = 0;
    const avanzar = (k = 1) => {
      hechos += k;
      setProgreso(Math.round((hechos / Math.max(total, 1)) * 100));
    };
    const registroNuevo = (f: FilaImport) => ({
      empresa_id: empresa.id,
      nombre: f.datos.nombre,
      tipo: f.datos.tipo,
      codigo_sku: f.datos.codigo_sku,
      codigo_barras: f.datos.codigo_barras,
      precio_venta: f.datos.precio_venta,
      costo_unitario: f.datos.costo_unitario,
      impuesto_porcentaje: f.datos.impuesto_porcentaje,
      controla_stock: f.datos.controla_stock,
      stock_actual: f.datos.stock,
      stock_minimo: f.datos.stock_minimo,
      descripcion: f.datos.descripcion,
      activo: f.datos.activo,
    });

    try {
      // 1) Nuevos en lotes de 100 (si un lote falla, se reintenta fila por fila para aislar el error)
      for (let i = 0; i < nuevos.length; i += 100) {
        const lote = nuevos.slice(i, i + 100);
        const { error } = await supabase.from('items').insert(lote.map(registroNuevo));
        if (!error) {
          res.creados += lote.length;
          avanzar(lote.length);
          continue;
        }
        for (const f of lote) {
          const r = await supabase.from('items').insert(registroNuevo(f));
          if (r.error) res.fallidos.push({ linea: f.linea, nombre: f.datos.nombre, error: mensajeError(r.error) });
          else res.creados++;
          avanzar();
        }
      }

      // 2) Existentes: solo se actualizan las columnas presentes en el archivo (el stock nunca se pisa)
      for (const f of actualizar) {
        const p = f.columnasPresentes;
        const cambios: Record<string, unknown> = { nombre: f.datos.nombre };
        if (p.has('tipo')) cambios.tipo = f.datos.tipo;
        if (p.has('barras')) cambios.codigo_barras = f.datos.codigo_barras;
        if (p.has('precio')) cambios.precio_venta = f.datos.precio_venta;
        if (p.has('costo')) cambios.costo_unitario = f.datos.costo_unitario;
        if (p.has('impuesto')) cambios.impuesto_porcentaje = f.datos.impuesto_porcentaje;
        if (p.has('minimo')) cambios.stock_minimo = f.datos.stock_minimo;
        if (p.has('controla') || p.has('tipo')) cambios.controla_stock = f.datos.controla_stock;
        if (p.has('descripcion')) cambios.descripcion = f.datos.descripcion;
        if (p.has('activo')) cambios.activo = f.datos.activo;
        try {
          check(await supabase.from('items').update(cambios).eq('id', f.existente!.id));
          res.actualizados++;
          const controla = (cambios.controla_stock as boolean | undefined) ?? f.existente!.controla_stock;
          const tipo = (cambios.tipo as TipoItem | undefined) ?? f.existente!.tipo;
          if (sumarStock && f.datos.stock > 0 && controla && tipo === 'producto') {
            await registrarMovimiento({
              item_id: f.existente!.id,
              tipo: 'entrada_compra',
              cantidad: f.datos.stock,
              motivo: 'Importación masiva',
              referencia: `Importación línea ${f.linea}`,
              costo_unitario: p.has('costo') ? f.datos.costo_unitario : null,
            });
            res.stockSumado++;
          }
        } catch (e) {
          res.fallidos.push({ linea: f.linea, nombre: f.datos.nombre, error: e instanceof Error ? e.message : mensajeError(e) });
        }
        avanzar();
      }
    } finally {
      setResultado(res);
      setImportando(false);
      void recargarItems();
    }
    if (res.fallidos.length === 0) toast.ok(`Importación lista: ${res.creados} creados, ${res.actualizados} actualizados.`);
    else toast.error(`Importación con ${res.fallidos.length} fila(s) con error. Revisa el detalle.`);
  };

  // -------------------- Render --------------------
  const muestra = analisis.filas.slice(0, 200);

  return (
    <Modal
      abierto={abierto}
      onCerrar={cerrar}
      titulo="Importar productos y servicios"
      tamano="xl"
      bloquearCierre={importando}
      pie={
        resultado ? (
          <>
            <Boton
              variante="secundario"
              onClick={() => {
                setTexto('');
                setResultado(null);
              }}
            >
              Importar otra lista
            </Boton>
            <Boton onClick={cerrar}>Listo</Boton>
          </>
        ) : (
          <>
            <Boton variante="secundario" onClick={cerrar} disabled={importando}>
              Cancelar
            </Boton>
            <Boton icono={<FiUpload />} cargando={importando} disabled={validas === 0} onClick={() => void importar()}>
              {importando ? `Importando… ${progreso}%` : `Importar ${validas} artículo${validas === 1 ? '' : 's'}`}
            </Boton>
          </>
        )
      }
    >
      {resultado ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
              <div className="text-2xl font-bold text-emerald-700">{resultado.creados}</div>
              <div className="text-xs text-emerald-800">creados</div>
            </div>
            <div className="rounded-xl bg-sky-50 p-3 ring-1 ring-sky-200">
              <div className="text-2xl font-bold text-sky-700">{resultado.actualizados}</div>
              <div className="text-xs text-sky-800">actualizados{resultado.stockSumado ? ` (${resultado.stockSumado} con stock sumado)` : ''}</div>
            </div>
            <div className={cx('rounded-xl p-3 ring-1', resultado.fallidos.length ? 'bg-red-50 ring-red-200' : 'bg-slate-50 ring-slate-200')}>
              <div className={cx('text-2xl font-bold', resultado.fallidos.length ? 'text-red-700' : 'text-slate-400')}>{resultado.fallidos.length}</div>
              <div className="text-xs text-slate-600">con error</div>
            </div>
          </div>
          {resultado.fallidos.length > 0 && (
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200">
              {resultado.fallidos.map((f) => (
                <li key={f.linea}>
                  <b>Línea {f.linea}</b> ({f.nombre}): {f.error}
                </li>
              ))}
            </ul>
          )}
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <FiCheckCircle className="text-emerald-600" /> El stock inicial de los productos nuevos quedó registrado en el Kardex.
          </p>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="rounded-xl bg-slate-50 p-3 text-slate-700 ring-1 ring-slate-200">
            <p className="font-medium">Cómo funciona</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-slate-600">
              <li>Descarga la plantilla y llénala en Excel o Google Sheets (una fila por artículo).</li>
              <li>Selecciona las celdas <b>incluyendo los encabezados</b>, cópialas y pégalas abajo. También puedes subir un archivo CSV.</li>
              <li>Revisa la vista previa y toca <b>Importar</b>.</li>
            </ol>
            <div className="mt-2 flex flex-wrap gap-2">
              <Boton tamano="sm" variante="secundario" icono={<FiDownload />} onClick={() => exportarExcel('plantilla-productos', [{ nombre: 'Productos', encabezados: PLANTILLA_ENC, filas: PLANTILLA_EJ }])}>
                Plantilla Excel
              </Boton>
              <Boton tamano="sm" variante="secundario" icono={<FiDownload />} onClick={() => exportarCSV('plantilla-productos', PLANTILLA_ENC, PLANTILLA_EJ)}>
                Plantilla CSV
              </Boton>
              <Boton tamano="sm" variante="secundario" icono={<FiUpload />} onClick={() => archivoRef.current?.click()}>
                Subir CSV
              </Boton>
              <input
                ref={archivoRef}
                type="file"
                accept=".csv,.txt,.tsv,text/csv,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void leerArchivo(f);
                }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Columnas: <b>nombre</b> (obligatoria), tipo (producto/servicio), sku, codigo_barras, precio_venta, costo_unitario, impuesto_pct, stock_inicial,
              stock_minimo, controla_stock (si/no), descripcion. Si falta el impuesto se usa el de la empresa ({qty(empresa.impuesto_defecto_pct)}%).
            </p>
          </div>

          <AreaTexto
            aria-label="Datos a importar"
            className="min-h-[140px] font-mono text-xs"
            placeholder={'Pega aquí las filas copiadas de Excel, por ejemplo:\nnombre\tsku\tprecio_venta\tcosto_unitario\tstock_inicial\nMartillo\tP-001\t4500\t2700\t25'}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setResultado(null);
            }}
          />

          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Interruptor activo={actualizarExistentes} onCambio={setActualizarExistentes} etiqueta="Actualizar artículos existentes (mismo SKU)" />
            <Interruptor
              activo={sumarStock}
              onCambio={setSumarStock}
              disabled={!actualizarExistentes}
              etiqueta="Sumar la columna de stock a los existentes (entrada por compra)"
            />
          </div>

          {analisis.errorGeneral && (
            <p className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-red-700 ring-1 ring-red-200">
              <FiAlertTriangle className="mt-0.5 shrink-0" /> {analisis.errorGeneral}
            </p>
          )}
          {analisis.ignoradas.length > 0 && (
            <p className="text-xs text-amber-700">Columnas no reconocidas (se ignoran): {analisis.ignoradas.join(', ')}</p>
          )}

          {analisis.filas.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Insignia color="verde">{nCrear} nuevos</Insignia>
                <Insignia color="azul">{nActualizar} a actualizar</Insignia>
                <Insignia color={nError ? 'rojo' : 'gris'}>{nError} con error (no se importan)</Insignia>
              </div>
              <div className="max-h-[45vh] overflow-auto rounded-xl ring-1 ring-slate-200">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-2 py-2">Línea</th>
                      <th className="px-2 py-2">Estado</th>
                      <th className="px-2 py-2">Nombre</th>
                      <th className="px-2 py-2">SKU</th>
                      <th className="px-2 py-2">Tipo</th>
                      <th className="px-2 py-2 text-right">Precio</th>
                      <th className="px-2 py-2 text-right">Costo</th>
                      <th className="px-2 py-2 text-right">Imp.</th>
                      <th className="px-2 py-2 text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {muestra.map((f) => (
                      <tr key={f.linea} className={f.accion === 'error' ? 'bg-red-50/60' : ''}>
                        <td className="px-2 py-1.5 text-slate-400">{f.linea}</td>
                        <td className="px-2 py-1.5">
                          {f.accion === 'crear' ? (
                            <Insignia color="verde">Nuevo</Insignia>
                          ) : f.accion === 'actualizar' ? (
                            <Insignia color="azul">Actualizar</Insignia>
                          ) : (
                            <span className="text-red-700">{f.errores.join(' · ')}</span>
                          )}
                        </td>
                        <td className="max-w-[220px] truncate px-2 py-1.5 font-medium text-slate-800">{f.datos.nombre || '—'}</td>
                        <td className="px-2 py-1.5">{f.datos.codigo_sku ?? '—'}</td>
                        <td className="px-2 py-1.5">{f.datos.tipo}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{money(f.datos.precio_venta, sim)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{money(f.datos.costo_unitario, sim)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{qty(f.datos.impuesto_porcentaje)}%</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {f.datos.tipo === 'servicio' || !f.datos.controla_stock ? '—' : f.accion === 'actualizar' && !sumarStock ? 'sin cambio' : qty(f.datos.stock)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {analisis.filas.length > muestra.length && (
                <p className="text-xs text-slate-500">Mostrando 200 de {analisis.filas.length} filas. Se importarán todas las válidas.</p>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
