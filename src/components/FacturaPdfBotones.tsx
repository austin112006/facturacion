import { useState } from 'react';
import { FiDownload, FiPrinter } from 'react-icons/fi';
import { useToast } from '../context/ToastContext';
import { cargarFacturaCompleta } from '../lib/api';
import { descargarPdf, verPdf } from '../lib/pdf/acciones';
import type { FormatoPdf } from '../lib/pdf/common';
import type { FacturaCompleta } from '../lib/types';
import { Boton, Seleccion } from './ui';

/**
 * Botones para ver/descargar la factura en Ticket 80 mm, Carta o A4.
 * Acepta la factura completa ya cargada o su id (se carga al pulsar).
 */
export function FacturaPdfBotones({ data, facturaId, compacto }: { data?: FacturaCompleta | null; facturaId?: string; compacto?: boolean }) {
  const toast = useToast();
  const [formato, setFormato] = useState<FormatoPdf>('ticket');
  const [ocupado, setOcupado] = useState<'ver' | 'descargar' | null>(null);

  const obtener = async (): Promise<FacturaCompleta> => {
    if (data) return data;
    if (!facturaId) throw new Error('Factura no disponible.');
    return cargarFacturaCompleta(facturaId);
  };

  const ejecutar = async (accion: 'ver' | 'descargar') => {
    if (ocupado) return;
    setOcupado(accion);
    try {
      // El módulo PDF se carga de forma diferida para que la app inicie rápido.
      // "Ver" abre la ventana antes de cualquier espera (evita bloqueo de pop-ups en iOS).
      const modulo = () => import('../lib/pdf/facturaPdf');
      if (accion === 'ver') {
        let nombre = 'factura.pdf';
        await verPdf(
          async () => {
            const [{ generarFacturaPdf, nombreArchivoFactura }, d] = await Promise.all([modulo(), obtener()]);
            nombre = nombreArchivoFactura(d, formato);
            return generarFacturaPdf(d, formato);
          },
          () => nombre,
        );
      } else {
        const [{ generarFacturaPdf, nombreArchivoFactura }, d] = await Promise.all([modulo(), obtener()]);
        await descargarPdf(() => generarFacturaPdf(d, formato), nombreArchivoFactura(d, formato));
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Seleccion value={formato} onChange={(e) => setFormato(e.target.value as FormatoPdf)} className={compacto ? "w-40" : "w-44"} aria-label="Formato de PDF">
        <option value="ticket">Ticket 80 mm</option>
        <option value="carta">Carta</option>
        <option value="a4">A4</option>
      </Seleccion>
      <Boton variante="secundario" icono={<FiPrinter />} cargando={ocupado === 'ver'} onClick={() => void ejecutar('ver')}>
        Ver / imprimir
      </Boton>
      <Boton variante="secundario" icono={<FiDownload />} cargando={ocupado === 'descargar'} onClick={() => void ejecutar('descargar')}>
        {compacto ? 'PDF' : 'Descargar PDF'}
      </Boton>
    </div>
  );
}
