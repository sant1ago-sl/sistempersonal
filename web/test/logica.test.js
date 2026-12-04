import test from 'node:test';
import assert from 'node:assert/strict';
import { modeloFinanciero } from '../config.js';
import { calcularMetricas, inicioVentana } from '../src/estadistica.js';
import { estadoSuscripcion, planDeCuotas, sumarMeses } from '../src/suscripciones.js';
import { avanzarRegla } from '../src/alertas.js';
import { motivoDescarte } from '../src/ingesta.js';

test('métricas: promedio, extremos, desviación muestral y porcentaje fuera', () => {
  const m = calcularMetricas([2, 4, 4, 4, 5, 5, 7, 9], { regla: { umbral_max: 5 }, esperadas: 10 });
  assert.equal(m.promedio, 5);
  assert.equal(m.minimo, 2);
  assert.equal(m.maximo, 9);
  assert.ok(Math.abs(m.desviacion - Math.sqrt(32 / 7)) < 1e-9);
  assert.equal(m.pctFuera, 25);
  assert.equal(m.completa, true); // 8 de 10 = 80 %
  assert.equal(calcularMetricas([1], { esperadas: 6 }).desviacion, null);
  assert.equal(calcularMetricas([], { esperadas: 6 }), null);
});

test('la ventana de 1 día empieza a medianoche de Perú', () => {
  const fecha = Date.parse('2027-03-02T03:00:00Z'); // 1 de marzo, 22:00 en Lima
  assert.equal(inicioVentana(fecha, 86400), Date.parse('2027-03-01T05:00:00Z'));
});

test('alerta: exige N lecturas seguidas y un valor aislado no basta', () => {
  const regla = { umbral_max: 40, consecutivas: 3 };
  let estado = { fuera: 0, dentro: 0 };
  const acciones = [41, 41, 30, 41, 41, 41, 30, 30, 30].map((v) => {
    estado = avanzarRegla(estado, v, regla);
    return estado.accion;
  });
  assert.deepEqual(acciones, [null, null, null, null, null, 'abrir', null, null, 'cerrar']);
  assert.equal(avanzarRegla({ fuera: 2, dentro: 0 }, 40, regla).accion, null); // igual al umbral no excede
  const bajo = { umbral_min: 92, umbral_max: null, consecutivas: 3 };
  assert.equal(avanzarRegla({ fuera: 2, dentro: 0 }, 85, bajo).accion, 'abrir');
});

test('descartes: rango físico, futuro y sensor desconocido', () => {
  const ahora = Date.parse('2027-01-10T12:00:00Z');
  const ok = { sensor: 'temperatura', valor: 25, fecha: ahora };
  assert.equal(motivoDescarte(ok, ahora), null);
  assert.match(motivoDescarte({ ...ok, valor: 500 }, ahora), /rango/);
  assert.match(motivoDescarte({ ...ok, fecha: ahora + 60_000 }, ahora), /futura/);
  assert.match(motivoDescarte({ ...ok, sensor: 'toString' }, ahora), /desconocido/);
  assert.match(motivoDescarte(null, ahora), /desconocido/);
  assert.match(motivoDescarte(ok, ahora, 'simulador'), /no corresponde/);
});

test('suscripción: 12 cuotas de S/ 37.50 que suman S/ 450', () => {
  const cuotas = planDeCuotas('2027-01-31');
  assert.equal(cuotas.length, 12);
  assert.ok(cuotas.every((c) => c.monto === 3750));
  assert.equal(cuotas.reduce((a, c) => a + c.monto, 0), 45000);
  assert.equal(cuotas[1].vence, '2027-02-28');
  assert.equal(cuotas[2].vence, '2027-03-31');
  assert.equal(sumarMeses('2027-01-15', 12), '2028-01-15');
});

test('suscripción: activa, con atraso, por vencer y vencida', () => {
  const fin = '2028-01-01';
  const pagada = [{ vence: '2027-01-01', pagada_en: '2027-01-01' }];
  const impaga = [{ vence: '2027-01-01', pagada_en: null }];
  assert.equal(estadoSuscripcion({ fin, cuotas: pagada }, '2027-06-01').estado, 'activa');
  assert.equal(estadoSuscripcion({ fin, cuotas: impaga }, '2027-01-01').estado, 'activa'); // vence hoy
  assert.equal(estadoSuscripcion({ fin, cuotas: impaga }, '2027-01-02').estado, 'con atraso');
  assert.equal(estadoSuscripcion({ fin, cuotas: pagada }, '2027-12-15').estado, 'por vencer');
  assert.equal(estadoSuscripcion({ fin, cuotas: pagada }, '2028-01-01').estado, 'vencida');
});

test('modelo financiero: la suma de los flujos coincide con el acumulado', () => {
  for (const filas of [modeloFinanciero.economico, modeloFinanciero.financiero]) {
    let suma = 0;
    for (const [, flujo, acumulado] of filas) {
      suma += Math.round(flujo * 100);
      assert.equal(suma, Math.round(acumulado * 100));
    }
  }
});
