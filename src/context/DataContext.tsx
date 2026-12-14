/**
 * Datos compartidos de la empresa con sincronización en vivo (Supabase Realtime):
 *  - items: catálogo completo en memoria, parchado con cada INSERT/UPDATE/DELETE
 *  - versiones: contadores que cambian cuando hay eventos en facturas, movimientos
 *    y cierres de caja (las páginas los usan para refrescar sus consultas)
 *  - cajaAbierta: turno de caja abierto de la empresa (si existe)
 */
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { check } from '../lib/errors';
import { supabase } from '../lib/supabase';
import type { CierreCaja, Item } from '../lib/types';
import { useEmpresa } from './AuthContext';
import { useConexion } from './ConnectionContext';

interface Versiones {
  facturas: number;
  movimientos: number;
  caja: number;
}

interface DataApi {
  items: Item[];
  itemsPorId: Map<string, Item>;
  cargandoItems: boolean;
  errorItems: string | null;
  recargarItems: () => Promise<void>;
  aplicarItem: (item: Item) => void;
  versiones: Versiones;
  cajaAbierta: CierreCaja | null;
  cargandoCaja: boolean;
  recargarCaja: () => Promise<void>;
  setCajaAbierta: (c: CierreCaja | null) => void;
}

const Ctx = createContext<DataApi | null>(null);
const PAGINA = 1000;

function ordenar(items: Item[]): Item[] {
  return [...items].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { empresa } = useEmpresa();
  const { setRealtime, enLinea } = useConexion();
  const empresaId = empresa.id;

  const [items, setItems] = useState<Item[]>([]);
  const [cargandoItems, setCargandoItems] = useState(true);
  const [errorItems, setErrorItems] = useState<string | null>(null);
  const [versiones, setVersiones] = useState<Versiones>({ facturas: 0, movimientos: 0, caja: 0 });
  const [cajaAbierta, setCajaAbierta] = useState<CierreCaja | null>(null);
  const [cargandoCaja, setCargandoCaja] = useState(true);
  const yaSuscrito = useRef(false);

  const recargarItems = useCallback(async () => {
    setErrorItems(null);
    try {
      const todos: Item[] = [];
      for (let desde = 0; ; desde += PAGINA) {
        const lote = check(
          await supabase
            .from('items')
            .select('*')
            .eq('empresa_id', empresaId)
            .order('nombre', { ascending: true })
            .range(desde, desde + PAGINA - 1),
        ) as Item[];
        todos.push(...lote);
        if (lote.length < PAGINA) break;
      }
      setItems(ordenar(todos));
    } catch (e) {
      setErrorItems(e instanceof Error ? e.message : String(e));
    } finally {
      setCargandoItems(false);
    }
  }, [empresaId]);

  const recargarCaja = useCallback(async () => {
    try {
      const c = check(
        await supabase.from('cierres_caja').select('*').eq('empresa_id', empresaId).eq('estado', 'abierto').maybeSingle(),
      ) as CierreCaja | null;
      setCajaAbierta(c);
    } catch {
      /* se reintenta con el siguiente evento */
    } finally {
      setCargandoCaja(false);
    }
  }, [empresaId]);

  const aplicarItem = useCallback((item: Item) => {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.id === item.id);
      if (i === -1) return ordenar([...prev, item]);
      const copia = [...prev];
      copia[i] = { ...copia[i], ...item };
      return copia[i].nombre !== prev[i].nombre ? ordenar(copia) : copia;
    });
  }, []);

  const subir = useCallback((k: keyof Versiones) => setVersiones((v) => ({ ...v, [k]: v[k] + 1 })), []);

  // Carga inicial
  useEffect(() => {
    setCargandoItems(true);
    void recargarItems();
    void recargarCaja();
  }, [recargarItems, recargarCaja]);

  // Suscripción Realtime filtrada por empresa
  useEffect(() => {
    yaSuscrito.current = false;
    setRealtime('conectando');
    const canal = supabase
      .channel(`empresa-${empresaId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'items', filter: `empresa_id=eq.${empresaId}` },
        (p: RealtimePostgresChangesPayload<Item>) => {
          if (p.eventType === 'DELETE') {
            const id = (p.old as Partial<Item>).id;
            if (id) setItems((prev) => prev.filter((x) => x.id !== id));
          } else {
            aplicarItem(p.new as Item);
          }
        },
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'facturas', filter: `empresa_id=eq.${empresaId}` }, () =>
        subir('facturas'),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'movimientos_inventario', filter: `empresa_id=eq.${empresaId}` },
        () => subir('movimientos'),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cierres_caja', filter: `empresa_id=eq.${empresaId}` },
        (p: RealtimePostgresChangesPayload<CierreCaja>) => {
          const nuevo = p.new as Partial<CierreCaja>;
          if (p.eventType !== 'DELETE' && nuevo && nuevo.id) {
            setCajaAbierta((actual) => {
              if (nuevo.estado === 'abierto') return nuevo as CierreCaja;
              if (actual && actual.id === nuevo.id) return null;
              return actual;
            });
          }
          subir('caja');
        },
      )
      .subscribe((estado: string) => {
        if (estado === 'SUBSCRIBED') {
          setRealtime('conectado');
          // Al reconectar, refrescar para no perder eventos ocurridos sin conexión
          if (yaSuscrito.current) {
            void recargarItems();
            void recargarCaja();
            subir('facturas');
            subir('movimientos');
          }
          yaSuscrito.current = true;
        } else if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT' || estado === 'CLOSED') {
          setRealtime('desconectado');
        }
      });

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [empresaId, aplicarItem, subir, recargarItems, recargarCaja, setRealtime]);

  // Al volver la red o la pestaña: refrescar
  useEffect(() => {
    if (!enLinea) return;
    void recargarItems();
    void recargarCaja();
  }, [enLinea, recargarItems, recargarCaja]);

  useEffect(() => {
    let ultima = Date.now();
    const vis = () => {
      if (document.visibilityState === 'visible' && Date.now() - ultima > 60_000) {
        ultima = Date.now();
        void recargarItems();
        void recargarCaja();
        subir('facturas');
      }
    };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [recargarItems, recargarCaja, subir]);

  const itemsPorId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const api = useMemo<DataApi>(
    () => ({
      items,
      itemsPorId,
      cargandoItems,
      errorItems,
      recargarItems,
      aplicarItem,
      versiones,
      cajaAbierta,
      cargandoCaja,
      recargarCaja,
      setCajaAbierta,
    }),
    [items, itemsPorId, cargandoItems, errorItems, recargarItems, aplicarItem, versiones, cajaAbierta, cargandoCaja, recargarCaja],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useDatos(): DataApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useDatos debe usarse dentro de DataProvider');
  return c;
}
