import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { FiAlertTriangle, FiLoader } from 'react-icons/fi';
import { Layout, NAVEGACION } from './components/Layout';
import { Modal } from './components/Modal';
import { AvisoError, Boton, Campo, Entrada } from './components/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConnectionProvider } from './context/ConnectionContext';
import { DataProvider } from './context/DataContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { useUbicacion } from './lib/router';
import { configuracionFaltante, supabase } from './lib/supabase';
import { Caja } from './pages/Caja';
import { Clientes } from './pages/Clientes';
import { Configuracion } from './pages/Configuracion';
import { Dashboard } from './pages/Dashboard';
import { Facturas } from './pages/Facturas';
import { Inventario } from './pages/Inventario';
import { Login } from './pages/Login';
import { Onboarding } from './pages/Onboarding';
import { Pos } from './pages/Pos';
import { Reportes } from './pages/Reportes';

const PAGINAS: Record<string, () => ReactNode> = {
  '/': () => <Dashboard />,
  '/pos': () => <Pos />,
  '/facturas': () => <Facturas />,
  '/inventario': () => <Inventario />,
  '/clientes': () => <Clientes />,
  '/caja': () => <Caja />,
  '/reportes': () => <Reportes />,
  '/configuracion': () => <Configuracion />,
};

class LimiteErrores extends Component<{ children: ReactNode }, { error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error de interfaz:', error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-dvh items-center justify-center p-6">
          <div className="max-w-md space-y-3 text-center">
            <FiAlertTriangle className="mx-auto text-4xl text-amber-500" />
            <h1 className="text-lg font-semibold">Algo salió mal en la pantalla</h1>
            <p className="text-sm text-slate-500">{this.state.error.message}</p>
            <Boton onClick={() => window.location.reload()}>Recargar la aplicación</Boton>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PantallaCarga({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-slate-500">
      <FiLoader className="animate-spin text-3xl text-brand-600" />
      <p className="text-sm">{texto}</p>
    </div>
  );
}

function FaltaConfiguracion() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6">
      <div className="max-w-lg space-y-3 rounded-2xl bg-white p-6 shadow ring-1 ring-slate-200">
        <h1 className="text-xl font-bold">Falta configurar Supabase</h1>
        <p className="text-sm text-slate-600">
          Define las variables de entorno <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_URL</code> y{' '}
          <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_ANON_KEY</code> (archivo <code>.env.local</code> en desarrollo o en Netlify →
          Site configuration → Environment variables) y vuelve a desplegar.
        </p>
        <p className="text-sm text-slate-600">Consulta el README para la guía completa.</p>
      </div>
    </div>
  );
}

function NuevaClave() {
  const { recuperandoClave, setRecuperandoClave } = useAuth();
  const toast = useToast();
  const [clave, setClave] = useState('');
  const [enviando, setEnviando] = useState(false);
  return (
    <Modal
      abierto={recuperandoClave}
      onCerrar={() => setRecuperandoClave(false)}
      titulo="Establecer nueva contraseña"
      tamano="sm"
      pie={
        <Boton
          cargando={enviando}
          disabled={clave.length < 6}
          onClick={async () => {
            setEnviando(true);
            try {
              const { error } = await supabase.auth.updateUser({ password: clave });
              if (error) throw error;
              toast.ok('Contraseña actualizada.');
              setRecuperandoClave(false);
            } catch (e) {
              toast.error(e);
            } finally {
              setEnviando(false);
            }
          }}
        >
          Guardar contraseña
        </Boton>
      }
    >
      <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 6 caracteres.">
        <Entrada type="password" autoFocus autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} />
      </Campo>
    </Modal>
  );
}

function Enrutador() {
  const { session, perfil, empresa, cargando, errorCarga, recargar, salir } = useAuth();
  const { ruta } = useUbicacion();

  if (cargando) return <PantallaCarga texto="Conectando con el servidor…" />;
  if (!session) return <Login />;
  if (errorCarga && !perfil) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3">
          <AvisoError texto={errorCarga} onReintentar={() => void recargar()} />
          <Boton variante="fantasma" onClick={() => void salir()}>Cerrar sesión</Boton>
        </div>
      </div>
    );
  }
  if (!perfil || !empresa) return <Onboarding />;
  if (!perfil.activo) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div className="max-w-sm space-y-3">
          <h1 className="text-lg font-semibold">Usuario desactivado</h1>
          <p className="text-sm text-slate-500">Tu acceso a {empresa.nombre} fue desactivado. Contacta al administrador.</p>
          <Boton variante="secundario" onClick={() => void salir()}>Cerrar sesión</Boton>
        </div>
      </div>
    );
  }

  const nav = NAVEGACION.find((n) => n.a === ruta);
  const permitida = nav ? nav.roles.includes(perfil.rol) : false;
  const render = permitida ? PAGINAS[ruta] : PAGINAS['/'];

  return (
    <DataProvider key={empresa.id}>
      <Layout>{render()}</Layout>
    </DataProvider>
  );
}

export default function App() {
  if (configuracionFaltante) return <FaltaConfiguracion />;
  return (
    <LimiteErrores>
      <ToastProvider>
        <ConnectionProvider>
          <AuthProvider>
            <Enrutador />
            <NuevaClave />
          </AuthProvider>
        </ConnectionProvider>
      </ToastProvider>
    </LimiteErrores>
  );
}
