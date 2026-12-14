import { useCallback, useEffect, useState } from 'react';
import { FiDollarSign, FiDownload, FiLock, FiPrinter, FiUnlock } from 'react-icons/fi';
import { ModalAbrirCaja } from '../components/AbrirCaja';
import { Modal } from '../components/Modal';
import { AreaTexto, AvisoError, Boton, Campo, Cargando, EncabezadoPagina, EntradaNumero, Insignia, Kpi, Tarjeta, Vacio, cx } from '../components/ui';
import { useEmpresa } from '../context/AuthContext';
import { useDatos } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { cerrarCaja, resumenCaja } from '../lib/api';
import { check } from '../lib/errors';
import { exportarCSV, sufijoFecha } from '../lib/export';
import { fechaHora, money, num, r2 } from '../lib/format';
import { descargarPdf, verPdf } from '../lib/pdf/acciones';
import { supabase } from '../lib/supabase';
import type { CierreCaja, ResumenCaja } from '../lib/types';

function DiferenciaInsignia({ dif, sim }: { dif: number; sim: string }) {
  if (dif === 0) return <Insignia color="verde">Cuadrada</Insignia>;
  return <Insignia color={dif > 0 ? 'azul' : 'rojo'}>{dif > 0 ? 'Sobrante' : 'Faltante'} {money(Math.abs(dif), sim)}</Insignia>;
}

