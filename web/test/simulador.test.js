import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirBase } from '../src/db.js';
import { asignarKit, crearKit, crearUsuario, estacionesEnVivo, listarAlertas, quitarAlarmas } from '../src/servicios.js';
import { crearSimulador } from '../src/simulador.js';

test('simulador: el infarto simulado abre alarmas, el paro vuelve a avisar,, la normalidad las cierra y se puede desconectar', () => {
  const db = abrirBase(':memory:');
  const cliente = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  asignarKit(db, crearKit(db, 'SP-SIM').id, cliente);
  const sim = crearSimulador(db);
  let ahora = Date.now() - 200_000;
  const avanzar = (n) => { for (let i = 0; i < n; i++) sim.paso((ahora += 2000)); };
  const medico = () => estacionesEnVivo(db, cliente, ahora).find((e) => e.tipo === 'simulador');
  const abiertas = () => listarAlertas(db, cliente).filter((a) => a.estado === 'abierta');

  avanzar(3);
  assert.equal(abiertas().length, 0);
  assert.equal(medico().sensores.length, 5);

  sim.fijar(medico().id, 'infarto');
  avanzar(5); // 10 s de demo
  const criticas = () => abiertas().filter((a) => a.severidad === 'critica');
  assert.equal(criticas().length, 2); // frecuencia alta y SpO2 baja
  assert.equal(medico().nivel, 'critica');
  const alta = criticas().find((a) => a.mensaje.startsWith('Frecuencia'));
  assert.match(alta.mensaje, /sobre 120/);

  sim.fijar(medico().id, 'paro');
  avanzar(5);
  const baja = criticas().find((a) => a.mensaje.startsWith('Frecuencia'));
  assert.match(baja.mensaje, /bajo 50/);
  assert.notEqual(baja.id, alta.id); // alarma nueva, sin atender
  assert.equal(medico().sensores[0].serie.at(-1).valor, 0);

  sim.fijar(medico().id, 'normal');
  avanzar(25);
  assert.equal(abiertas().length, 0);

  sim.fijar(medico().id, 'desconectada');
  avanzar(6);
  assert.equal(medico().conectada, false);
});

test('cámara: una caída abre alarma crítica y al ponerse de pie se cierra', () => {
  const db = abrirBase(':memory:');
  const cliente = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  asignarKit(db, crearKit(db, 'SP-CAM').id, cliente);
  const sim = crearSimulador(db);
  let ahora = Date.now() - 100_000;
  const avanzar = (n) => { for (let i = 0; i < n; i++) sim.paso((ahora += 2000)); };
  const camaras = estacionesEnVivo(db, cliente, ahora).filter((e) => e.tipo === 'camara');
  assert.equal(camaras.length, 2);
  const abiertas = () => listarAlertas(db, cliente).filter((a) => a.estado === 'abierta');

  avanzar(3);
  sim.fijar(camaras[0].id, 'caida');
  avanzar(2);
  assert.equal(abiertas().length, 1);
  assert.equal(abiertas()[0].mensaje, 'Posible caída del paciente detectada');
  assert.equal(abiertas()[0].severidad, 'critica');
  assert.equal(abiertas()[0].estacion, camaras[0].nombre);

  sim.fijar(camaras[0].id, 'normal');
  avanzar(2);
  assert.equal(abiertas().length, 0);
});

test('cada situación simulada alarma en su nivel: preventiva o crítica', () => {
  const db = abrirBase(':memory:');
  const cliente = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  asignarKit(db, crearKit(db, 'SP-NIV').id, cliente);
  const sim = crearSimulador(db);
  let ahora = Date.now() - 600_000;
  const avanzar = (n) => { for (let i = 0; i < n; i++) sim.paso((ahora += 2000)); };
  avanzar(3);
  const id = estacionesEnVivo(db, cliente, ahora).find((e) => e.tipo === 'simulador').id;

  const esperado = {
    pulso_elevado: 'advertencia', presion_elevada: 'advertencia', febricula: 'advertencia', oxigeno_bajo: 'advertencia',
    infarto: 'critica', paro: 'critica', bradicardia: 'critica', hipoxia: 'critica',
    crisis_hipertensiva: 'critica', fiebre_alta: 'critica',
  };
  for (const [escenario, nivel] of Object.entries(esperado)) {
    sim.fijar(id, escenario);
    avanzar(8);
    const abiertas = listarAlertas(db, cliente).filter((a) => a.estado === 'abierta');
    const peor = abiertas.some((a) => a.severidad === 'critica') ? 'critica' : abiertas.length ? 'advertencia' : 'ninguna';
    assert.equal(peor, nivel, escenario);
    sim.restablecer(id);
    quitarAlarmas(db, id);
    avanzar(4);
    assert.equal(listarAlertas(db, cliente).filter((a) => a.estado === 'abierta').length, 0, `${escenario}: vuelta a la normalidad`);
  }
});
