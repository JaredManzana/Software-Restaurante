/* Conexión con Supabase: los datos se guardan en internet y todos los equipos se actualizan solos.
   Con ?demo al final de la dirección se abre la versión de muestra, que no toca los datos reales.
   La clave «publishable» puede ser pública: los permisos los pone la base de datos (supabase/preparar.sql). */
const NUBE_URL = 'https://xlnszybrltycglxzgoev.supabase.co';
const NUBE_KEY = 'sb_publishable_5DxVUE-qK7MNBDFlBjOZDA_xNi1k9DY';

if (!new URLSearchParams(location.search).has('demo')) conectarNube();

function conectarNube() {
  const db = window.supabase?.createClient(NUBE_URL, NUBE_KEY);
  const COLA = 'pos-cola';
  const correo = u => u.trim().toLowerCase() + '@restaurante.app';
  const ajustesBase = seed().settings;
  let filas = new Map();     // lo que hay en la base: "tipo|id" -> JSON
  let base = new Map();      // cómo estaba S la última vez, para saber qué cambió
  let usuarios = [], listo = false, enviando = false, canal = null, espera = 0, reintento = 0;
  let cola = [];             // cambios que todavía no llegaron a internet
  try { cola = JSON.parse(localStorage.getItem(COLA)) || []; } catch (e) {}
  const guardarCola = () => { try { localStorage.setItem(COLA, JSON.stringify(cola)); } catch (e) {} };

  /* ---------- Pasar de filas a los datos de la página, y al revés ---------- */
  function armar() {
    const de = tipo => [...filas].filter(([k]) => k.startsWith(tipo + '|')).map(([, v]) => JSON.parse(v));
    const uno = k => filas.has(k) ? JSON.parse(filas.get(k)) : {};
    const por = c => (a, b) => (a[c] || 0) - (b[c] || 0);
    const menu = {entradas:[], segundos:[], carta:[], bebidas:[]};
    de('producto').sort(por('_i')).forEach(({_lista, _i, ...x}) => menu[_lista]?.push(x));
    const turnos = de('turno').sort(por('abre'));
    const abierto = turnos.find(t => t._abierto);
    const historial = turnos.filter(t => !t._abierto);
    if (abierto) delete abierto._abierto;
    return {
      v:2, seq:0, settings:{...ajustesBase, ...uno('config|ajustes')}, menu,
      plano:{w:720, h:800, ...uno('config|plano'), items:de('mesa').sort(por('_i')).map(({_i, ...x}) => x)},
      orders:de('orden').sort(por('n')), pagos:de('pago').sort(por('t')), log:de('log').sort(por('t')),
      caja:{actual:abierto || null, historial}, users:usuarios.map(u => ({...u})),
    };
  }
  function desarmar(s) {
    const m = new Map(), pon = (tipo, id, d) => m.set(tipo + '|' + id, JSON.stringify(d));
    s.orders.forEach(o => pon('orden', o.id, o));
    s.pagos.forEach(p => pon('pago', p.id, p));
    s.log.forEach(l => pon('log', l.id, l));
    s.caja.historial.forEach(t => pon('turno', t.id, t));
    if (s.caja.actual) pon('turno', s.caja.actual.id, {...s.caja.actual, _abierto:true});
    Object.entries(s.menu).forEach(([lista, l]) => l.forEach((x, i) => pon('producto', x.id, {...x, _lista:lista, _i:i})));
    s.plano.items.forEach((x, i) => pon('mesa', x.id, {...x, _i:i}));
    pon('config', 'ajustes', s.settings);
    pon('config', 'plano', {w:s.plano.w, h:s.plano.h});
    return m;
  }

  /* ---------- Guardar ---------- */
  save = () => {
    if (!listo) return;
    const ahora = desarmar(S);
    for (const [k, v] of ahora) if (base.get(k) !== v) { cola.push({k, v, nuevo:!base.has(k)}); filas.set(k, v); }
    // Pedidos, cobros y movimientos nunca se borran
    for (const k of base.keys()) if (!ahora.has(k) && /^(producto|mesa)\|/.test(k)) { cola.push({k, v:null}); filas.delete(k); }
    base = ahora; guardarCola(); enviar();
  };

  async function enviar() {
    if (enviando || !listo) return;
    enviando = true; clearTimeout(reintento);
    let rechazado = false;
    while (cola.length) {
      const {k, v, nuevo} = cola[0], i = k.indexOf('|'), llave = {tipo:k.slice(0, i), id:k.slice(i + 1)};
      const t = () => db.from('registros');
      let r;
      if (v === null) r = await t().delete().match(llave);
      else if (nuevo) {
        r = await t().insert({...llave, data:JSON.parse(v)});
        if (r.error?.code === '23505') r = await t().update({data:JSON.parse(v)}).match(llave);
      } else r = await t().update({data:JSON.parse(v)}).match(llave);
      if (r.error && (!r.error.code || r.error.code.startsWith('PGRST3'))) {   // sin internet o sesión por renovar
        toast('Sin conexión. Los cambios se enviarán cuando vuelva el internet.', 'err');
        reintento = setTimeout(enviar, 8000);
        break;
      }
      if (r.error) rechazado = true;
      cola.shift(); guardarCola();
    }
    enviando = false;
    if (rechazado) { toast('La base de datos no aceptó un cambio.', 'err'); cargar().catch(() => {}); }
  }

  /* ---------- Traer ---------- */
  async function cargar() {
    const p = await db.from('perfiles').select('id,usuario,nombre,rol,activo,foto').order('creado');
    if (p.error) throw p.error;
    const todo = new Map();
    for (let desde = 0; ; desde += 1000) {
      const r = await db.from('registros').select('tipo,id,data').order('tipo').order('id').range(desde, desde + 999);
      if (r.error) throw r.error;
      r.data.forEach(f => todo.set(f.tipo + '|' + f.id, JSON.stringify(f.data)));
      if (r.data.length < 1000) break;
    }
    usuarios = p.data; filas = todo;
    cola.forEach(({k, v}) => v === null ? filas.delete(k) : filas.set(k, v));
    aplicar();
  }
  function aplicar() {
    if (drag) return pronto();
    const antes = S; S = armar(); base = desarmar(S);
    if (!listo) return;
    if (ui.role && yo() && !yo().activo) { db.auth.signOut(); pantallaEntrada(); return toast('El gerente inhabilitó tu cuenta.', 'err'); }
    if (ui.role) notifyDiff(antes, S);
    const escribiendo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (!escribiendo) render();
    if (ui.dlg && ['mesa', 'more'].includes(ui.dlg.kind)) renderDlg();
  }
  function pronto() { clearTimeout(espera); espera = setTimeout(aplicar, 150); }
  const refrescar = () => { if (listo) { enviar(); cargar().catch(() => {}); } };

  function escuchar() {
    if (canal) db.removeChannel(canal);
    canal = db.channel('pos')
      .on('postgres_changes', {event:'*', schema:'public', table:'registros'}, c => {
        const borrado = c.eventType === 'DELETE', f = borrado ? c.old : c.new, k = f.tipo + '|' + f.id;
        if (cola.some(x => x.k === k)) return;
        if (borrado) filas.delete(k); else filas.set(k, JSON.stringify(f.data));
        pronto();
      })
      .on('postgres_changes', {event:'*', schema:'public', table:'perfiles'}, refrescar)
      .subscribe(estado => { if (estado === 'SUBSCRIBED') refrescar(); });
  }
  addEventListener('online', refrescar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescar(); });

  /* ---------- Entrar y salir ---------- */
  function pantallaEntrada() {
    listo = false; if (canal) { db.removeChannel(canal); canal = null; }
    filas = new Map(); usuarios = []; S = armar();
    ui.role = ui.user = null; ui.draft = null; ui.anim = true;
    sessionStorage.removeItem('uid2'); closeDlg(); render(); scrollTo(0, 0);
  }
  async function arrancar(reciente) {
    const {data:{session}} = await db.auth.getSession();
    if (!session) return;
    await cargar();
    const u = usuarios.find(x => x.id === session.user.id);
    if (!u || !u.activo) { await db.auth.signOut(); pantallaEntrada(); return toast('Esa cuenta no tiene acceso.', 'err'); }
    listo = true;
    ui.user = u.id; ui.role = u.rol; ui.anim = true;
    if (reciente || !tabsOf(u.rol).includes(ui.tab)) ui.tab = tabsOf(u.rol)[0];
    sessionStorage.setItem('uid2', u.id); sessionStorage.setItem('tab2', ui.tab);
    if (!filas.has('config|ajustes')) {
      if (u.rol === 'gerente') estrenar();
      else toast('Primero tiene que entrar el gerente una vez.', 'err');
    }
    if (reciente) { logMov('sesion', 'Entró al sistema'); save(); }
    render(); enviar(); escuchar();
  }
  // La primera vez: carta y croquis de ejemplo, sin ventas inventadas
  function estrenar() {
    const m = seed();
    m.plano.items.forEach(x => { if (x.t === 'mesa') x.sucia = false; });
    S.settings = m.settings; S.menu = m.menu; S.plano = m.plano;
    base.delete('config|ajustes'); base.delete('config|plano');
    save();
  }
  const fallo = e => {
    console.error(e);
    toast(e?.code === 'PGRST205' || e?.code === '42P01' ? 'La base de datos todavía no está preparada.' : 'No se pudo conectar. Revisa el internet y recarga.', 'err');
  };

  Object.assign(A, {
    entrar: async () => {
      if (!db) return toast('Sin internet. Recarga la página cuando vuelva.', 'err');
      const n = $('#l-user').value.trim(), c = $('#l-pass').value;
      if (!n || !c) return toast('Escribe tu usuario y tu contraseña.', 'err');
      const {error} = await db.auth.signInWithPassword({email:correo(n), password:c});
      if (error) return toast(error.status === 400 ? 'Usuario o contraseña incorrectos.' : 'No se pudo conectar. Revisa el internet.', 'err');
      await arrancar(true);
    },
    logout: async () => {
      logMov('sesion', 'Cerró sesión'); save(); await enviar();
      await db.auth.signOut(); pantallaEntrada();
    },
    cambiarClave: async () => {
      const a = $('#p-old').value, n = $('#p-new').value;
      if (n.length < 6) return toast('La nueva debe tener al menos 6 caracteres.', 'err');
      if ((await db.auth.signInWithPassword({email:correo(yo().usuario), password:a})).error) return toast('La contraseña actual no es esa.', 'err');
      if ((await db.auth.updateUser({password:n})).error) return toast('No se pudo cambiar. Prueba con otra contraseña.', 'err');
      logMov('ajuste', 'Cambió su contraseña'); save(); renderDlg(); toast('Contraseña cambiada');
    },
    crearCuenta: async () => {
      if (ui.role !== 'gerente') return;
      const nombre = $('#n-nombre').value.trim(), usuario = $('#n-user').value.trim().toLowerCase(), clave = $('#n-pass').value, rol = $('#n-rol').value;
      if (!nombre || !usuario) return toast('Falta el nombre o el usuario.', 'err');
      const {error} = await db.rpc('crear_cuenta', {p_usuario:usuario, p_clave:clave, p_nombre:nombre, p_rol:rol});
      if (error) return toast(error.code === 'P0001' ? error.message : 'No se pudo crear la cuenta.', 'err');
      logMov('ajuste', `Creó la cuenta de ${nombre} (${ROLES[rol].l})`); save();
      await cargar(); toast(`Cuenta de ${nombre} creada`);
    },
    claveOk: async d => {
      if (ui.role !== 'gerente') return;
      const u = S.users.find(x => x.id === d.u), n = $('#c-clave').value;
      if (n.length < 6) return toast('Debe tener al menos 6 caracteres.', 'err');
      const {error} = await db.rpc('cambiar_clave', {p_id:u.id, p_clave:n});
      if (error) return toast(error.code === 'P0001' ? error.message : 'No se pudo cambiar.', 'err');
      ui.claveU = null; logMov('ajuste', `Cambió la contraseña de ${u.nombre}`); save(); render(); toast(`Contraseña de ${u.nombre} cambiada`);
    },
    cambiarRol: async d => {
      if (ui.role !== 'gerente' || d.u === ui.user || !ROLES[d.rol]) return;
      const u = S.users.find(x => x.id === d.u);
      const {error} = await db.from('perfiles').update({rol:d.rol}).eq('id', u.id);
      if (error) { render(); return toast('No se pudo cambiar el puesto.', 'err'); }
      logMov('ajuste', `Cambió el puesto de ${u.nombre} a ${ROLES[d.rol].l}`); save();
      await cargar(); toast(`${u.nombre} ahora es ${ROLES[d.rol].l}`);
    },
    activar: async d => {
      if (ui.role !== 'gerente' || d.u === ui.user) return;
      const u = S.users.find(x => x.id === d.u), activo = !u.activo;
      const {error} = await db.from('perfiles').update({activo}).eq('id', u.id);
      if (error) return toast('No se pudo cambiar la cuenta.', 'err');
      logMov('ajuste', `${activo ? 'Activó' : 'Desactivó'} la cuenta de ${u.nombre}`); save(); await cargar();
    },
    reset: () => toast('Con los datos reales no se puede reiniciar.', 'err'),
  });
  // Mientras se habla con internet, pantalla de carga para que no se toque nada
  async function ocupado(texto, tarea) {
    cargando(texto);
    const tarda = setTimeout(() => { cargando(); toast('Está tardando mucho. Revisa el internet.', 'err'); }, 20000);
    try { return await tarea(); }
    catch (e) { fallo(e); }
    finally { clearTimeout(tarda); cargando(); }
  }
  Object.entries({entrar:'Entrando…', logout:'Cerrando sesión…', crearCuenta:'Creando la cuenta…', cambiarClave:'Cambiando la contraseña…', claveOk:'Cambiando la contraseña…', cambiarRol:'Cambiando el puesto…', activar:'Guardando…'})
    .forEach(([accion, texto]) => { const f = A[accion]; A[accion] = (...a) => ocupado(texto, () => f(...a)); });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.fotoPerfil && t.files[0]) resizeImg(t.files[0], 240, async url => {
      if ((await db.rpc('mi_foto', {p_foto:url})).error) return toast('No se pudo guardar la foto.', 'err');
      cargar().catch(() => {});
    });
  });

  // El número de pedido lo da la base, para que dos celulares nunca repitan uno
  siguienteNumero = async () => {
    const {data, error} = await ocupado('Enviando el pedido…', () => db.rpc('siguiente_numero')) || {error:true};
    if (error) { toast('Sin internet: el pedido no se envió. Inténtalo de nuevo.', 'err'); return null; }
    return data;
  };
  load = () => S;
  document.head.insertAdjacentHTML('beforeend', '<style>[data-a="reset"]{display:none!important}</style>');

  pantallaEntrada();
  if (db) ocupado('Abriendo el sistema…', () => arrancar(false)); else { cargando(); toast('Este navegador no deja conectar. Recarga o abre la página en Chrome.', 'err'); }
}