export function Caja() {
  const { empresa, perfil } = useEmpresa();
  const { cajaAbierta, cargandoCaja, versiones, recargarCaja, setCajaAbierta } = useDatos();
  const toast = useToast();
  const sim = empresa.moneda_simbolo;

  const [resumen, setResumen] = useState<ResumenCaja | null>(null);
  const [errorResumen, setErrorResumen] = useState<string | null>(null);
  const [historial, setHistorial] = useState<CierreCaja[]>([]);
  const [cargandoHist, setCargandoHist] = useState(true);
  const [abrir, setAbrir] = useState(false);
  const [contado, setContado] = useState(0);
  const [obs, setObs] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const [confirmarCierre, setConfirmarCierre] = useState(false);
  const [resultado, setResultado] = useState<ResumenCaja | null>(null);
  const [pdfOcupado, setPdfOcupado] = useState<string | null>(null);

  const cargarResumen = useCallback(async () => {
    if (!cajaAbierta) {
      setResumen(null);
      return;
    }
    try {
      setErrorResumen(null);
      setResumen(await resumenCaja(cajaAbierta.id));
    } catch (e) {
      setErrorResumen(e instanceof Error ? e.message : String(e));
    }
  }, [cajaAbierta]);

  const cargarHistorial = useCallback(async () => {
    try {
      const d = check(
        await supabase.from('cierres_caja').select('*').eq('empresa_id', empresa.id).eq('estado', 'cerrado').order('fecha_cierre', { ascending: false }).limit(60),
      ) as CierreCaja[];
      setHistorial(d);
    } catch (e) {
      toast.error(e);
    } finally {
      setCargandoHist(false);
    }
  }, [empresa.id, toast]);

  useEffect(() => {
    void cargarResumen();
  }, [cargarResumen, versiones.facturas]);

  useEffect(() => {
    void cargarHistorial();
  }, [cargarHistorial, versiones.caja]);

  const generarPdf = async (r: ResumenCaja | CierreCaja) => {
    const { generarCierrePdf } = await import('../lib/pdf/cierrePdf');
    const completo: ResumenCaja =
      'efectivo_esperado' in r
        ? r
        : await resumenCaja(r.id);
    return generarCierrePdf(completo, empresa);
  };

  const pdf = async (r: ResumenCaja | CierreCaja, accion: 'ver' | 'descargar') => {
    setPdfOcupado(r.id + accion);
    const nombre = `cierre-caja-${(r.fecha_cierre ?? r.fecha_apertura).slice(0, 10)}.pdf`;
    try {
      if (accion === 'ver') await verPdf(() => generarPdf(r), nombre);
      else await descargarPdf(() => generarPdf(r), nombre);
    } catch (e) {
      toast.error(e);
    } finally {
      setPdfOcupado(null);
    }
  };

  const ejecutarCierre = async () => {
    if (!cajaAbierta || cerrando) return;
    setCerrando(true);
    try {
      const r = await cerrarCaja(cajaAbierta.id, contado, obs.trim() || null);
      setResultado(r);
      setConfirmarCierre(false);
      setCajaAbierta(null);
      setContado(0);
      setObs('');
      toast.ok('Caja cerrada correctamente.');
      void cargarHistorial();
    } catch (e) {
      toast.error(e);
      void recargarCaja();
    } finally {
      setCerrando(false);
    }
  };

  const puedeOperar = perfil.rol === 'admin' || perfil.rol === 'cajero';
  const esperado = resumen ? num(resumen.efectivo_esperado) : 0;
  const difPrevia = r2(contado - esperado);

  const exportarHistorial = () => {
    exportarCSV(
      `cierres-caja-${sufijoFecha()}`,
      ['Apertura', 'Abrió', 'Cierre', 'Cerró', 'Fondo inicial', 'Efectivo', 'Tarjeta', 'SINPE', 'Transferencia', 'Otro', 'Ventas', 'Anulaciones', 'Contado', 'Diferencia', 'Observaciones'],
      historial.map((c) => [
        fechaHora(c.fecha_apertura),
        c.usuario_apertura_nombre_snapshot,
        fechaHora(c.fecha_cierre),
        c.usuario_cierre_nombre_snapshot ?? '',
        num(c.monto_inicial_efectivo),
        num(c.total_efectivo_sistema),
        num(c.total_tarjeta_sistema),
        num(c.total_sinpe_sistema),
        num(c.total_transferencia_sistema),
        num(c.total_otro_sistema),
        num(c.total_ventas_brutas),
        num(c.total_anulaciones),
        num(c.efectivo_contado_fisico),
        num(c.diferencia_efectivo),
        c.observaciones ?? '',
      ]),
    );
  };

  return (
    <div>
      <EncabezadoPagina
        titulo="Caja"
        subtitulo="Apertura, arqueo y cierre de turno"
        acciones={
          !cajaAbierta && puedeOperar && !cargandoCaja ? (
            <Boton icono={<FiUnlock />} onClick={() => setAbrir(true)}>
              Abrir caja
            </Boton>
          ) : undefined
        }
      />

      {cargandoCaja ? (
        <Cargando />
      ) : !cajaAbierta ? (
        <Tarjeta className="mb-4">
          <Vacio
            icono={<FiLock />}
            titulo="La caja está cerrada"
            texto="Abre la caja con el fondo inicial de efectivo para empezar a facturar."
            accion={puedeOperar ? <Boton icono={<FiUnlock />} onClick={() => setAbrir(true)}>Abrir caja</Boton> : undefined}
          />
        </Tarjeta>
      ) : (
        <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <Tarjeta
            titulo={
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Turno abierto
              </span>
            }
            acciones={
              resumen && (
                <Boton variante="secundario" tamano="sm" icono={<FiPrinter />} cargando={pdfOcupado === resumen.id + 'ver'} onClick={() => void pdf(resumen, 'ver')}>
                  Vista previa PDF
                </Boton>
              )
            }
          >
            <p className="mb-3 text-sm text-slate-500">
              Abierta por <b className="text-slate-700">{cajaAbierta.usuario_apertura_nombre_snapshot}</b> · {fechaHora(cajaAbierta.fecha_apertura)}
            </p>
            {errorResumen && <AvisoError texto={errorResumen} onReintentar={() => void cargarResumen()} />}
            {!resumen ? (
              !errorResumen && <Cargando />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Kpi etiqueta="Fondo inicial" valor={money(resumen.monto_inicial_efectivo, sim)} />
                  <Kpi etiqueta="Ventas del turno" valor={money(resumen.total_ventas_brutas, sim)} detalle={`${resumen.cantidad_facturas} factura(s)`} color="marca" />
                  <Kpi etiqueta="Anulaciones" valor={money(resumen.total_anulaciones, sim)} detalle={`${resumen.cantidad_anuladas} anulada(s)`} color={num(resumen.total_anulaciones) > 0 ? 'rojo' : 'slate'} />
                </div>
                <div className="mt-4 overflow-hidden rounded-xl ring-1 ring-slate-200">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-slate-100">
                      {[
                        ['Efectivo', resumen.total_efectivo_sistema],
                        ['Tarjeta', resumen.total_tarjeta_sistema],
                        ['SINPE Móvil', resumen.total_sinpe_sistema],
                        ['Transferencia', resumen.total_transferencia_sistema],
                        ['Otro', resumen.total_otro_sistema],
                      ].map(([l, v]) => (
                        <tr key={String(l)}>
                          <td className="px-4 py-2 text-slate-600">{l}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{money(v, sim)}</td>
                        </tr>
                      ))}
                      {num(resumen.saldo_pendiente_cobro) > 0 && (
                        <tr className="bg-amber-50/60">
                          <td className="px-4 py-2 text-amber-800">Pendiente de cobro (crédito)</td>
                          <td className="px-4 py-2 text-right tabular-nums text-amber-800">{money(resumen.saldo_pendiente_cobro, sim)}</td>
                        </tr>
                      )}
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-4 py-2">Efectivo esperado en caja</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(resumen.efectivo_esperado, sim)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Tarjeta>

          {puedeOperar && (
            <Tarjeta titulo="Arqueo y cierre">
              <div className="space-y-4">
                <Campo etiqueta="Efectivo contado físicamente" ayuda="Cuenta billetes y monedas en la gaveta, incluido el fondo inicial.">
                  <EntradaNumero valor={contado} min={0} prefijo={sim} onCambio={setContado} />
                </Campo>
                {resumen && (
                  <div className={cx('rounded-xl p-3 text-sm ring-1', difPrevia === 0 ? 'bg-emerald-50 ring-emerald-200' : difPrevia > 0 ? 'bg-sky-50 ring-sky-200' : 'bg-red-50 ring-red-200')}>
                    <div className="flex justify-between"><span>Esperado</span><b className="tabular-nums">{money(esperado, sim)}</b></div>
                    <div className="flex justify-between"><span>Contado</span><b className="tabular-nums">{money(contado, sim)}</b></div>
                    <div className="mt-1 flex items-center justify-between border-t border-black/5 pt-1">
                      <span>Diferencia</span>
                      <DiferenciaInsignia dif={difPrevia} sim={sim} />
                    </div>
                  </div>
                )}
                <Campo etiqueta="Observaciones">
                  <AreaTexto value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} placeholder="Ej. Se entregó el efectivo a gerencia" />
                </Campo>
                <Boton variante="peligro" bloque tamano="lg" icono={<FiLock />} onClick={() => setConfirmarCierre(true)} disabled={!resumen}>
                  Cerrar caja
                </Boton>
              </div>
            </Tarjeta>
          )}
        </div>
      )}

      <Tarjeta
        titulo="Historial de cierres"
        acciones={historial.length > 0 && <Boton variante="secundario" tamano="sm" icono={<FiDownload />} onClick={exportarHistorial}>CSV</Boton>}
      >
        {cargandoHist ? (
          <Cargando />
        ) : historial.length === 0 ? (
          <Vacio icono={<FiDollarSign />} titulo="Sin cierres registrados" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Turno</th>
                  <th className="py-2 pr-3">Responsables</th>
                  <th className="py-2 pr-3 text-right">Ventas</th>
                  <th className="py-2 pr-3 text-right">Efectivo esperado</th>
                  <th className="py-2 pr-3 text-right">Contado</th>
                  <th className="py-2 pr-3">Diferencia</th>
                  <th className="py-2 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {historial.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3 text-slate-600">
                      <div>{fechaHora(c.fecha_apertura)}</div>
                      <div className="text-xs">→ {fechaHora(c.fecha_cierre)}</div>
                    </td>
                    <td className="py-2 pr-3 text-xs text-slate-600">
                      <div>Abrió: {c.usuario_apertura_nombre_snapshot}</div>
                      <div>Cerró: {c.usuario_cierre_nombre_snapshot}</div>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(c.total_ventas_brutas, sim)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(num(c.monto_inicial_efectivo) + num(c.total_efectivo_sistema), sim)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(c.efectivo_contado_fisico, sim)}</td>
                    <td className="py-2 pr-3"><DiferenciaInsignia dif={num(c.diferencia_efectivo)} sim={sim} /></td>
                    <td className="py-2 text-right">
                      <Boton variante="fantasma" tamano="sm" icono={<FiDownload />} cargando={pdfOcupado === c.id + 'descargar'} onClick={() => void pdf(c, 'descargar')}>
                        PDF
                      </Boton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      <ModalAbrirCaja abierto={abrir} onCerrar={() => setAbrir(false)} />

      <Modal
        abierto={confirmarCierre}
        onCerrar={() => setConfirmarCierre(false)}
        titulo="Confirmar cierre de caja"
        tamano="sm"
        bloquearCierre={cerrando}
        pie={
          <>
            <Boton variante="secundario" onClick={() => setConfirmarCierre(false)} disabled={cerrando}>Cancelar</Boton>
            <Boton variante="peligro" icono={<FiLock />} cargando={cerrando} onClick={() => void ejecutarCierre()}>Cerrar caja</Boton>
          </>
        }
      >
        <div className="space-y-2 text-sm text-slate-700">
          <p>Se registrará el arqueo con <b>{money(contado, sim)}</b> contados.</p>
          <p>Diferencia: <DiferenciaInsignia dif={difPrevia} sim={sim} /></p>
          <p className="text-xs text-slate-500">Los totales se recalculan en el servidor al momento del cierre. Después de cerrar no se podrá facturar hasta abrir un nuevo turno.</p>
        </div>
      </Modal>

      <Modal
        abierto={!!resultado}
        onCerrar={() => setResultado(null)}
        titulo="Caja cerrada"
        tamano="sm"
        pie={
          resultado && (
            <>
              <Boton variante="secundario" icono={<FiPrinter />} cargando={pdfOcupado === resultado.id + 'ver'} onClick={() => void pdf(resultado, 'ver')}>Ver PDF</Boton>
              <Boton icono={<FiDownload />} cargando={pdfOcupado === resultado.id + 'descargar'} onClick={() => void pdf(resultado, 'descargar')}>Descargar PDF</Boton>
            </>
          )
        }
      >
        {resultado && (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Ventas del turno</span><b className="tabular-nums">{money(resultado.total_ventas_brutas, sim)}</b></div>
            <div className="flex justify-between"><span>Efectivo esperado</span><b className="tabular-nums">{money(resultado.efectivo_esperado, sim)}</b></div>
            <div className="flex justify-between"><span>Efectivo contado</span><b className="tabular-nums">{money(resultado.efectivo_contado_fisico, sim)}</b></div>
            <div className="flex items-center justify-between"><span>Resultado</span><DiferenciaInsignia dif={num(resultado.diferencia_efectivo)} sim={sim} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
