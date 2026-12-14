import { useState, type FormEvent } from 'react';
import { FiBriefcase, FiKey, FiLogOut } from 'react-icons/fi';
import { LogoUploader } from '../components/LogoUploader';
import { AreaTexto, Boton, Campo, Entrada, EntradaNumero, Pestanas } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { crearEmpresa, subirLogo, unirseAEmpresa } from '../lib/api';
import { check } from '../lib/errors';
import { supabase } from '../lib/supabase';

export function Onboarding() {
  const { session, recargar, salir } = useAuth();
  const toast = useToast();
  const [modo, setModo] = useState<'crear' | 'unirse'>('crear');
  const [enviando, setEnviando] = useState(false);

  const [miNombre, setMiNombre] = useState('');
  const [f, setF] = useState({
    nombre: '',
    identificacion_fiscal: '',
    direccion: '',
    telefono: '',
    correo: session?.user.email ?? '',
    moneda_simbolo: '₡',
    impuesto_defecto_pct: 13,
    prefijo_factura: 'FAC-',
    pie_pagina_factura: '¡Gracias por su compra!',
  });
  const [logo, setLogo] = useState<File | null>(null);
  const [codigo, setCodigo] = useState('');

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (!miNombre.trim() || !f.nombre.trim()) {
      toast.error('Tu nombre y el nombre de la empresa son obligatorios.');
      return;
    }
    setEnviando(true);
    try {
      const empresa = await crearEmpresa({ ...f, nombre_completo: miNombre });
      if (logo) {
        try {
          const url = await subirLogo(empresa.id, logo);
          check(await supabase.from('empresas').update({ logo_url: url }).eq('id', empresa.id));
        } catch (err) {
          toast.error(`La empresa se creó, pero el logo no se pudo subir: ${err instanceof Error ? err.message : ''}`);
        }
      }
      toast.ok('¡Empresa creada! Ya puedes empezar a vender.');
      await recargar();
    } catch (err) {
      toast.error(err);
    } finally {
      setEnviando(false);
    }
  };

  const unirse = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (!miNombre.trim() || codigo.trim().length < 6) {
      toast.error('Escribe tu nombre y el código de invitación.');
      return;
    }
    setEnviando(true);
    try {
      await unirseAEmpresa(codigo.trim().toUpperCase(), miNombre.trim());
      toast.ok('Te uniste a la empresa.');
      await recargar();
    } catch (err) {
      toast.error(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Configura tu negocio</h1>
            <p className="text-sm text-slate-500">Sesión: {session?.user.email}</p>
          </div>
          <Boton variante="fantasma" tamano="sm" icono={<FiLogOut />} onClick={() => void salir()}>
            Salir
          </Boton>
        </div>

        <Pestanas
          className="mb-5 w-full [&>button]:flex-1"
          valor={modo}
          onCambio={setModo}
          opciones={[
            { valor: 'crear', etiqueta: <span className="inline-flex items-center gap-2"><FiBriefcase /> Crear empresa</span> },
            { valor: 'unirse', etiqueta: <span className="inline-flex items-center gap-2"><FiKey /> Tengo un código</span> },
          ]}
        />

        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
          <Campo etiqueta="Tu nombre completo *" className="mb-4">
            <Entrada value={miNombre} onChange={(e) => setMiNombre(e.target.value)} placeholder="Ej. Ana Rodríguez" autoComplete="name" />
          </Campo>

          {modo === 'crear' ? (
            <form onSubmit={crear} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo etiqueta="Nombre de la empresa *" className="sm:col-span-2">
                  <Entrada value={f.nombre} onChange={(e) => set('nombre', e.target.value)} placeholder="Ej. Ferretería El Tornillo" />
                </Campo>
                <Campo etiqueta="Identificación fiscal">
                  <Entrada value={f.identificacion_fiscal} onChange={(e) => set('identificacion_fiscal', e.target.value)} placeholder="Cédula jurídica / RUC / NIT" />
                </Campo>
                <Campo etiqueta="Teléfono">
                  <Entrada value={f.telefono} onChange={(e) => set('telefono', e.target.value)} inputMode="tel" />
                </Campo>
                <Campo etiqueta="Correo">
                  <Entrada type="email" value={f.correo} onChange={(e) => set('correo', e.target.value)} />
                </Campo>
                <Campo etiqueta="Dirección">
                  <Entrada value={f.direccion} onChange={(e) => set('direccion', e.target.value)} />
                </Campo>
                <Campo etiqueta="Símbolo de moneda" ayuda="Ej. ₡, $, Q, S/">
                  <Entrada value={f.moneda_simbolo} maxLength={5} onChange={(e) => set('moneda_simbolo', e.target.value)} />
                </Campo>
                <Campo etiqueta="Impuesto por defecto (%)">
                  <EntradaNumero valor={f.impuesto_defecto_pct} min={0} onCambio={(v) => set('impuesto_defecto_pct', Math.min(v, 100))} />
                </Campo>
                <Campo etiqueta="Prefijo de factura" ayuda="Ej. FAC- → FAC-000001-A9X2">
                  <Entrada value={f.prefijo_factura} maxLength={10} onChange={(e) => set('prefijo_factura', e.target.value.toUpperCase())} />
                </Campo>
                <Campo etiqueta="Logo (PNG, JPG o WEBP, máx. 2 MB)">
                  <LogoUploader archivo={logo} onArchivo={setLogo} />
                </Campo>
                <Campo etiqueta="Pie de página de la factura" className="sm:col-span-2">
                  <AreaTexto value={f.pie_pagina_factura} onChange={(e) => set('pie_pagina_factura', e.target.value)} maxLength={300} />
                </Campo>
              </div>
              <Boton type="submit" tamano="lg" bloque cargando={enviando}>
                Crear empresa
              </Boton>
            </form>
          ) : (
            <form onSubmit={unirse} className="space-y-4">
              <Campo etiqueta="Código de invitación" ayuda="Pídeselo al administrador de la empresa (Ajustes → Usuarios).">
                <Entrada
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                  placeholder="Ej. K7M2QX9P"
                  maxLength={12}
                  className="font-mono text-lg tracking-widest uppercase"
                  autoCapitalize="characters"
                />
              </Campo>
              <Boton type="submit" tamano="lg" bloque cargando={enviando}>
                Unirme a la empresa
              </Boton>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
