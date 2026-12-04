import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { abrirBase } from '../src/db.js';
import { crearServidor } from '../src/server.js';
import { crearUsuario } from '../src/servicios.js';
import { crearSimulador } from '../src/simulador.js';

async function preparar(t) {
  const db = abrirBase(':memory:');
  crearUsuario(db, { nombre: 'Admin', correo: 'a@x.pe', clave: 'clave-admin', rol: 'admin' });
  const simulador = crearSimulador(db);
  const servidor = crearServidor(db, { simulador });
  await new Promise((r) => servidor.listen(0, r));
  t.after(() => servidor.close());
  const base = `http://localhost:${servidor.address().port}`;
  const pedir = async (ruta, { cuerpo, token } = {}) => {
    const res = await fetch(base + ruta, {
      method: cuerpo ? 'POST' : 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { estado: res.status, datos: await res.json() };
  };
  const entrar = async (correo, clave) => (await pedir('/api/login', { cuerpo: { correo, clave } })).datos.token;
  return { db, simulador, pedir, entrar };
}

test('instalación: el cliente paga, el técnico instala y activa, y recién ahí empieza la suscripción', async (t) => {
  const { db, simulador, pedir, entrar } = await preparar(t);
  const admin = await entrar('a@x.pe', 'clave-admin');

  const nuevo = await pedir('/api/admin/instaladores', { token: admin, cuerpo: { nombre: 'Tito Técnico', correo: 'tito@x.pe' } });
  assert.equal(nuevo.estado, 200);
  const tito = await entrar('tito@x.pe', nuevo.datos.clave);
  const otro = (await pedir('/api/admin/instaladores', { token: admin, cuerpo: { nombre: 'Otro', correo: 'otro@x.pe' } })).datos;
  const otroToken = await entrar('otro@x.pe', otro.clave);

  const alta = (await pedir('/api/admin/altas', {
    token: admin, cuerpo: { nombre: 'Carla', correo: 'carla@x.pe', direccion: 'Av. Arequipa 123, Lima', cobroAutomatico: true },
  })).datos;
  const carla = await entrar('carla@x.pe', alta.clave);

  // Pagó, pero nada funciona todavía: sin equipos ni suscripción, con su instalación en espera.
  let yo = (await pedir('/api/yo', { token: carla })).datos;
  assert.deepEqual([yo.estaciones.length, yo.suscripciones.length, yo.orden.estado], [0, 0, 'pendiente']);
  let caja = (await pedir('/api/admin/tablero', { token: admin })).datos;
  assert.equal(caja.resumen.ingresos, 55000); // kit S/ 450 + instalación S/ 100
  assert.equal(caja.resumen.equipos, 0);

  // El técnico ve la orden y sus equipos por activar, pero no el correo del cliente.
  const lista = (await pedir('/api/instalador/ordenes', { token: tito })).datos.ordenes;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].direccion, 'Av. Arequipa 123, Lima');
  assert.equal(lista[0].correo, undefined);
  assert.deepEqual([lista[0].total, lista[0].listos, new Set(lista[0].equipos.map((e) => e.estado)).size], [5, 0, 1]);
  const ruta = `/api/instalador/ordenes/${lista[0].id}`;

  // Reglas del flujo.
  assert.equal((await pedir(`${ruta}/activar-todos`, { token: tito, cuerpo: {} })).estado, 409); // sin tomarla
  assert.equal((await pedir(`${ruta}/tomar`, { token: tito, cuerpo: {} })).estado, 200);
  assert.equal((await pedir(`${ruta}/tomar`, { token: otroToken, cuerpo: {} })).estado, 409); // ya es de Tito
  assert.equal((await pedir(`${ruta}/completar`, { token: tito, cuerpo: {} })).estado, 409); // nada activado
  const uno = lista[0].equipos[0].id;
  assert.equal((await pedir(`${ruta}/equipos/${uno}/activar`, { token: tito, cuerpo: {} })).estado, 200);
  assert.equal((await pedir(`${ruta}/equipos/999999/activar`, { token: tito, cuerpo: {} })).estado, 404);
  assert.equal((await pedir(`${ruta}/activar-todos`, { token: tito, cuerpo: {} })).estado, 200);
  const sinDatos = await pedir(`${ruta}/completar`, { token: tito, cuerpo: {} });
  assert.equal(sinDatos.estado, 409);
  assert.match(sinDatos.datos.error, /no envían datos/);

  simulador.paso(); // los equipos activados empiezan a enviar
  const enLinea = (await pedir('/api/instalador/ordenes', { token: tito })).datos.ordenes[0];
  assert.deepEqual([enLinea.listos, enLinea.total], [5, 5]);
  const hecho = await pedir(`${ruta}/completar`, { token: tito, cuerpo: {} });
  assert.equal(hecho.estado, 200);
  assert.equal((await pedir(`${ruta}/completar`, { token: tito, cuerpo: {} })).estado, 409); // ya está completada

  // Ahora sí: el cliente ve su kit, la suscripción empezó y la primera cuota se cobró sola.
  yo = (await pedir('/api/yo', { token: carla })).datos;
  assert.deepEqual([yo.estaciones.length, yo.suscripciones.length, yo.orden], [5, 1, null]);
  caja = (await pedir('/api/admin/tablero', { token: admin })).datos;
  assert.equal(caja.resumen.ingresos, 58750);
  assert.equal(caja.resumen.equiposEncendidos, 5);
  assert.equal(caja.ordenes[0].estado, 'completada');
  assert.equal(caja.egresosPorCategoria.find((e) => e.categoria === 'Materiales').monto, 11000);

  // Separación de roles: el técnico no ve al paciente ni la caja; el cliente no ve instalaciones.
  for (const ruta of ['/api/yo', '/api/admin/tablero', '/api/camara-en-vivo', '/api/reporte?dias=7']) {
    assert.equal((await pedir(ruta, { token: tito })).estado, 403, ruta);
  }
  assert.equal((await pedir('/api/instalador/ordenes', { token: carla })).estado, 403);
  assert.equal((await pedir('/api/instalador/ordenes', { token: admin })).estado, 403);
  assert.equal((await pedir('/api/instalador/ordenes')).estado, 401);
  assert.equal((await pedir('/api/admin/instaladores', { token: tito, cuerpo: { nombre: 'x', correo: 'x@x.pe' } })).estado, 403);

  // El administrador puede dejar una orden asignada; solo ese técnico la puede tomar.
  const diego = (await pedir('/api/admin/altas', {
    token: admin, cuerpo: { nombre: 'Diego', correo: 'diego@x.pe', direccion: 'Jr. Cusco 45, Lima' },
  })).datos;
  assert.ok(diego.ordenId);
  const ordenDiego = caja.ordenes.length && (await pedir('/api/admin/tablero', { token: admin })).datos.ordenes.find((o) => o.cliente === 'Diego');
  assert.equal((await pedir(`/api/admin/ordenes/${ordenDiego.id}/asignar`, { token: admin, cuerpo: { tecnicoId: otro.id } })).estado, 200);
  assert.equal((await pedir(`/api/instalador/ordenes/${ordenDiego.id}/tomar`, { token: tito, cuerpo: {} })).estado, 409);
  assert.equal((await pedir(`/api/instalador/ordenes/${ordenDiego.id}/tomar`, { token: otroToken, cuerpo: {} })).estado, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM suscripcion').get().n, 1); // Diego aún no tiene suscripción
});

test('una base anterior, sin rol instalador, se actualiza sin perder usuarios', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sp-migracion-'));
  try {
    const ruta = join(carpeta, 'vieja.db');
    const vieja = new DatabaseSync(ruta);
    vieja.exec(`CREATE TABLE usuario (
      id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, correo TEXT NOT NULL UNIQUE,
      clave TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('cliente','admin')),
      estado TEXT NOT NULL DEFAULT 'activo');
      CREATE TABLE sesion (token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuario(id), expira INTEGER NOT NULL);
      INSERT INTO usuario (nombre, correo, clave, rol) VALUES ('Ana', 'ana@x.pe', 'x', 'cliente');
      INSERT INTO sesion VALUES ('abc', 1, 99999999999999);`);
    vieja.close();

    const db = abrirBase(ruta);
    assert.deepEqual(db.prepare('SELECT nombre, rol FROM usuario').all().map((u) => ({ ...u })), [{ nombre: 'Ana', rol: 'cliente' }]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sesion').get().n, 1);
    crearUsuario(db, { nombre: 'Tito', correo: 'tito@x.pe', clave: 'clave-segura', rol: 'instalador' });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usuario').get().n, 2);
    db.close();
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
