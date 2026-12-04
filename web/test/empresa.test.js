import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirBase } from '../src/db.js';
import { asignarKit, crearKit, crearUsuario } from '../src/servicios.js';
import { automatizar, tablero } from '../src/empresa.js';

test('automatización: costos mensuales y cuotas vencidas, sin duplicar', () => {
  const db = abrirBase(':memory:');
  const cliente = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  const ahora = Date.parse('2027-03-15T12:00:00Z');
  asignarKit(db, crearKit(db, 'SP-0001').id, cliente, Date.parse('2027-01-10T12:00:00Z'));
  db.prepare('UPDATE suscripcion SET cobro_automatico = 1').run();

  // Enero, febrero y marzo: 7 costos fijos + nube cada mes; cuotas del 10/01, 10/02 y 10/03.
  assert.deepEqual(automatizar(db, '2027-03-15'), { cuotas: 3, costos: 24 });
  assert.deepEqual(automatizar(db, '2027-03-15'), { cuotas: 0, costos: 0 });

  const t = tablero(db, ahora);
  assert.equal(t.resumen.atrasado, 0);
  assert.equal(t.resumen.cobranza, 100);
  assert.equal(t.resumen.ingresos, 45000 + 10000 + 3 * 3750);
  assert.deepEqual(t.porMes.map((m) => m.mes), ['2027-01', '2027-02', '2027-03']);
  assert.equal(t.porMes.at(-1).acumulado, t.resumen.ingresos - t.resumen.egresos);
  assert.equal(t.porMes.reduce((a, m) => a + m.ingresos, 0), t.clientes[0].pagado);
});
