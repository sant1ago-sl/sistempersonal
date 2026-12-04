import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirBase } from '../src/db.js';
import { crearServidor } from '../src/server.js';
import { asignarKit, crearKit, crearUsuario } from '../src/servicios.js';
import { crearSimulador } from '../src/simulador.js';

test('cámara del celular: cada cliente ve solo su video y la empresa no lo ve', async (t) => {
  const db = abrirBase(':memory:');
  crearUsuario(db, { nombre: 'Admin', correo: 'a@x.pe', clave: 'clave-admin', rol: 'admin' });
  crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  crearUsuario(db, { nombre: 'Beto', correo: 'beto@x.pe', clave: 'clave-segura' });
  const servidor = crearServidor(db);
  await new Promise((r) => servidor.listen(0, r));
  t.after(() => servidor.close());
  const base = `http://localhost:${servidor.address().port}`;

  const entrar = async (correo, clave) => (await (await fetch(`${base}/api/login`, {
    method: 'POST', body: JSON.stringify({ correo, clave }),
  })).json()).token;
  const [admin, ana, beto] = [await entrar('a@x.pe', 'clave-admin'), await entrar('ana@x.pe', 'clave-segura'), await entrar('beto@x.pe', 'clave-segura')];
  const enviar = (token, cuerpo) => fetch(`${base}/api/camara-en-vivo`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: cuerpo,
  });
  const ver = (token) => fetch(`${base}/api/camara-en-vivo`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  assert.equal((await ver(ana)).status, 204); // aún sin video
  assert.equal((await enviar(ana, jpeg)).status, 200);

  const recibido = await ver(ana);
  assert.equal(recibido.status, 200);
  assert.equal(recibido.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await recibido.arrayBuffer()), jpeg);

  assert.equal((await ver(beto)).status, 204); // otro cliente no ve el video de Ana
  assert.equal((await ver(admin)).status, 403); // la empresa no ve cámaras
  assert.equal((await enviar(admin, jpeg)).status, 403);
  assert.equal((await ver()).status, 401);

  assert.equal((await enviar(ana, Buffer.from('no soy una imagen'))).status, 400);
  assert.equal((await enviar(ana, Buffer.alloc(2_100_000, 0xff))).status, 413);
});

test('cámara con esqueleto: la caída detectada dispara una sola alarma y no se repite mientras siga en el suelo', async (t) => {
  const db = abrirBase(':memory:');
  const clienteId = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  asignarKit(db, crearKit(db, 'SP-CAM1').id, clienteId);
  const simulador = crearSimulador(db);
  simulador.paso();
  const servidor = crearServidor(db, { simulador });
  await new Promise((r) => servidor.listen(0, r));
  t.after(() => servidor.close());
  const base = `http://localhost:${servidor.address().port}`;
  const { token } = await (await fetch(`${base}/api/login`, {
    method: 'POST', body: JSON.stringify({ correo: 'ana@x.pe', clave: 'clave-segura' }),
  })).json();
  const auth = { Authorization: `Bearer ${token}` };
  const crudo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const dibujado = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  const analizar = (estado, postura = 'acostado', cuerpo = dibujado, personas = 1) => fetch(`${base}/api/camara-en-vivo/analisis`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'image/jpeg', 'X-Estado': estado, 'X-Postura': postura, 'X-Personas': String(personas) },
    body: cuerpo,
  });
  const camara = async () => (await (await fetch(`${base}/api/yo`, { headers: auth })).json()).estaciones.find((e) => e.tipo === 'camara');
  const alertasCamara = async () => (await (await fetch(`${base}/api/yo`, { headers: auth })).json()).alertas;

  await fetch(`${base}/api/camara-en-vivo`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: crudo });

  // El celular manda el cuadro sin girar, con la indicación de cómo girarlo.
  const giro = await fetch(`${base}/api/camara-en-vivo`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg', 'X-Rotacion': '90', 'X-Espejo': '1' }, body: crudo,
  });
  assert.equal(giro.status, 200);
  const conGiro = await fetch(`${base}/api/camara-en-vivo?original=1`, { headers: auth });
  assert.deepEqual([conGiro.headers.get('x-rotacion'), conGiro.headers.get('x-espejo')], ['90', '1']);
  const mala = await fetch(`${base}/api/camara-en-vivo`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg', 'X-Rotacion': '45' }, body: crudo,
  });
  assert.equal(mala.status, 400);
  await fetch(`${base}/api/camara-en-vivo`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: crudo });

  // Sin análisis llega el cuadro original, marcado como no analizado.
  let vista = await fetch(`${base}/api/camara-en-vivo`, { headers: auth });
  assert.equal(vista.headers.get('x-analisis'), 'no');
  assert.deepEqual(Buffer.from(await vista.arrayBuffer()), crudo);

  assert.equal((await analizar('normal', 'de_pie')).status, 200);
  vista = await fetch(`${base}/api/camara-en-vivo`, { headers: auth });
  assert.deepEqual([vista.headers.get('x-analisis'), vista.headers.get('x-postura')], ['si', 'de_pie']);
  assert.equal(vista.headers.get('x-personas'), '1');
  assert.equal((await analizar('normal', 'de_pie', dibujado, 3)).status, 200); // una casa con tres personas
  vista = await fetch(`${base}/api/camara-en-vivo`, { headers: auth });
  assert.equal(vista.headers.get('x-personas'), '3');
  assert.deepEqual(Buffer.from(await vista.arrayBuffer()), dibujado);
  const original = await fetch(`${base}/api/camara-en-vivo?original=1`, { headers: auth });
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), crudo); // el programa de Python siempre recibe el original
  assert.equal((await camara()).escenario, 'normal');

  assert.equal((await analizar('verificando')).status, 200); // posible caída: todavía no hay alarma
  assert.equal((await camara()).escenario, 'normal');

  assert.equal((await analizar('caida')).status, 200);
  assert.equal((await camara()).escenario, 'caida');
  simulador.paso();
  simulador.paso();
  assert.ok((await alertasCamara()).some((a) => a.severidad === 'critica' && a.estado === 'abierta'));

  // La familia quita la alarma; la persona sigue en el suelo y el programa sigue diciendo "caída": no vuelve a sonar.
  await fetch(`${base}/api/alarmas/quitar`, { method: 'POST', headers: auth, body: '{}' });
  assert.equal((await analizar('caida')).status, 200);
  assert.equal((await camara()).escenario, 'normal');

  // Entradas inválidas y otros roles.
  assert.equal((await analizar('normal', 'parcial')).status, 200); // solo se ve la parte de arriba
  assert.equal((await analizar('caida', 'volando')).status, 400);
  assert.equal((await analizar('caida', 'acostado', dibujado, 99)).status, 400);
  assert.equal((await analizar('caida', 'acostado', dibujado, -1)).status, 400);
  assert.equal((await analizar('caida', 'acostado', dibujado, 1.5)).status, 400);
  assert.equal((await analizar('explotando')).status, 400);
  assert.equal((await analizar('caida', 'acostado', Buffer.from('no soy imagen'))).status, 400);
  const sinSesion = await fetch(`${base}/api/camara-en-vivo/analisis`, { method: 'POST', body: dibujado });
  assert.equal(sinSesion.status, 401);
});

