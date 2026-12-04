import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirBase } from '../src/db.js';
import { crearServidor } from '../src/server.js';
import { crearKit, crearUsuario } from '../src/servicios.js';
import { crearSimulador } from '../src/simulador.js';

test('recorrido completo: registro, vinculación, ingesta, alerta y panel', async (t) => {
  const db = abrirBase(':memory:');
  crearUsuario(db, { nombre: 'Admin', correo: 'a@x.pe', clave: 'clave-admin', rol: 'admin' });
  const kit = crearKit(db, 'SP-TEST');
  const servidor = crearServidor(db, { simulador: crearSimulador(db) });
  await new Promise((r) => servidor.listen(0, r));
  t.after(() => servidor.close());
  const base = `http://localhost:${servidor.address().port}`;

  const pedir = async (ruta, { cuerpo, token, cabeceras } = {}) => {
    const res = await fetch(base + ruta, {
      method: cuerpo ? 'POST' : 'GET',
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...cabeceras },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { estado: res.status, datos: await res.json() };
  };

  const tramo = await fetch(`${base}/videos/cam1-caida.mp4`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(tramo.status, 206);
  assert.equal((await tramo.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(`${base}/videos/CREDITOS.md`)).status, 404);

  const { datos: { token } } = await pedir('/api/registro', {
    cuerpo: { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' },
  });
  const vinculo = { serie: 'SP-TEST', codigo: kit.codigoActivacion };
  assert.equal((await pedir('/api/kits/vincular', { token, cuerpo: { ...vinculo, codigo: 'MAL' } })).estado, 404);
  assert.equal((await pedir('/api/kits/vincular', { token, cuerpo: vinculo })).estado, 200);
  assert.equal((await pedir('/api/kits/vincular', { token, cuerpo: vinculo })).estado, 409);

  const [d] = kit.dispositivos;
  const cabeceras = { 'X-Device-Id': d.dispositivoId, 'X-Device-Key': d.clave };
  const ahora = Date.now();
  const lecturas = [3, 2, 1].map((i) => ({ sensor: 'temperatura', valor: 33, fecha: ahora - i * 10_000 }));

  assert.equal((await pedir('/api/ingesta', {
    cuerpo: { lecturas }, cabeceras: { ...cabeceras, 'X-Device-Key': 'otra' },
  })).estado, 401);
  assert.deepEqual((await pedir('/api/ingesta', { cuerpo: { lecturas }, cabeceras })).datos,
    { aceptadas: 3, descartadas: 0 });
  assert.deepEqual((await pedir('/api/ingesta', { cuerpo: { lecturas }, cabeceras })).datos,
    { aceptadas: 0, descartadas: 3 });

  const yo = (await pedir('/api/yo', { token })).datos;
  assert.equal(yo.alertas.length, 1);
  assert.equal(yo.alertas[0].estado, 'abierta');
  assert.equal(yo.estaciones.length, 5); // 2 IoT, simulador y 2 cámaras
  const iot1 = yo.estaciones.find((e) => e.nombre === 'Estación IoT 1');
  assert.equal(iot1.conectada, true);
  assert.equal(iot1.nivel, 'advertencia');
  assert.equal(iot1.sensores[0].dia.maximo, 33);
  assert.equal(iot1.sensores[0].serie.length, 3);
  assert.equal(yo.estaciones.find((e) => e.nombre === 'Estación IoT 2').conectada, false);

  const ruta = `/api/historial?estacion=${iot1.id}&sensor=temperatura&rango=6h`;
  const { puntos } = (await pedir(ruta, { token })).datos;
  assert.equal(puntos.reduce((a, p) => a + p.lecturas, 0), 3);
  assert.equal((await pedir(ruta.replace('6h', 'toString'), { token })).estado, 400);

  const atender = `/api/alertas/${yo.alertas[0].id}/atender`;
  assert.equal((await pedir(atender, { token, cuerpo: {} })).estado, 200);
  assert.ok((await pedir('/api/yo', { token })).datos.alertas[0].atendida_en);
  assert.equal(yo.suscripciones[0].cuotas.length, 12);

  // Un cliente no entra al panel ni ve datos de otro.
  assert.equal((await pedir('/api/admin/tablero', { token })).estado, 403);
  const otro = (await pedir('/api/registro', {
    cuerpo: { nombre: 'Beto', correo: 'beto@x.pe', clave: 'clave-segura' },
  })).datos.token;
  const ajeno = (await pedir('/api/yo', { token: otro })).datos;
  assert.deepEqual([ajeno.alertas, ajeno.estaciones, ajeno.suscripciones], [[], [], []]);
  assert.equal((await pedir(atender, { token: otro, cuerpo: {} })).estado, 404);
  const medico = yo.estaciones.find((e) => e.tipo === 'simulador');
  const simular = (quien, escenario) => pedir(`/api/estaciones/${medico.id}/escenario`, { token: quien, cuerpo: { escenario } });
  assert.equal((await simular(token, 'infarto')).estado, 200);
  assert.equal((await simular(token, 'falla')).estado, 400); // ese escenario es de las estaciones IoT
  assert.equal((await simular(otro, 'normal')).estado, 404); // no puede tocar equipos ajenos

  const abiertas = async () => (await pedir('/api/yo', { token })).datos.alertas.filter((a) => a.estado === 'abierta').length;
  assert.equal(await abiertas(), 1);
  await pedir('/api/alarmas/quitar', { token: otro, cuerpo: {} });
  assert.equal(await abiertas(), 1); // otro cliente no quita alarmas ajenas
  assert.equal((await pedir('/api/alarmas/quitar', { token, cuerpo: {} })).estado, 200);
  assert.equal(await abiertas(), 0);
  assert.equal((await pedir(ruta, { token: otro })).estado, 404);

  const reporte = (await pedir('/api/reporte?dias=30', { token })).datos;
  assert.deepEqual(reporte.signos.map((x) => x.sensor), ['frecuencia', 'spo2', 'presion_sis', 'presion_dia', 'temp_corporal']);
  assert.equal((await pedir('/api/reporte?dias=5', { token })).estado, 400);
  assert.equal((await pedir('/api/reporte?dias=30', { token: otro })).estado, 404);

  const admin = (await pedir('/api/login', { cuerpo: { correo: 'a@x.pe', clave: 'clave-admin' } })).datos.token;
  // La empresa no puede ver datos clínicos, alertas ni cámaras, ni usar la simulación.
  assert.equal((await pedir('/api/yo', { token: admin })).estado, 403);
  assert.equal((await pedir('/api/reporte?dias=30', { token: admin })).estado, 403);
  assert.equal((await pedir(`/api/estaciones/${medico.id}/escenario`, { token: admin, cuerpo: { escenario: 'infarto' } })).estado, 403);
  assert.equal((await pedir(`/api/admin/estaciones/${medico.id}/escenario`, { token: admin, cuerpo: { escenario: 'infarto' } })).estado, 404);

  assert.equal((await pedir('/api/alarmas/quitar', { token: admin, cuerpo: {} })).estado, 403);
  assert.equal((await pedir('/api/admin/alarmas/quitar', { token: admin, cuerpo: {} })).estado, 404);

  const tab = async () => (await pedir('/api/admin/tablero', { token: admin })).datos;
  assert.doesNotMatch(JSON.stringify({ ...(await tab()), reglas: [] }), /"valor"|"serie":\[|lecturas/);
  const ana = (await tab()).clientes.find((c) => c.nombre === 'Ana');
  assert.equal(ana.equipos, 5);
  assert.equal(ana.pagado, 55000); // kit + instalación

  const ficha = async () => (await pedir(`/api/admin/clientes/${ana.id}`, { token: admin })).datos;
  const cuota = (await ficha()).suscripciones[0].cuotas[0].id;
  const pagar = () => pedir(`/api/admin/cuotas/${cuota}/pagar`, { token: admin, cuerpo: {} });
  assert.equal((await pagar()).estado, 200);
  assert.equal((await pagar()).estado, 409);
  assert.equal((await ficha()).pagos.length, 3);

  // Apagar un equipo: el cliente lo ve apagado, sin datos, y el equipo ya no puede enviar ni simular.
  const activar = (activa) => pedir(`/api/admin/estaciones/${iot1.id}/activar`, { token: admin, cuerpo: { activa } });
  assert.equal((await activar(false)).estado, 200);
  const apagado = (await pedir('/api/yo', { token })).datos.estaciones.find((e) => e.id === iot1.id);
  assert.deepEqual([apagado.apagado, apagado.conectada, apagado.sensores[0].serie.length], [true, false, 0]);
  assert.equal((await pedir('/api/ingesta', { cuerpo: { lecturas }, cabeceras })).estado, 403);
  assert.equal((await pedir(`/api/estaciones/${iot1.id}/escenario`, { token, cuerpo: { escenario: 'falla' } })).estado, 409);
  assert.equal((await activar(true)).estado, 200);

  // Apagar todos los equipos de un cliente de una vez.
  const todos = (activa) => pedir(`/api/admin/clientes/${ana.id}/equipos`, { token: admin, cuerpo: { activa } });
  await todos(false);
  assert.ok((await pedir('/api/yo', { token })).datos.estaciones.every((e) => e.apagado));
  assert.equal((await tab()).resumen.equiposEncendidos, 0);
  await todos(true);
  assert.equal((await tab()).resumen.equiposEncendidos, 5);

  assert.equal((await tab()).resumen.ingresos, 58750);
  const egreso = { fecha: '2026-11-27', categoria: 'Otros', concepto: 'Prueba', monto: '150.50' };
  assert.equal((await pedir('/api/admin/egresos', { token: admin, cuerpo: egreso })).estado, 200);
  assert.equal((await pedir('/api/admin/egresos', { token: admin, cuerpo: { ...egreso, monto: '-5' } })).estado, 400);
  assert.equal((await tab()).resumen.egresos, 26050);

  // Alta en un paso: usa el siguiente kit, cobra el kit y la instalación, y deja una orden para el técnico.
  const alta = await pedir('/api/admin/altas', {
    token: admin, cuerpo: { nombre: 'Carla', correo: 'carla@x.pe', direccion: 'Av. Arequipa 123, Lima' },
  });
  assert.equal(alta.estado, 200);
  assert.match(alta.datos.serie, /^SP-\d{4}$/);
  assert.equal((await pedir('/api/admin/altas', { token: admin, cuerpo: { nombre: 'Sin dirección', correo: 'sd@x.pe' } })).estado, 400);
  assert.equal((await pedir('/api/login', { cuerpo: { correo: 'carla@x.pe', clave: alta.datos.clave } })).estado, 200);
  const carla = (await tab()).clientes.find((c) => c.nombre === 'Carla');
  assert.deepEqual([carla.suscripcion, carla.pagado, carla.equipos], ['instalación pendiente', 55000, 0]);
  assert.equal((await pedir('/api/admin/tablero', { token })).estado, 403);
});
