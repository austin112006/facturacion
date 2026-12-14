import { useState, type FormEvent } from 'react';
import { FiLock, FiMail } from 'react-icons/fi';
import { Boton, Campo, Entrada, Pestanas } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';

type Modo = 'entrar' | 'registrar' | 'recuperar';

export function Login() {
  const toast = useToast();
  const [modo, setModo] = useState<Modo>('entrar');
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [clave2, setClave2] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setAviso(null);
    const email = correo.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      toast.error('Escribe un correo válido.');
      return;
    }
    setEnviando(true);
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: clave });
        if (error) throw error;
      } else if (modo === 'registrar') {
        if (clave.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
        if (clave !== clave2) throw new Error('Las contraseñas no coinciden.');
        const { data, error } = await supabase.auth.signUp({
          email,
          password: clave,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          setAviso('Te enviamos un correo de confirmación. Ábrelo y luego inicia sesión.');
          setModo('entrar');
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
        if (error) throw error;
        setAviso('Si el correo existe, recibirás un enlace para restablecer tu contraseña.');
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-brand-700 via-brand-600 to-teal-500 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-2xl font-black text-white">P</div>
          <h1 className="text-2xl font-bold text-slate-900">Punto de Venta</h1>
          <p className="text-sm text-slate-500">Facturación · Inventario · Caja · Reportes</p>
        </div>

        {modo !== 'recuperar' && (
          <Pestanas
            className="mb-5 w-full [&>button]:flex-1"
            valor={modo}
            onCambio={(v) => {
              setModo(v);
              setAviso(null);
            }}
            opciones={[
              { valor: 'entrar', etiqueta: 'Iniciar sesión' },
              { valor: 'registrar', etiqueta: 'Crear cuenta' },
            ]}
          />
        )}

        {aviso && <div className="mb-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800 ring-1 ring-brand-200">{aviso}</div>}

        <form onSubmit={enviar} className="space-y-4">
          <Campo etiqueta="Correo electrónico" htmlFor="correo">
            <div className="relative">
              <FiMail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Entrada id="correo" type="email" autoComplete="email" required className="pl-9" value={correo} onChange={(e) => setCorreo(e.target.value)} placeholder="tu@correo.com" />
            </div>
          </Campo>
          {modo !== 'recuperar' && (
            <Campo etiqueta="Contraseña" htmlFor="clave">
              <div className="relative">
                <FiLock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Entrada
                  id="clave"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
                  className="pl-9"
                  value={clave}
                  onChange={(e) => setClave(e.target.value)}
                />
              </div>
            </Campo>
          )}
          {modo === 'registrar' && (
            <Campo etiqueta="Repite la contraseña" htmlFor="clave2">
              <Entrada id="clave2" type="password" required minLength={6} autoComplete="new-password" value={clave2} onChange={(e) => setClave2(e.target.value)} />
            </Campo>
          )}
          <Boton type="submit" tamano="lg" bloque cargando={enviando}>
            {modo === 'entrar' ? 'Entrar' : modo === 'registrar' ? 'Crear cuenta' : 'Enviar enlace'}
          </Boton>
        </form>

        <div className="mt-4 text-center text-sm">
          {modo === 'recuperar' ? (
            <button className="text-brand-700 hover:underline" onClick={() => setModo('entrar')}>
              Volver a iniciar sesión
            </button>
          ) : (
            <button className="text-slate-500 hover:text-brand-700 hover:underline" onClick={() => setModo('recuperar')}>
              ¿Olvidaste tu contraseña?
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
