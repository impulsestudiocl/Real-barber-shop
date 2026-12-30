const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./reservas.js');

const lunes = new Date(2026, 11, 21, 9, 0); // lunes 21-12-2026, 09:00
const sinCitas = (f) => { R.BARBERIA.agendaDeEjemplo = false; try { f(); } finally { R.BARBERIA.agendaDeEjemplo = true; } };

test('horas: horario, duración y anticipación', () => sinCitas(() => {
  const corte = R.horas('2026-12-21', 'corte', 'matias', lunes);
  assert.equal(corte[0], '10:00');
  assert.equal(corte.at(-1), '19:00'); // 45 min: 19:30 se pasa de las 20:00
  assert.equal(R.horas('2026-12-21', 'corte-barba', 'matias', lunes).at(-1), '18:30'); // 75 min
  assert.equal(R.horas('2026-12-21', 'barba', 'matias', new Date(2026, 11, 21, 15, 10))[0], '16:30'); // 15:10 + 60 min
  assert.deepEqual(R.horas('2026-12-19', 'corte', 'matias', lunes), []); // pasado
  assert.deepEqual(R.horas('2026-12-27', 'corte', 'matias', lunes), []); // domingo
  assert.deepEqual(R.horas('2026-12-25', 'corte', 'matias', lunes), []); // feriado irrenunciable
  assert.deepEqual(R.horas('2027-01-01', 'corte', R.CUALQUIERA, lunes), []);
  assert.deepEqual(R.horas('2026-02-31', 'corte', 'matias', lunes), []);
  assert.deepEqual(R.horas('2026-12-22', 'no-existe', 'matias', lunes), []);
  assert.deepEqual(R.horas('2026-12-22', 'corte', 'no-existe', lunes), []);
  assert.deepEqual(R.horas('2026-12-21', 'corte', 'bastian', lunes), []); // no trabaja los lunes
}));

test('grilla: mismas horas todos los días, tomadas o no', () => {
  const a = R.grilla('2026-12-22', 'corte', 'matias', lunes);
  const b = R.grilla('2026-12-26', 'barba', R.CUALQUIERA, lunes);
  assert.equal(a.length, 20);
  assert.deepEqual(a.map((h) => h.hora), b.map((h) => h.hora));
});

test('agenda: fija por día, y una hora libre nunca pisa una cita', () => {
  assert.deepEqual(R.citas('2026-12-22', 'matias'), R.citas('2026-12-22', 'matias'));
  let libres = 0, tomadas = 0;
  for (const b of R.BARBERIA.barberos) for (const d of R.calendario('corte-barba', b.id, lunes)) for (const h of R.grilla(d.fecha, 'corte-barba', b.id, lunes)) {
    if (!h.con) { tomadas++; continue; }
    libres++;
    const [hh, mm] = h.hora.split(':').map(Number), m = hh * 60 + mm;
    assert.ok(R.citas(d.fecha, b.id).every(([a, z]) => m + 75 <= a || m >= z), `${b.id} ${d.fecha} ${h.hora}`);
  }
  assert.ok(libres > 50 && tomadas > 50, `libres ${libres}, tomadas ${tomadas}`);
});

test('cualquiera: ofrece lo que tenga libre al menos un barbero y dice cuál', () => {
  for (const { hora, con } of R.grilla('2026-12-22', 'corte', R.CUALQUIERA, lunes)) {
    const quienes = R.BARBERIA.barberos.filter((b) => R.horas('2026-12-22', 'corte', b.id, lunes).includes(hora)).map((b) => b.id);
    if (con) assert.ok(quienes.includes(con)); else assert.deepEqual(quienes, []);
  }
});

test('calendario y primera hora', () => {
  const c = R.calendario('corte', R.CUALQUIERA, new Date(2026, 11, 30, 17, 10)); // miércoles
  assert.equal(c.length, 21);
  assert.equal(c[0].fecha, '2026-12-28');
  assert.ok(c[0].pasado && c[0].libres === 0);
  assert.equal(c[4].fecha, '2027-01-01');
  assert.equal(c[4].abre, false);
  const p = R.primera('barba', 'diego', lunes);
  assert.ok(R.horas(p.fecha, 'barba', 'diego', lunes)[0] === p.hora && p.con === 'diego');
  sinCitas(() => assert.deepEqual(R.primera('corte', 'matias', new Date(2026, 11, 24, 19, 30)), { fecha: '2026-12-26', hora: '10:00', con: 'matias' })); // salta Navidad
});

