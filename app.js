// Interfaz: servicios, reserva por pasos, ubicación y herramientas para agentes (WebMCP, p. ej. Claude en Chrome).
// Va aparte de escena.js para que todo funcione aunque el 3D no cargue; le avisa lo que se elige con el evento «reserva».
(function () {
  const R = window.Reservas;
  const B = R.BARBERIA;
  const $ = (s, n = document) => n.querySelector(s);
  const $$ = (s, n = document) => [...n.querySelectorAll(s)];
  const form = $('#reserva');
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- cartel ----------
  // Medidas en metros del local: escena.js cuelga ahí el neón, y aquí se calcula dónde cae en pantalla mientras carga.
  const CARTEL = window.CARTEL = { texto: 'Real Barber Shop', y: 3.42, z: 0.2, em: 0.68, camara: [0, 1.5, 8.5], mira: [0, 1.05, 0], fov: (vertical) => (vertical ? 68 : 52) };
  function ubicarCartel() {
    const alto = $('#escena').clientHeight;
    const [, cy, cz] = CARTEL.camara, [, my, mz] = CARTEL.mira;
    const largo = Math.hypot(my - cy, mz - cz), ay = (my - cy) / largo, az = (mz - cz) / largo;
    const foco = alto / 2 / Math.tan(CARTEL.fov(innerWidth < innerHeight) * Math.PI / 360);
    const enPantalla = (y, z) => {
      const dy = y - cy, dz = z - cz, metro = foco / (dy * ay + dz * az); // pixeles por metro a esa distancia
      return { metro, y: alto / 2 - (dz * ay - dy * az) * metro };
    };
    // en pantallas bajas la frase taparía la puerta: sube la fachada lo que falte (fracción del alto)
    CARTEL.sube = Math.min(0.14, Math.max(0, (enPantalla(0, CARTEL.z).y - $('.vereda').offsetTop) / alto));
    const c = $('#carga'), p = enPantalla(CARTEL.y, CARTEL.z);
    if (!c) return;
    c.style.setProperty('--em', `${CARTEL.em * p.metro}px`);
    c.style.setProperty('--y', `${p.y - CARTEL.sube * alto}px`);
  }
  ubicarCartel();
  addEventListener('resize', ubicarCartel);
  document.fonts.ready.then(ubicarCartel);

  // ---------- movimiento: todo entra con el mismo corte de navaja, en diagonal ----------
  function cortar(elementos, { paso = 70, dura = 620, atras = false } = {}) {
    elementos.forEach((el, i) => {
      if (quieto.matches) return;
      const w = el.offsetWidth, h = el.offsetHeight, k = h * 0.75, a = -h * 0.25, b = h * 1.3;
      const lado = (x) => `polygon(${-k}px ${a}px, ${x + k}px ${a}px, ${x}px ${b}px, ${-k}px ${b}px)`;
      const otro = (x) => `polygon(${x + k}px ${a}px, ${w + k}px ${a}px, ${w + k}px ${b}px, ${x}px ${b}px)`;
      const f = atras ? [otro(w), otro(-k)] : [lado(-2 * k), lado(w)];
      const t = { duration: dura, delay: i * paso, easing: 'cubic-bezier(0.65, 0, 0.2, 1)', fill: 'backwards' };
      el.animate({ clipPath: f }, t);
      if (el.classList.contains('corte')) el.animate({ transform: [`translateX(${-k}px) skewX(-31deg)`, `translateX(${w + k}px) skewX(-31deg)`], opacity: [0, 1, 1, 0] }, { ...t, pseudoElement: '::after' });
    });
  }
  // La portada tiene una sola entrada. Las demás secciones se revelan
  // directamente según su posición en pantalla (estilo.css).
  if (scrollY === 0 && !location.hash) cortar($$('.vereda .corte'), { paso: 80 });

  // ---------- estado de la reserva ----------
  const CLAVE = 'realbarber.reserva';
  const e = { paso: 'servicio', servicio: '', barbero: '', fecha: '', hora: '', con: '', cambia: null };
  const PASOS = [
    { id: 'servicio', nombre: 'Servicio', valor: () => (e.servicio ? R.servicio(e.servicio).nombre : '') },
    { id: 'barbero', nombre: 'Barbero', valor: () => (e.barbero ? (R.barbero(e.con || e.barbero) || { nombre: 'El que se libere' }).nombre : '') },
    { id: 'hora', nombre: 'Día y hora', valor: () => (e.hora ? `${diaCorto(e.fecha)}, ${e.hora}` : '') },
    { id: 'datos', nombre: 'Tus datos', valor: () => (e.paso === 'listo' ? pila(form.elements.nombre.value) : '') },
  ];
  const lugar = (paso) => { const i = PASOS.findIndex((p) => p.id === paso); return i < 0 ? PASOS.length : i; };
  const pendiente = () => (!e.servicio ? 'servicio' : !e.barbero ? 'barbero' : !e.hora ? 'hora' : 'datos');
  const diaCorto = (f) => R.aFecha(f).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric' }).replace(/[.,]/g, '');
  const pila = (nombre) => nombre.trim().split(/\s+/)[0]; // nombre de pila
  const oracion = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // Guardada solo en este teléfono o computador; se olvida cuando pasa la hora.
  function guardada() {
    try {
      const r = JSON.parse(localStorage.getItem(CLAVE));
      if (r && R.servicio(r.servicio) && R.barbero(r.con) && R.instante(r.fecha, r.hora) > new Date()) return r;
      localStorage.removeItem(CLAVE);
    } catch { /* sin almacenamiento: la reserva igual sale por WhatsApp */ }
    return null;
  }
  function guardar(r) {
    try { if (r) localStorage.setItem(CLAVE, JSON.stringify(r)); else localStorage.removeItem(CLAVE); } catch { /* ídem */ }
    pintarAcceso(r);
  }

  // La escena 3D sigue lo que se elige: a qué silla va la cámara, si ya es la elegida o solo se está mirando, y qué herramienta mira.
  function avisar(previa = {}) {
    const b = R.barbero(previa.barbero || e.con || e.barbero);
    window.reservaActual = { paso: e.paso, silla: b ? b.silla : 0, elegida: !(previa.barbero && b), herramienta: previa.herramienta || '' };
    dispatchEvent(new CustomEvent('reserva', { detail: window.reservaActual }));
  }

  // ---------- pintar ----------
  $('#lista-servicios').innerHTML = B.servicios
    .map((s) => `<li><a href="#reservar" data-servicio="${s.id}"><b>${s.nombre}</b><span class="precio">${R.pesos(s.precio)}</span><small>${s.detalle}. ${s.minutos}\u00a0min</small></a></li>`)
    .join('');
  $('#pasos').innerHTML = PASOS.map((p) => `<li><button type="button" data-ir="${p.id}"><span>${p.nombre}</span><b></b></button></li>`).join('');
  $('#op-servicios').innerHTML = B.servicios
    .map((s) => `<button type="button" class="fila" data-servicio="${s.id}"><b>${s.nombre}</b><span class="precio">${R.pesos(s.precio)}</span><small>${s.minutos} min. ${s.detalle}</small></button>`)
    .join('');

  function pintarBarberos() {
    const opciones = [{ id: R.CUALQUIERA, nombre: 'El primero que se libere' }, ...B.barberos];
    $('#op-barberos').innerHTML = opciones.map((b) => {
      const p = R.primera(e.servicio, b.id, R.ahora());
      return `<button type="button" class="fila" data-barbero="${b.id}" aria-pressed="${b.id === e.barbero}"${p ? '' : ' disabled'}><b>${b.nombre}</b>${b.silla ? `<span class="silla">Silla ${b.silla}</span>` : ''}<small>${p ? `Libre ${R.cuando(p.fecha, R.ahora())} a las ${p.hora}` : 'Sin horas estas semanas'}</small></button>`;
    }).join('');
  }

  function pintarDias() {
    const dias = R.calendario(e.servicio, e.barbero, R.ahora());
    const tope = Math.max(1, ...dias.map((d) => d.libres));
    $('#op-dias').innerHTML = dias.map((d, i) => {
      const f = R.aFecha(d.fecha);
      const mes = i === 0 || f.getDate() === 1 ? `<small>${f.toLocaleDateString('es-CL', { month: 'short' }).replace('.', '')}</small>` : '';
      const detalle = d.libres ? `${d.libres} ${d.libres === 1 ? 'hora libre' : 'horas libres'}` : d.pasado ? 'ya pasó' : d.abre ? 'sin horas' : 'cerrado';
      return `<label class="dia"><input type="radio" name="fecha" value="${d.fecha}" aria-label="${R.fechaLarga(d.fecha)}, ${detalle}"${d.libres ? '' : ' disabled'}${d.fecha === e.fecha ? ' checked' : ''}><span style="--n:${(d.libres / tope).toFixed(2)}">${mes}${f.getDate()}</span></label>`;
    }).join('');
  }

  function pintarHoras() {
    $('#op-horas').innerHTML = R.grilla(e.fecha, e.servicio, e.barbero, R.ahora())
      .map(({ hora, con }) => `<label class="azulejo"><input type="radio" name="hora" value="${hora}" aria-label="${hora}${con ? '' : ', ocupada'}"${con ? '' : ' disabled'}${hora === e.hora ? ' checked' : ''}><span>${hora}</span></label>`)
      .join('');
  }

  // Sugerencia de un toque, y lo que haya que explicar sobre la hora
  function pintarAviso(texto) {
    const p = R.primera(e.servicio, e.barbero, R.ahora());
    const caja = $('#aviso-hora');
    caja.textContent = texto || (!p ? 'No quedan horas estas semanas. Prueba con otro barbero. ' : e.cambia ? `Cambias tu hora del ${R.fechaLarga(e.cambia.fecha)} a las ${e.cambia.hora}. ` : '');
    const boton = (t, accion) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'enlace', textContent: t });
      b.addEventListener('click', accion);
      caja.append(b);
    };
    if (e.cambia) boton('Dejar la que tenía', () => mostrarGuardada(e.cambia));
    else if (p && !(p.fecha === e.fecha && p.hora === e.hora)) boton(`Lo más pronto: ${R.cuando(p.fecha, R.ahora())} a las ${p.hora}`, () => { elegirHora(p.fecha, p.hora); pintarDias(); pintarHoras(); pintarAviso(); });
  }

  let mostrado = 0;
  function pintarTotal() {
    const meta = e.servicio ? R.servicio(e.servicio).precio : 0, desde = mostrado, caja = $('#total');
    if (desde === meta) return;
    mostrado = meta;
    if (!desde || !meta || quieto.matches) { caja.textContent = meta ? R.pesos(meta) : ''; return; }
    const t0 = performance.now();
    (function rodar(t) {
      if (mostrado !== meta) return; // cambió otra vez mientras rodaba
      const k = Math.min(1, (t - t0) / 420);
      caja.textContent = R.pesos(Math.round((desde + (meta - desde) * (1 - (1 - k) ** 3)) / 100) * 100);
      if (k < 1) requestAnimationFrame(rodar);
    })(t0);
  }

  function pintarRiel() {
    const aqui = lugar(e.paso), hasta = lugar(pendiente());
    $$('#pasos button').forEach((b, i) => {
      const valor = PASOS[i].valor(), antes = b.lastElementChild.textContent;
      b.lastElementChild.textContent = valor;
      if (valor && valor !== antes) cortar([b.lastElementChild], { dura: 420 });
      b.parentElement.classList.toggle('hecho', !!valor);
      b.disabled = e.paso === 'listo' || i > hasta;
      if (i === aqui) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    $$('#op-servicios button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.servicio === e.servicio));
    const poste = $('.poste');
    poste.style.setProperty('--p', e.paso === 'listo' ? 1 : (aqui + 0.5) / PASOS.length);
    // el poste gira más rápido mientras se avanza
    poste.getAnimations({ subtree: true }).forEach((a) => { a.playbackRate = 5; setTimeout(() => { a.playbackRate = 1; }, 700); });
    pintarTotal();
    const continuar = $('#continuar');
    $('#cierre').hidden = e.paso === 'listo' || !e.servicio;
    continuar.hidden = !['hora', 'datos'].includes(e.paso);
    continuar.textContent = e.paso === 'datos' ? 'Confirmar por WhatsApp' : 'Continuar';
  }

  function irA(paso, { foco = true } = {}) {
    const atras = lugar(paso) < lugar(e.paso);
    e.paso = paso;
    if (paso === 'barbero') pintarBarberos();
    if (paso === 'hora') {
      if (!e.fecha || !R.horas(e.fecha, e.servicio, e.barbero, R.ahora()).length) e.fecha = (R.primera(e.servicio, e.barbero, R.ahora()) || { fecha: '' }).fecha;
      pintarDias();
      pintarHoras();
      pintarAviso();
    }
    $$('.paso').forEach((p) => { p.hidden = p.dataset.paso !== paso; });
    const hoja = $(`.paso[data-paso="${paso}"]`);
    $('#titulo-reserva').textContent = paso === 'listo' ? 'Tu hora' : 'Reserva tu hora';
    if (paso !== 'listo') cortar($$('h3, .fila, .aviso-hora, .cal-cabeza, .calendario, .azulejos, .campo, .nota', hoja).filter((el) => el.offsetWidth), { paso: 35, dura: 400, atras });
    pintarRiel();
    avisar();
    if (!foco) return;
    const titulo = $('h3', hoja);
    titulo.focus({ preventScroll: true });
    if (titulo.getBoundingClientRect().top < 70) $('#reservar').scrollIntoView(); // en pantallas chicas el paso nuevo parte más arriba
  }

  // ---------- elegir ----------
  // Si lo nuevo choca con la hora que ya estaba, la suelta y lo explica; después sigue con lo que falte.
  function revisarHora() {
    if (!e.hora || !e.servicio || !e.barbero) return '';
    const h = R.grilla(e.fecha, e.servicio, e.barbero, R.ahora()).find((x) => x.hora === e.hora);
    if (h && h.con) { e.con = h.con; return ''; }
    const perdida = e.hora;
    e.hora = e.con = '';
    return `Las ${perdida} no alcanzan con lo que elegiste. Toma otra hora. `;
  }
  function elegir(campo, valor, opciones) {
    e[campo] = valor;
    if (campo === 'barbero') e.con = '';
    const texto = revisarHora();
    irA(pendiente(), opciones);
    if (texto) pintarAviso(texto);
  }
  function elegirHora(fecha, hora) {
    e.fecha = fecha;
    e.hora = hora;
    e.con = hora ? R.grilla(fecha, e.servicio, e.barbero, R.ahora()).find((x) => x.hora === hora).con : '';
    pintarRiel();
    avisar();
  }

  $('#lista-servicios').addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-servicio]');
    if (!a) return;
    if (e.paso === 'listo') Object.assign(e, { cambia: guardada(), hora: '', con: '' }); // ya tenía una hora: esto la cambia, no la duplica
    elegir('servicio', a.dataset.servicio, { foco: false }); // el enlace hace el scroll
  });
  $('#op-servicios').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-servicio]');
    if (b) elegir('servicio', b.dataset.servicio);
  });
  $('#op-barberos').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-barbero]');
    if (b) elegir('barbero', b.dataset.barbero);
  });
  $('#pasos').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ir]');
    if (b && b.dataset.ir !== e.paso) irA(b.dataset.ir);
  });
  form.addEventListener('change', (ev) => {
    if (ev.target.name === 'fecha') {
      const sigue = R.horas(ev.target.value, e.servicio, e.barbero, R.ahora()).includes(e.hora);
      elegirHora(ev.target.value, sigue ? e.hora : '');
      pintarHoras();
      pintarAviso();
      cortar([$('#op-horas')], { dura: 380 });
    }
    if (ev.target.name === 'hora') { elegirHora(e.fecha, ev.target.value); pintarAviso(); }
  });

  // Mirar antes de elegir: la cámara se adelanta a la silla del barbero o a las herramientas del servicio
  const previa = (caja, dato, clave) => {
    const ver = (ev) => { const b = ev.target.closest(`[data-${dato}]`); if (b && !b.disabled) avisar({ [clave]: b.dataset[dato] }); };
    caja.addEventListener('pointerover', (ev) => { if (ev.pointerType === 'mouse') ver(ev); });
    caja.addEventListener('focusin', ver);
    caja.addEventListener('pointerleave', () => avisar());
    caja.addEventListener('focusout', () => avisar());
  };
  previa($('#op-barberos'), 'barbero', 'barbero');
  previa($('#lista-servicios'), 'servicio', 'herramienta');

  // ---------- datos y confirmación ----------
  const campos = { nombre: form.elements.nombre, telefono: form.elements.telefono };
  function marcar(errores) {
    for (const [k, campo] of Object.entries(campos)) {
      $(`#e-${k}`).textContent = errores[k] || '';
      if (errores[k]) campo.setAttribute('aria-invalid', 'true'); else campo.removeAttribute('aria-invalid');
    }
  }
  const reserva = () => ({ servicio: e.servicio, barbero: e.barbero, fecha: e.fecha, hora: e.hora, con: e.con, nombre: campos.nombre.value, telefono: campos.telefono.value });
  campos.telefono.addEventListener('input', (ev) => {
    const c = ev.target;
    if (c.selectionStart === c.value.length) c.value = R.telefonoBonito(c.value); // corrigiendo al medio no se toca el cursor
  });
  Object.entries(campos).forEach(([k, c]) => c.addEventListener('change', () => {
    if (k === 'telefono') c.value = R.telefonoBonito(c.value);
    if (c.value.trim()) marcar({ ...Object.fromEntries(Object.keys(campos).map((x) => [x, x === k ? '' : $(`#e-${x}`).textContent])), [k]: R.validar(reserva(), R.ahora())[k] });
  }));

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (e.paso === 'hora') {
      if (e.hora) irA('datos'); else pintarAviso('Elige una hora libre para seguir. ');
      return;
    }
    if (e.paso !== 'datos') return;
    const r = reserva(), errores = R.validar(r, R.ahora());
    marcar(errores);
    if (errores.servicio || errores.barbero) return irA(errores.servicio ? 'servicio' : 'barbero');
    if (errores.fecha || errores.hora) { // se le pasó la hora con la página abierta
      e.hora = e.con = '';
      irA('hora');
      return pintarAviso('Esa hora ya no está. Toma otra. ');
    }
    const mal = Object.keys(campos).find((k) => errores[k]);
    if (mal) return campos[mal].focus();
    r.nombre = r.nombre.trim();
    r.whatsapp = R.linkWhatsApp(R.mensaje(r, e.cambia));
    window.open(r.whatsapp, '_blank', 'noopener');
    e.cambia = null;
    guardar(r);
    mostrarGuardada(r, { nueva: true });
  });

  function mostrarGuardada(r, { nueva = false, foco = true } = {}) {
    Object.assign(e, { servicio: r.servicio, barbero: r.barbero, fecha: r.fecha, hora: r.hora, con: r.con, cambia: null });
    campos.nombre.value = r.nombre;
    campos.telefono.value = R.telefonoBonito(r.telefono);
    const s = R.servicio(r.servicio), b = R.barbero(r.con);
    $('#t-listo').textContent = `Listo, ${pila(r.nombre)}.`;
    const boleto = $('#boleto');
    boleto.innerHTML = '<p class="b-hora"></p><p class="b-dia"></p><dl></dl>';
    $('.b-hora', boleto).textContent = r.hora;
    $('.b-dia', boleto).textContent = oracion(R.fechaLarga(r.fecha));
    for (const [k, v] of [['Servicio', `${s.nombre}, ${s.minutos}\u00a0min`], ['Barbero', `${b.nombre}, silla ${b.silla}`], ['A nombre de', r.nombre], ['Total', R.pesos(s.precio)]]) {
      const fila = document.createElement('div');
      fila.append(Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v }));
      $('dl', boleto).append(fila);
    }
    $('#nota-listo').textContent = nueva
      ? 'Falta un paso: envía el mensaje que se abrió en WhatsApp. El local te confirma por ahí.'
      : 'Si ya enviaste el mensaje, el local te confirma por WhatsApp.';
    $('#abrir-whatsapp').href = r.whatsapp;
    $('#anular').textContent = 'Anular';
    irA('listo', { foco });
    if (!quieto.matches && nueva) boleto.animate({ transform: ['translateY(-102%)', 'translateY(0)'] }, { duration: 1300, easing: 'steps(13, end)', fill: 'backwards' }); // sale de a tirones, como de una boletera
  }

  $('#al-calendario').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([R.ics(guardada() || reserva())], { type: 'text/calendar' }));
    Object.assign(document.createElement('a'), { href: url, download: 'hora-real-barber-shop.ics' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  $('#cambiar').addEventListener('click', () => {
    const r = guardada() || reserva();
    Object.assign(e, { cambia: r, hora: '', con: '' });
    irA('hora');
  });
  let seguro = 0;
  $('#anular').addEventListener('click', (ev) => {
    const boton = ev.currentTarget;
    if (!seguro) {
      boton.textContent = 'Sí, anular mi hora';
      seguro = setTimeout(() => { seguro = 0; boton.textContent = 'Anular'; }, 5000);
      return;
    }
    clearTimeout(seguro);
    seguro = 0;
    window.open(R.linkWhatsApp(R.mensajeAnular(guardada() || reserva())), '_blank', 'noopener');
    guardar(null);
    Object.assign(e, { servicio: '', barbero: '', fecha: '', hora: '', con: '', cambia: null });
    irA('servicio');
    $('#voz').textContent = 'Tu hora salió de esta página. Envía el mensaje de WhatsApp para que el local la libere.';
  });

  // Con una hora tomada, los botones de la página llevan a ella
  function pintarAcceso(r) {
    $('#cta').textContent = r ? `Tu hora: ${`${diaCorto(r.fecha)}, ${r.hora}`.replace(/ /g, '\u00a0')}` : 'Reservar'; // si no cabe, se parte solo tras los dos puntos
    $('.vereda .boton').textContent = r ? 'Ver mi hora' : 'Reservar hora';
    const p = !r && R.primera(B.servicios[0].id, R.CUALQUIERA, R.ahora());
    $('#proxima').hidden = !p;
    if (p) $('#proxima').textContent = `Próxima hora libre: ${R.cuando(p.fecha, R.ahora())} a las ${p.hora}`;
  }
  $('#proxima').addEventListener('click', () => {
    const p = R.primera(B.servicios[0].id, R.CUALQUIERA, R.ahora());
    if (p) Object.assign(e, { barbero: R.CUALQUIERA, fecha: p.fecha, hora: p.hora, con: p.con });
    irA(pendiente(), { foco: false });
    $('#reservar').scrollIntoView();
  });

  // ---------- ubicación ----------
  $('#mapa').src = `https://www.google.com/maps?q=${encodeURIComponent(B.direccion)}&z=16&output=embed`;
  $('#como-llegar').href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(B.direccion)}`;
  $('#direccion').textContent = B.direccion;
  $('#horario').textContent = B.horarioTexto;
  $('#instagram').href = B.instagram;
  function pintarEstado() {
    const s = R.estado(R.ahora());
    $('#estado').textContent = s.texto;
    $('#estado').classList.toggle('abierto', s.abierto);
  }
  pintarEstado();
  setInterval(pintarEstado, 60000);

  // ---------- scroll ----------
  // En el celular la barra de abajo se esconde mientras se llena la reserva
  new IntersectionObserver(([en]) => document.body.classList.toggle('reservando', en.isIntersecting), { rootMargin: '-25% 0px' }).observe(form);
  // Al entrar se camina sobre las letras de la vereda: crecen y pasan por debajo en vez de subir con la página
  const vereda = $('.vereda');
  let ultimoPaso = -1;
  const caminar = () => {
    const paso = Math.max(0, Math.min(1, scrollY / innerHeight));
    if (paso === ultimoPaso) return;
    if (ultimoPaso === 0 && paso > 0) {
      for (const titulo of $$('.corte', vereda)) {
        for (const animacion of titulo.getAnimations({ subtree: true })) animacion.cancel();
      }
    }
    ultimoPaso = paso;
    vereda.style.setProperty('--paso', paso.toFixed(4));
    vereda.style.visibility = paso < 1 ? '' : 'hidden';
  };
  if (!quieto.matches) {
    caminar();
    addEventListener('scroll', caminar, { passive: true });
    addEventListener('resize', caminar);
    addEventListener('pageshow', caminar);
  }

  // ---------- inicio ----------
  const mia = guardada();
  pintarAcceso(mia);
  if (mia) mostrarGuardada(mia, { foco: false }); else { pintarRiel(); avisar(); }

  // ---------- WebMCP ----------
  // Agentes del navegador (Claude en Chrome u otros) consultan y preparan la reserva. Nunca se envía sola: la persona pulsa «Confirmar por WhatsApp».
  const mc = document.modelContext || navigator.modelContext; // Chrome lo movió de navigator a document
  if (!mc || typeof mc.registerTool !== 'function') return;
  const servicios = { type: 'string', enum: B.servicios.map((s) => s.id) };
  const barberos = { type: 'string', enum: [R.CUALQUIERA, ...B.barberos.map((b) => b.id)], description: `«${R.CUALQUIERA}» toma el primero libre` };
  const herramientas = [
    {
      name: 'ver_servicios',
      description: `Servicios con precio (CLP) y duración, barberos, dirección y horario de ${B.nombre}.`,
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => ({ servicios: B.servicios, barberos: B.barberos.map(({ id, nombre, silla }) => ({ id, nombre, silla })), direccion: B.direccion, horario: B.horarioTexto }),
    },
    {
      name: 'ver_horas_disponibles',
      description: 'Horas libres para un servicio. Sin fecha entrega cuántas quedan cada día y la más próxima; con fecha, la lista de horas de ese día.',
      inputSchema: { type: 'object', properties: { servicio: servicios, barbero: barberos, fecha: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['servicio'] },
      annotations: { readOnlyHint: true },
      execute: async ({ servicio, barbero = R.CUALQUIERA, fecha }) => (fecha
        ? { fecha, horas: R.horas(fecha, servicio, barbero, R.ahora()) }
        : { primera: R.primera(servicio, barbero, R.ahora()), dias: R.calendario(servicio, barbero, R.ahora()).filter((d) => d.libres).map((d) => ({ fecha: d.fecha, libres: d.libres })) }),
    },
    {
      name: 'preparar_reserva',
      description: 'Deja la reserva completa en la página, lista para revisar. No envía nada: la persona debe pulsar «Confirmar por WhatsApp».',
      inputSchema: {
        type: 'object',
        properties: { servicio: servicios, barbero: barberos, fecha: { type: 'string', description: 'YYYY-MM-DD' }, hora: { type: 'string', description: 'HH:MM, de ver_horas_disponibles' }, nombre: { type: 'string' }, telefono: { type: 'string', description: 'Celular chileno, ej. +56 9 1234 5678' } },
        required: ['servicio', 'fecha', 'hora', 'nombre', 'telefono'],
      },
      execute: async (d) => {
        const r = { barbero: R.CUALQUIERA, ...d };
        const errores = R.validar(r, R.ahora());
        if (Object.keys(errores).length) return { ok: false, errores };
        Object.assign(e, { servicio: r.servicio, barbero: r.barbero, cambia: guardada() });
        elegirHora(r.fecha, r.hora);
        campos.nombre.value = r.nombre.trim();
        campos.telefono.value = R.telefonoBonito(r.telefono);
        marcar({});
        irA('datos');
        $('#reservar').scrollIntoView();
        return { ok: true, reserva: R.mensaje(reserva()), siguiente: 'Pide a la persona que revise y pulse «Confirmar por WhatsApp».' };
      },
    },
  ];
  herramientas.forEach((h) => Promise.resolve().then(() => mc.registerTool(h)).catch((err) => console.warn('WebMCP:', h.name, err)));
})();
