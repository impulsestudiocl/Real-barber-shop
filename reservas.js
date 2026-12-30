// Reservas de Real Barber Shop: datos del local, agenda y reglas de horas. Sin dependencias (navegador y node:test).
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Reservas = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  // PENDIENTE: confirmar con el local todo este bloque. WhatsApp, dirección, horario, servicios, precios y barberos son de ejemplo.
  const BARBERIA = {
    nombre: 'Real Barber Shop',
    instagram: 'https://www.instagram.com/realbarbershop.bellavista/',
    whatsapp: '56900000000',
    direccion: 'Barrio Bellavista, Santiago',
    horario: { dias: [1, 2, 3, 4, 5, 6], abre: '10:00', cierra: '20:00' }, // dias: 0 = domingo
    horarioTexto: 'Lunes a sábado, 10:00\u00a0a\u00a020:00',
    feriados: ['01-01', '05-01', '09-18', '09-19', '12-25'], // irrenunciables: el comercio cierra
    paso: 30, // minutos entre horas ofrecidas
    anticipacion: 60, // minutos mínimos para reservar el mismo día
    semanas: 3, // semanas que muestra el calendario, desde la actual
    agendaDeEjemplo: true, // citas inventadas (ver `citas`); con una agenda real va en false
    servicios: [
      { id: 'corte', nombre: 'Corte', detalle: 'Tijera o máquina, lavado y peinado', minutos: 45, precio: 12000 },
      { id: 'barba', nombre: 'Barba', detalle: 'Perfilado con navaja y toalla caliente', minutos: 30, precio: 8000 },
      { id: 'corte-barba', nombre: 'Corte + barba', detalle: 'El servicio completo', minutos: 75, precio: 18000 },
      { id: 'afeitado', nombre: 'Afeitado clásico', detalle: 'Navaja, espuma caliente y toalla', minutos: 30, precio: 10000 },
    ],
    barberos: [ // silla: número en el local 3D (1 a 4 a la izquierda, 5 y 6 a la derecha)
      { id: 'matias', nombre: 'Matías', silla: 1, dias: [1, 2, 3, 4, 5, 6] },
      { id: 'bastian', nombre: 'Bastián', silla: 3, dias: [2, 3, 4, 5, 6] },
      { id: 'diego', nombre: 'Diego', silla: 5, dias: [1, 2, 4, 5, 6] },
      { id: 'nico', nombre: 'Nico', silla: 6, dias: [1, 2, 3, 5, 6] },
    ],
  };
  const CUALQUIERA = 'cualquiera';
  const ZONA = 'America/Santiago';

  // ---------- fechas ----------
  const pad = (n) => String(n).padStart(2, '0');
  const aMin = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
  const aHora = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const aFecha = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && iso(aFecha(s)) === s; // descarta 2026-02-31
  const mas = (fecha, dias) => { const d = aFecha(fecha); d.setDate(d.getDate() + dias); return iso(d); };
  const relojEn = (zona, d) => d.toLocaleString('sv-SE', { timeZone: zona }).replace(' ', 'T'); // 2026-12-30T17:05:00
  const ahora = () => new Date(relojEn(ZONA, new Date())); // la hora del local, aunque el teléfono esté en otro huso
  const fechaLarga = (f) => aFecha(f).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  // «hoy», «mañana» o «el jueves 7», según cuándo se lea
  function cuando(fecha, ref) {
    const hoy = iso(ref);
    if (fecha === hoy) return 'hoy';
    if (fecha === mas(hoy, 1)) return 'mañana';
    return 'el ' + aFecha(fecha).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric' }).replace(',', '');
  }

  const servicio = (id) => BARBERIA.servicios.find((s) => s.id === id);
  const barbero = (id) => BARBERIA.barberos.find((b) => b.id === id);
  const abre = (fecha) => BARBERIA.horario.dias.includes(aFecha(fecha).getDay()) && !BARBERIA.feriados.includes(fecha.slice(5));

  // ---------- agenda ----------
  // Lehmer: siempre el mismo resultado para el mismo texto
  function azarDe(texto) {
    let n = 7;
    for (const c of texto) n = (n * 31 + c.charCodeAt(0)) % 2147483647;
    return () => (n = (n * 48271) % 2147483647) / 2147483647;
  }

  // Tramos ocupados [desde, hasta) en minutos. Aquí se conecta la agenda real del local.
  // shortcut: sin servidor las citas son inventadas (fijas por día y barbero); el local confirma por WhatsApp.
  function citas(fecha, barberoId) {
    if (!BARBERIA.agendaDeEjemplo) return [];
    const azar = azarDe(fecha + barberoId);
    azar(); azar();
    const sabado = aFecha(fecha).getDay() === 6;
    const lista = [];
    for (let m = aMin(BARBERIA.horario.abre); m < aMin(BARBERIA.horario.cierra);) {
      const demanda = (m < 780 ? 0.3 : m < 1020 ? 0.42 : 0.62) + (sabado ? 0.18 : 0); // tardes y sábados se llenan primero
      const largo = azar() < demanda ? 30 * (1 + Math.floor(azar() * 3)) : 0;
      if (largo) lista.push([m, m + largo]);
      m += largo || 30;
    }
    return lista;
  }

  function atiende(barberoId, fecha, m, minutos) {
    const b = barbero(barberoId);
    return !!b && b.dias.includes(aFecha(fecha).getDay()) && !citas(fecha, barberoId).some(([a, z]) => m < z && m + minutos > a);
  }

  // Todas las horas del día en orden fijo. `con`: el barbero que te atendería, o null si no se puede tomar.
  function grilla(fecha, servicioId, barberoId, ref) {
    const s = servicio(servicioId);
    if (!s || !esFecha(fecha) || !abre(fecha) || fecha < iso(ref)) return [];
    const cierra = aMin(BARBERIA.horario.cierra);
    const minimo = fecha === iso(ref) ? ref.getHours() * 60 + ref.getMinutes() + BARBERIA.anticipacion : 0;
    const lista = [];
    for (let m = aMin(BARBERIA.horario.abre); m < cierra; m += BARBERIA.paso) {
      const hora = aHora(m);
      let con = null;
      if (m >= minimo && m + s.minutos <= cierra) {
        const orden = barberoId && barberoId !== CUALQUIERA
          ? [barberoId]
          : BARBERIA.barberos.map((b) => [azarDe(fecha + hora + b.id)(), b.id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); // reparte entre todos
        con = orden.find((id) => atiende(id, fecha, m, s.minutos)) || null;
      }
      lista.push({ hora, con });
    }
    return lista;
  }
  const horas = (fecha, servicioId, barberoId, ref) => grilla(fecha, servicioId, barberoId, ref).filter((h) => h.con).map((h) => h.hora);

  // Semanas completas de lunes a domingo. `libres`: horas que quedan ese día (0 = pasado, cerrado o lleno).
  function calendario(servicioId, barberoId, ref) {
    const hoy = iso(ref);
    const lunes = mas(hoy, -((ref.getDay() + 6) % 7));
    return Array.from({ length: BARBERIA.semanas * 7 }, (_, i) => {
      const fecha = mas(lunes, i);
      return { fecha, pasado: fecha < hoy, abre: abre(fecha), libres: horas(fecha, servicioId, barberoId, ref).length };
    });
  }

  function primera(servicioId, barberoId, ref) {
    for (const d of calendario(servicioId, barberoId, ref)) {
      const h = d.libres && grilla(d.fecha, servicioId, barberoId, ref).find((x) => x.con);
      if (h) return { fecha: d.fecha, hora: h.hora, con: h.con };
    }
    return null;
  }

  function estado(ref) {
    const h = BARBERIA.horario;
    const m = ref.getHours() * 60 + ref.getMinutes();
    const hoy = iso(ref);
    if (abre(hoy) && m >= aMin(h.abre) && m < aMin(h.cierra)) return { abierto: true, texto: `Abierto ahora, cierra a las ${h.cierra}` };
    let f = abre(hoy) && m < aMin(h.abre) ? hoy : mas(hoy, 1);
    while (!abre(f)) f = mas(f, 1);
    return { abierto: false, texto: `Cerrado ahora, abre ${cuando(f, ref)} a las ${h.abre}` };
  }

  // ---------- datos de la persona ----------
  // Celular chileno normalizado a +569XXXXXXXX, o null.
  function telefono(t) {
    const n = String(t || '').replace(/\D/g, '').replace(/^56/, '');
    return /^9\d{8}$/.test(n) ? '+56' + n : null;
  }
  // 9 1234 5678, también a medio escribir
  const telefonoBonito = (t) => String(t || '').replace(/\D/g, '').replace(/^56(?=9)/, '').slice(0, 9).replace(/^(\d)(\d{1,4})?(\d{1,4})?$/, (_, a, b, c) => [a, b, c].filter(Boolean).join(' '));

  // Un mensaje por campo con problema; objeto vacío si está todo bien.
  function validar(r, ref) {
    const e = {};
    if (!servicio(r.servicio)) e.servicio = 'Elige un servicio.';
    if (r.barbero !== CUALQUIERA && !barbero(r.barbero)) e.barbero = 'Elige un barbero, o el primero que se libere.';
    if (!e.servicio && !e.barbero) {
      const libres = horas(r.fecha, r.servicio, r.barbero, ref);
      if (!libres.length) e.fecha = 'Elige un día con horas libres.';
      else if (!libres.includes(r.hora)) e.hora = 'Elige una hora libre.';
    }
    if (!String(r.nombre || '').trim()) e.nombre = 'Escribe tu nombre.';
    if (!telefono(r.telefono)) e.telefono = 'Escribe los 9 números de tu celular, partiendo con 9.';
    return e;
  }

  const pesos = (n) => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  // ---------- avisos ----------
  // `r.con` es el barbero asignado; `antes`, la reserva que esta reemplaza.
  function mensaje(r, antes) {
    const s = servicio(r.servicio);
    const b = barbero(r.con);
    return [
      antes
        ? `Hola ${BARBERIA.nombre}, quiero cambiar mi hora del ${fechaLarga(antes.fecha)} a las ${antes.hora} por esta:`
        : `Hola ${BARBERIA.nombre}, quiero reservar una hora:`,
      `Servicio: ${s.nombre} (${pesos(s.precio)}, ${s.minutos} min)`,
      `Barbero: ${b.nombre}`,
      `Día: ${fechaLarga(r.fecha)}`,
      `Hora: ${r.hora}`,
      `Nombre: ${String(r.nombre).trim()}`,
      `Teléfono: ${telefono(r.telefono)}`,
    ].join('\n');
  }
  const mensajeAnular = (r) => `Hola ${BARBERIA.nombre}, quiero anular mi hora del ${fechaLarga(r.fecha)} a las ${r.hora} con ${barbero(r.con).nombre}, a nombre de ${String(r.nombre).trim()}.`;
  const linkWhatsApp = (texto) => `https://wa.me/${BARBERIA.whatsapp}?text=${encodeURIComponent(texto)}`;

  // Instante real (UTC) de una hora del local; el huso de Santiago cambia entre invierno y verano.
  function instante(fecha, hora) {
    const comoUtc = new Date(`${fecha}T${hora}:00Z`);
    const desfase = new Date(relojEn(ZONA, comoUtc) + 'Z') - comoUtc;
    return new Date(comoUtc - desfase);
  }

  // Archivo de calendario (iCalendar), con aviso una hora antes.
  function ics(r) {
    const s = servicio(r.servicio);
    const inicio = instante(r.fecha, r.hora);
    const utc = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const limpio = (t) => t.replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Real Barber Shop//Reservas//ES', 'BEGIN:VEVENT',
      `UID:${r.fecha}-${r.hora.replace(':', '')}-${r.con}@realbarber`,
      `DTSTAMP:${utc(new Date())}`,
      `DTSTART:${utc(inicio)}`,
      `DTEND:${utc(new Date(+inicio + s.minutos * 60000))}`,
      `SUMMARY:${limpio(`${s.nombre} con ${barbero(r.con).nombre}`)}`,
      `LOCATION:${limpio(`${BARBERIA.nombre}, ${BARBERIA.direccion}`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT1H', `DESCRIPTION:${limpio(`Tu hora en ${BARBERIA.nombre}`)}`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
  }

  return {
    BARBERIA, CUALQUIERA, ahora, iso, aFecha, fechaLarga, cuando, servicio, barbero, citas, grilla, horas, calendario, primera, estado,
    telefono, telefonoBonito, validar, pesos, mensaje, mensajeAnular, linkWhatsApp, instante, ics,
  };
});