test('puntos del esqueleto: se validan, se devuelven frescos y disparan una sola alarma', async (t) => {
  const db = abrirBase(':memory:');
  const clienteId = crearUsuario(db, { nombre: 'Ana', correo: 'ana@x.pe', clave: 'clave-segura' });
  asignarKit(db, crearKit(db, 'SP-PTS1').id, clienteId);
  crearUsuario(db, { nombre: 'Beto', correo: 'beto@x.pe', clave: 'clave-segura' });
  const simulador = crearSimulador(db);
  simulador.paso();
  const servidor = crearServidor(db, { simulador });
  await new Promise((r) => servidor.listen(0, r));
  t.after(() => servidor.close());
  const base = `http://localhost:${servidor.address().port}`;
  const entrar = async (correo) => (await (await fetch(`${base}/api/login`, {
    method: 'POST', body: JSON.stringify({ correo, clave: 'clave-segura' }),
  })).json()).token;
  const [ana, beto] = [await entrar('ana@x.pe'), await entrar('beto@x.pe')];
  const enviar = (token, cuerpo) => fetch(`${base}/api/camara-en-vivo/puntos`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(cuerpo),
  });
  const leer = async (token) => (await fetch(`${base}/api/camara-en-vivo/puntos`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const camara = async () => (await (await fetch(`${base}/api/yo`, { headers: { Authorization: `Bearer ${ana}` } })).json())
    .estaciones.find((e) => e.tipo === 'camara');
  const persona = (estado) => ({
    id: 1, estado, postura: 'de_pie', encorvado: false, angulo: 82,
    puntos: { nariz: [0.5, 0.2], hombro_i: [0.4, 0.3], hombro_d: [0.6, 0.3], cadera_i: [0.45, 0.6], cadera_d: [0.55, 0.6] },
  });
  const cuadro = (estado) => ({ ancho: 540, alto: 960, estado, personas: [persona(estado)] });

  assert.deepEqual(await leer(ana), {}); // todavía nada
  assert.equal((await enviar(ana, cuadro('normal'))).status, 200);
  const datos = await leer(ana);
  assert.deepEqual([datos.personas.length, datos.personas[0].postura, datos.personas[0].puntos.nariz], [1, 'de_pie', [0.5, 0.2]]);
  assert.ok(datos.edad >= 0 && datos.edad < 2000);
  assert.deepEqual(await leer(beto), {}); // otro cliente no ve los puntos de Ana
  assert.equal((await camara()).escenario, 'normal');

  assert.equal((await enviar(ana, cuadro('caida'))).status, 200);
  assert.equal((await camara()).escenario, 'caida'); // una sola alarma al pasar a caída
  simulador.paso();
  simulador.paso(); // el simulador reporta la caída y se abre la alarma
  await fetch(`${base}/api/alarmas/quitar`, { method: 'POST', headers: { Authorization: `Bearer ${ana}` }, body: '{}' });
  assert.equal((await enviar(ana, cuadro('caida'))).status, 200);
  assert.equal((await camara()).escenario, 'normal'); // sigue en el suelo: no vuelve a sonar

  // Datos inválidos.
  assert.equal((await enviar(ana, { ...cuadro('normal'), ancho: 0 })).status, 400);
  assert.equal((await enviar(ana, { ...cuadro('normal'), estado: 'volando' })).status, 400);
  assert.equal((await enviar(ana, { ...cuadro('normal'), personas: Array(30).fill(persona('normal')) })).status, 400);
  assert.equal((await enviar(ana, { ...cuadro('normal'), personas: [{ ...persona('normal'), puntos: { nariz: [5, 5] } }] })).status, 400);
  assert.equal((await enviar(ana, { ...cuadro('normal'), personas: [{ ...persona('normal'), puntos: { 'x; drop': [0.5, 0.5] } }] })).status, 400);
  assert.equal((await fetch(`${base}/api/camara-en-vivo/puntos`, { method: 'POST', body: '{}' })).status, 401);
});