test('estado y cuándo', () => {
  assert.equal(R.estado(new Date(2026, 11, 30, 17, 0)).texto, 'Abierto ahora, cierra a las 20:00');
  assert.equal(R.estado(new Date(2026, 11, 30, 8, 0)).texto, 'Cerrado ahora, abre hoy a las 10:00');
  assert.equal(R.estado(new Date(2026, 11, 31, 21, 0)).texto, 'Cerrado ahora, abre el sábado 2 a las 10:00'); // salta el 1 de enero
  assert.equal(R.cuando('2027-01-01', new Date(2026, 11, 31)), 'mañana');
});

test('validar y teléfono', () => {
  const hora = R.horas('2026-12-22', 'corte', 'matias', lunes)[0];
  const ok = { servicio: 'corte', barbero: 'matias', fecha: '2026-12-22', hora, nombre: 'Ana', telefono: '9 1111 2222' };
  assert.deepEqual(R.validar(ok, lunes), {});
  assert.deepEqual(Object.keys(R.validar({ ...ok, hora: '11:15' }, lunes)), ['hora']);
  assert.deepEqual(Object.keys(R.validar({ ...ok, fecha: '2026-12-27' }, lunes)), ['fecha']);
  assert.deepEqual(Object.keys(R.validar({ ...ok, nombre: '  ' }, lunes)), ['nombre']);
  assert.deepEqual(Object.keys(R.validar({}, lunes)), ['servicio', 'barbero', 'nombre', 'telefono']);
  assert.equal(R.telefono('+56 9 1111 2222'), '+56911112222');
  assert.equal(R.telefono('912345678'), '+56912345678');
  assert.equal(R.telefono('2 2222 3333'), null);
  assert.equal(R.telefonoBonito('+56912345678'), '9 1234 5678');
  assert.equal(R.telefonoBonito('91234'), '9 1234');
  assert.equal(R.telefonoBonito('912345'), '9 1234 5');
  assert.equal(R.telefonoBonito(''), '');
});

test('mensajes y link de WhatsApp', () => {
  const r = { servicio: 'corte-barba', con: 'bastian', fecha: '2026-12-22', hora: '11:30', nombre: ' Ana ', telefono: '+56 9 1111 2222' };
  const m = R.mensaje(r);
  assert.match(m, /quiero reservar/);
  assert.match(m, /Corte \+ barba \(\$18\.000, 75 min\)/);
  assert.match(m, /Barbero: Bastián/);
  assert.match(m, /22 de diciembre/);
  assert.match(m, /Hora: 11:30/);
  assert.match(m, /Nombre: Ana\n/);
  assert.match(R.mensaje(r, { fecha: '2026-12-21', hora: '10:00' }), /cambiar mi hora del lunes 21 de diciembre a las 10:00/);
  assert.match(R.mensajeAnular(r), /anular mi hora del martes 22 de diciembre a las 11:30 con Bastián, a nombre de Ana\./);
  assert.ok(R.linkWhatsApp(m).startsWith(`https://wa.me/${R.BARBERIA.whatsapp}?text=Hola%20`));
  assert.equal(R.pesos(8000), '$8.000');
  assert.equal(R.pesos(124950), '$124.950');
});

test('calendario del teléfono: hora de Santiago en verano e invierno', () => {
  assert.equal(R.instante('2026-12-22', '11:30').toISOString(), '2026-12-22T14:30:00.000Z'); // UTC-3
  assert.equal(R.instante('2026-07-01', '11:30').toISOString(), '2026-07-01T15:30:00.000Z'); // UTC-4
  const t = R.ics({ servicio: 'corte', con: 'nico', fecha: '2026-12-22', hora: '11:30' });
  assert.match(t, /DTSTART:20261222T143000Z\r\nDTEND:20261222T151500Z/);
  assert.match(t, /SUMMARY:Corte con Nico\r\n/);
  assert.match(t, /LOCATION:Real Barber Shop\\, Barrio Bellavista\\, Santiago/);
});
