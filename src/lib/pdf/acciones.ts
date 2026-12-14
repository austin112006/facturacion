import { descargarBlob } from '../export';

/**
 * Abre una ventana en blanco de forma síncrona (evita el bloqueo de pop-ups en
 * Safari/iOS), genera el PDF y lo muestra. Si el navegador bloquea la ventana,
 * se descarga el archivo.
 */
export async function verPdf(generar: () => Promise<Blob>, nombreArchivo: string | (() => string)): Promise<void> {
  let ventana: Window | null = null;
  try {
    ventana = window.open('', '_blank');
    if (ventana) {
      ventana.document.title = 'Generando PDF…';
      ventana.document.body.innerHTML =
        '<p style="font-family:system-ui,sans-serif;padding:24px;color:#334155">Generando PDF…</p>';
    }
  } catch {
    ventana = null;
  }
  try {
    const blob = await generar();
    const url = URL.createObjectURL(blob);
    if (ventana && !ventana.closed) {
      ventana.location.href = url;
    } else {
      descargarBlob(blob, typeof nombreArchivo === 'function' ? nombreArchivo() : nombreArchivo);
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch (e) {
    if (ventana && !ventana.closed) ventana.close();
    throw e;
  }
}

export async function descargarPdf(generar: () => Promise<Blob>, nombreArchivo: string): Promise<void> {
  const blob = await generar();
  descargarBlob(blob, nombreArchivo);
}
