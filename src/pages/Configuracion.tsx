import { useCallback, useEffect, useState } from 'react';
import { FiCopy, FiKey, FiLogOut, FiSave, FiTrash2, FiUserPlus } from 'react-icons/fi';
import { LogoUploader } from '../components/LogoUploader';
import { Modal } from '../components/Modal';
import { AreaTexto, Boton, BotonIcono, Campo, Cargando, EncabezadoPagina, Entrada, EntradaNumero, Insignia, Seleccion, Tarjeta } from '../components/ui';
import { useAuth, useEmpresa } from '../context/AuthContext';
import { useConexion } from '../context/ConnectionContext';
import { useToast } from '../context/ToastContext';
import { actualizarMiNombre, actualizarUsuario, crearInvitacion, revocarInvitacion, subirLogo } from '../lib/api';
import { check } from '../lib/errors';
import { fecha, fechaHora } from '../lib/format';
import { supabase } from '../lib/supabase';
import { ETIQUETA_ROL, type Empresa, type Invitacion, type Perfil, type Rol } from '../lib/types';

export function Configuracion() {
  const { perfil } = useEmpresa();
  const esAdmin = perfil.rol === 'admin';
  return (
    <div className="space-y-4">
      <EncabezadoPagina titulo="Ajustes" subtitulo={esAdmin ? 'Empresa, marca, usuarios y tu perfil' : 'Tu perfil'} />
      {esAdmin && <DatosEmpresa />}
      {esAdmin && <Usuarios />}
      <MiPerfil />
      <EstadoSistema />
    </div>
  );
}

// ---------------------------------------------------------------------------
function DatosEmpresa() {
  const { empresa } = useEmpresa();
  const { setEmpresa } = useAuth();
  const toast = useToast();
  const [f, setF] = useState<Empresa>(empresa);
  const [logo, setLogo] = useState<File | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => setF(empresa), [empresa]);
  const set = <K extends keyof Empresa>(k: K, v: Empresa[K]) => setF((s) => ({ ...s, [k]: v }));

  const guardar = async () => {
    if (guardando) return;
    if (!f.nombre.trim()) return toast.error('El nombre de la empresa es obligatorio.');
    setGuardando(true);
    try {
      let logoUrl = f.logo_url;
      if (logo) logoUrl = await subirLogo(empresa.id, logo);
      const act = check(
        await supabase
          .from('empresas')
          .update({
            nombre: f.nombre.trim(),
            identificacion_fiscal: f.identificacion_fiscal?.trim() || null,
            direccion: f.direccion?.trim() || null,
            telefono: f.telefono?.trim() || null,
            correo: f.correo?.trim() || null,
            moneda_simbolo: f.moneda_simbolo.trim() || '₡',
            impuesto_defecto_pct: f.impuesto_defecto_pct,
            prefijo_factura: f.prefijo_factura,
            pie_pagina_factura: f.pie_pagina_factura?.trim() || null,
            logo_url: logoUrl,
          })
          .eq('id', empresa.id)
          .select('*')
          .single(),
      ) as Empresa;
      setEmpresa(act);
      setLogo(null);
      toast.ok('Datos de la empresa guardados.');
    } catch (e) {
      toast.error(e);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Tarjeta
      titulo="Empresa y marca"
      acciones={<Boton icono={<FiSave />} cargando={guardando} onClick={() => void guardar()}>Guardar</Boton>}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Campo etiqueta="Logo" className="sm:col-span-2 lg:col-span-3">
          <LogoUploader archivo={logo} onArchivo={setLogo} actual={f.logo_url} />
        </Campo>
        <Campo etiqueta="Nombre *">
          <Entrada value={f.nombre} onChange={(e) => set('nombre', e.target.value)} />
        </Campo>
        <Campo etiqueta="Identificación fiscal">
          <Entrada value={f.identificacion_fiscal ?? ''} onChange={(e) => set('identificacion_fiscal', e.target.value)} />
        </Campo>
        <Campo etiqueta="Teléfono">
          <Entrada value={f.telefono ?? ''} onChange={(e) => set('telefono', e.target.value)} />
        </Campo>
        <Campo etiqueta="Correo">
          <Entrada type="email" value={f.correo ?? ''} onChange={(e) => set('correo', e.target.value)} />
        </Campo>
        <Campo etiqueta="Dirección" className="lg:col-span-2">
          <Entrada value={f.direccion ?? ''} onChange={(e) => set('direccion', e.target.value)} />
        </Campo>
        <Campo etiqueta="Símbolo de moneda">
          <Entrada value={f.moneda_simbolo} maxLength={5} onChange={(e) => set('moneda_simbolo', e.target.value)} />
        </Campo>
        <Campo etiqueta="Impuesto por defecto (%)" ayuda="Se propone al crear artículos nuevos.">
          <EntradaNumero valor={Number(f.impuesto_defecto_pct)} min={0} onCambio={(v) => set('impuesto_defecto_pct', Math.min(v, 100))} />
        </Campo>
        <Campo etiqueta="Prefijo de factura" ayuda={`Próxima: ${f.prefijo_factura}${String(empresa.siguiente_consecutivo).padStart(6, '0')}-XXXX`}>
          <Entrada value={f.prefijo_factura} maxLength={10} onChange={(e) => set('prefijo_factura', e.target.value.toUpperCase())} />
        </Campo>
        <Campo etiqueta="Pie de página de la factura" className="sm:col-span-2 lg:col-span-3">
          <AreaTexto value={f.pie_pagina_factura ?? ''} maxLength={300} onChange={(e) => set('pie_pagina_factura', e.target.value)} />
        </Campo>
      </div>
    </Tarjeta>
  );
}

