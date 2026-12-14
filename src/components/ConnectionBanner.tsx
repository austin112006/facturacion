import { FiCloudOff, FiLoader, FiRefreshCw, FiWifiOff } from 'react-icons/fi';
import { useConexion } from '../context/ConnectionContext';

/** Banner superior con el estado de la red, del servidor y de la sincronización en vivo. */
export function ConnectionBanner() {
  const { enLinea, servidor, realtime, verificar } = useConexion();

  if (!enLinea) {
    return (
      <div className="flex items-center justify-center gap-2 bg-red-600 px-3 py-2 text-center text-sm font-medium text-white" role="alert">
        <FiWifiOff className="shrink-0" />
        Sin conexión a internet. No se pueden emitir facturas hasta recuperar la conexión.
      </div>
    );
  }
  if (servidor === 'despertando') {
    return (
      <div className="flex items-center justify-center gap-2 bg-amber-500 px-3 py-2 text-center text-sm font-medium text-amber-950" role="status">
        <FiLoader className="shrink-0 animate-spin" />
        El servidor está despertando… esto puede tardar unos segundos.
      </div>
    );
  }
  if (servidor === 'caido') {
    return (
      <div className="flex flex-wrap items-center justify-center gap-2 bg-red-600 px-3 py-2 text-center text-sm font-medium text-white" role="alert">
        <FiCloudOff className="shrink-0" />
        No se pudo contactar al servidor.
        <button onClick={verificar} className="inline-flex items-center gap-1 rounded-md bg-white/20 px-2 py-0.5 hover:bg-white/30">
          <FiRefreshCw /> Reintentar
        </button>
      </div>
    );
  }
  if (servidor === 'ok' && realtime === 'desconectado') {
    return (
      <div className="flex items-center justify-center gap-2 bg-slate-700 px-3 py-1.5 text-center text-xs text-white" role="status">
        <FiRefreshCw className="shrink-0 animate-spin" />
        Reconectando la sincronización en vivo…
      </div>
    );
  }
  return null;
}