// ---------------------------------------------------------------------------
function Usuarios() {
  const { empresa, perfil } = useEmpresa();
  const toast = useToast();
  const [usuarios, setUsuarios] = useState<Perfil[]>([]);
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [nueva, setNueva] = useState(false);
  const [rolInv, setRolInv] = useState<Rol>('cajero');
  const [dias, setDias] = useState(7);
  const [creada, setCreada] = useState<Invitacion | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [u, i] = await Promise.all([
        supabase.from('perfiles_usuarios').select('*').eq('empresa_id', empresa.id).order('created_at'),
        supabase.from('invitaciones_empresa').select('*').eq('empresa_id', empresa.id).order('created_at', { ascending: false }).limit(30),
      ]);
      setUsuarios(check(u) as Perfil[]);
      setInvitaciones(check(i) as Invitacion[]);
    } catch (e) {
      toast.error(e);
    } finally {
      setCargando(false);
    }
  }, [empresa.id, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const cambiar = async (u: Perfil, rol: Rol, activo: boolean) => {
    try {
      const act = await actualizarUsuario(u.id, rol, activo);
      setUsuarios((us) => us.map((x) => (x.id === act.id ? act : x)));
      toast.ok('Usuario actualizado.');
    } catch (e) {
      toast.error(e);
    }
  };

  const generar = async () => {
    setEnviando(true);
    try {
      const inv = await crearInvitacion(rolInv, dias);
      setCreada(inv);
      setNueva(false);
      void cargar();
    } catch (e) {
      toast.error(e);
    } finally {
      setEnviando(false);
    }
  };

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.ok('Copiado al portapapeles.');
    } catch {
      toast.info(texto);
    }
  };

  const pendientes = invitaciones.filter((i) => !i.usada_por && new Date(i.expira_at) > new Date());

  return (
    <Tarjeta titulo="Usuarios del equipo" acciones={<Boton icono={<FiUserPlus />} onClick={() => setNueva(true)}>Invitar empleado</Boton>}>
      {cargando ? (
        <Cargando />
      ) : (
        <div className="space-y-5">
          <ul className="divide-y divide-slate-100">
            {usuarios.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">
                    {u.nombre_completo} {u.id === perfil.id && <Insignia color="marca">Tú</Insignia>} {!u.activo && <Insignia color="rojo">Inactivo</Insignia>}
                  </div>
                  <div className="text-xs text-slate-500">{u.correo ?? '—'} · desde {fecha(u.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Seleccion value={u.rol} disabled={u.id === perfil.id} onChange={(e) => void cambiar(u, e.target.value as Rol, u.activo)} className="w-40">
                    {(Object.keys(ETIQUETA_ROL) as Rol[]).map((r) => (
                      <option key={r} value={r}>{ETIQUETA_ROL[r]}</option>
                    ))}
                  </Seleccion>
                  <Boton variante={u.activo ? 'secundario' : 'primario'} tamano="sm" disabled={u.id === perfil.id} onClick={() => void cambiar(u, u.rol, !u.activo)}>
                    {u.activo ? 'Desactivar' : 'Activar'}
                  </Boton>
                </div>
              </li>
            ))}
          </ul>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-700">Invitaciones pendientes</h3>
            {pendientes.length === 0 ? (
              <p className="text-sm text-slate-500">No hay invitaciones pendientes.</p>
            ) : (
              <ul className="space-y-2">
                {pendientes.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-base font-bold tracking-widest">{i.codigo}</span>
                      <Insignia color="marca">{ETIQUETA_ROL[i.rol]}</Insignia>
                      <span className="text-xs text-slate-500">vence {fechaHora(i.expira_at)}</span>
                    </div>
                    <div className="flex gap-1">
                      <BotonIcono etiqueta="Copiar código" onClick={() => void copiar(i.codigo)}><FiCopy /></BotonIcono>
                      <BotonIcono
                        etiqueta="Revocar"
                        className="hover:text-red-600"
                        onClick={async () => {
                          try {
                            await revocarInvitacion(i.id);
                            toast.ok('Invitación revocada.');
                            void cargar();
                          } catch (e) {
                            toast.error(e);
                          }
                        }}
                      >
                        <FiTrash2 />
                      </BotonIcono>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <Modal
        abierto={nueva}
        onCerrar={() => setNueva(false)}
        titulo="Invitar empleado"
        tamano="sm"
        pie={
          <>
            <Boton variante="secundario" onClick={() => setNueva(false)}>Cancelar</Boton>
            <Boton icono={<FiKey />} cargando={enviando} onClick={() => void generar()}>Generar código</Boton>
          </>
        }
      >
        <div className="space-y-4">
          <Campo etiqueta="Rol">
            <Seleccion value={rolInv} onChange={(e) => setRolInv(e.target.value as Rol)}>
              <option value="cajero">Cajero (vende, caja, clientes)</option>
              <option value="bodeguero">Bodeguero (inventario y Kardex)</option>
              <option value="admin">Administrador (todo, incluye anular)</option>
            </Seleccion>
          </Campo>
          <Campo etiqueta="Vigencia (días)">
            <EntradaNumero valor={dias} min={1} decimales={0} onCambio={(v) => setDias(Math.min(Math.max(1, v), 90))} />
          </Campo>
          <p className="text-xs text-slate-500">El empleado crea su cuenta con su correo, elige “Tengo un código” y escribe el código generado.</p>
        </div>
      </Modal>

      <Modal abierto={!!creada} onCerrar={() => setCreada(null)} titulo="Código de invitación" tamano="sm">
        {creada && (
          <div className="space-y-3 text-center">
            <div className="rounded-2xl bg-brand-50 py-4 font-mono text-3xl font-black tracking-[0.3em] text-brand-800 ring-1 ring-brand-200">{creada.codigo}</div>
            <p className="text-sm text-slate-600">Rol: <b>{ETIQUETA_ROL[creada.rol]}</b> · vence {fechaHora(creada.expira_at)}</p>
            <Boton icono={<FiCopy />} onClick={() => void copiar(creada.codigo)}>Copiar código</Boton>
          </div>
        )}
      </Modal>
    </Tarjeta>
  );
}

// ---------------------------------------------------------------------------
function MiPerfil() {
  const { perfil } = useEmpresa();
  const { recargar, salir, session } = useAuth();
  const toast = useToast();
  const [nombre, setNombre] = useState(perfil.nombre_completo);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState<'nombre' | 'clave' | null>(null);

  return (
    <Tarjeta titulo="Mi perfil" acciones={<Boton variante="secundario" icono={<FiLogOut />} onClick={() => void salir()}>Cerrar sesión</Boton>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Campo etiqueta="Nombre completo">
            <Entrada value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </Campo>
          <Boton
            tamano="sm"
            variante="secundario"
            cargando={ocupado === 'nombre'}
            disabled={!nombre.trim() || nombre.trim() === perfil.nombre_completo}
            onClick={async () => {
              setOcupado('nombre');
              try {
                await actualizarMiNombre(nombre.trim());
                await recargar();
                toast.ok('Nombre actualizado.');
              } catch (e) {
                toast.error(e);
              } finally {
                setOcupado(null);
              }
            }}
          >
            Guardar nombre
          </Boton>
          <p className="text-xs text-slate-500">
            {session?.user.email} · {ETIQUETA_ROL[perfil.rol]}
          </p>
        </div>
        <div className="space-y-2">
          <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 6 caracteres.">
            <Entrada type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} />
          </Campo>
          <Boton
            tamano="sm"
            variante="secundario"
            cargando={ocupado === 'clave'}
            disabled={clave.length < 6}
            onClick={async () => {
              setOcupado('clave');
              try {
                const { error } = await supabase.auth.updateUser({ password: clave });
                if (error) throw error;
                setClave('');
                toast.ok('Contraseña actualizada.');
              } catch (e) {
                toast.error(e);
              } finally {
                setOcupado(null);
              }
            }}
          >
            Cambiar contraseña
          </Boton>
        </div>
      </div>
    </Tarjeta>
  );
}

function EstadoSistema() {
  const { enLinea, servidor, realtime, verificar } = useConexion();
  const fila = (l: string, ok: boolean, txt: string) => (
    <li className="flex items-center justify-between py-2 text-sm">
      <span className="text-slate-600">{l}</span>
      <Insignia color={ok ? 'verde' : 'ambar'}>{txt}</Insignia>
    </li>
  );
  return (
    <Tarjeta titulo="Estado del sistema" acciones={<Boton variante="secundario" tamano="sm" onClick={verificar}>Verificar ahora</Boton>}>
      <ul className="divide-y divide-slate-100">
        {fila('Conexión a internet', enLinea, enLinea ? 'En línea' : 'Sin conexión')}
        {fila('Servidor (Supabase)', servidor === 'ok', servidor === 'ok' ? 'Activo' : servidor === 'despertando' ? 'Despertando…' : servidor === 'verificando' ? 'Verificando…' : 'Sin respuesta')}
        {fila('Sincronización en vivo', realtime === 'conectado', realtime === 'conectado' ? 'Conectada' : 'Reconectando…')}
      </ul>
      <p className="mt-2 text-xs text-slate-500">La app registra un latido (keep-alive) al abrirse y cada 10 minutos; además, el cron de Netlify/GitHub evita que el proyecto gratuito se pause.</p>
    </Tarjeta>
  );
}
