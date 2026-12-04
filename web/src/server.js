import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { negocio } from '../config.js';
import { abrirBase, aplicarRetencion } from './db.js';
import { sembrar } from './seed.js';
import { crearSesion, hash, usuarioDeSesion, verificarClave } from './seguridad.js';
import { ingerir } from './ingesta.js';
import { MAX_CUADRO, crearCamaraEnVivo } from './camaravivo.js';
import { listarSuscripciones } from './suscripciones.js';
import {
  activarEquipoDeOrden, activarTodosDeOrden, asignarOrden, completarOrden, crearInstalador, listarOrdenes,
  ordenDelCliente, tomarOrden,
} from './instalaciones.js';
import {
  ErrorHttp, atenderAlerta, crearUsuario, estacionesEnVivo, historial, listarAlertas, quitarAlarmas, reporteMedico, vincularKit,
} from './servicios.js';
import { ESCENARIOS, crearSimulador } from './simulador.js';
import {
  activarEquiposDeCliente, activarSensor, altaCompleta, automatizar, cambiarCobroAutomatico, fichaCliente,
  pagarCuota, registrarEgreso, registrarKitDeStock, tablero,
} from './empresa.js';

// Lista cerrada de archivos: no se sirve nada que no esté aquí.
const estaticos = {
  '/': ['index.html', 'text/html'],
  '/admin': ['admin.html', 'text/html'],
  '/comun.js': ['comun.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/monitor.js': ['monitor.js', 'text/javascript'],
  '/inicio.js': ['inicio.js', 'text/javascript'],
  '/alarma.js': ['alarma.js', 'text/javascript'],
  '/camara.js': ['camara.js', 'text/javascript'],
  '/transmitir': ['transmitir.html', 'text/html'],
  '/transmitir.js': ['transmitir.js', 'text/javascript'],
  '/reporte.js': ['reporte.js', 'text/javascript'],
  '/admin.js': ['admin.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icono.svg': ['icono.svg', 'image/svg+xml'],
};

// Safari en el celular pide los videos por tramos (cabecera Range).
async function enviarVideo(req, res, nombre) {
  const datos = await readFile(new URL(`../public/videos/${nombre}`, import.meta.url));
  const cabeceras = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
  const rango = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (!rango) {
    res.writeHead(200, { ...cabeceras, 'Content-Length': datos.length });
    return res.end(datos);
  }
  const desde = Number(rango[1]);
  const hasta = Math.min(rango[2] ? Number(rango[2]) : datos.length - 1, datos.length - 1);
  if (desde > hasta) {
    res.writeHead(416, { 'Content-Range': `bytes */${datos.length}` });
    return res.end();
  }
  res.writeHead(206, { ...cabeceras, 'Content-Range': `bytes ${desde}-${hasta}/${datos.length}`, 'Content-Length': hasta - desde + 1 });
  return res.end(datos.subarray(desde, hasta + 1));
}

async function leerJson(req) {
  let texto = '';
  for await (const parte of req) {
    texto += parte;
    if (texto.length > 200_000) throw new ErrorHttp(413, 'Cuerpo demasiado grande');
  }
  try {
    const cuerpo = JSON.parse(texto || '{}');
    if (cuerpo === null || typeof cuerpo !== 'object') throw new Error();
    return cuerpo;
  } catch {
    throw new ErrorHttp(400, 'JSON no válido');
  }
}

async function leerBinario(req, max) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > max) throw new ErrorHttp(413, 'Imagen demasiado grande');
    partes.push(parte);
  }
  return Buffer.concat(partes);
}

function autenticarDispositivo(db, req) {
  const estacion = db.prepare('SELECT id, clave_hash, activa FROM estacion WHERE dispositivo_id = ?')
    .get(req.headers['x-device-id'] ?? '');
  const recibido = Buffer.from(hash(String(req.headers['x-device-key'] ?? '')));
  if (!estacion || !timingSafeEqual(recibido, Buffer.from(estacion.clave_hash))) {
    throw new ErrorHttp(401, 'Dispositivo no autorizado');
  }
  if (!estacion.activa) throw new ErrorHttp(403, 'Sensor desactivado por la empresa');
  return estacion.id;
}

const conEscenario = (estaciones, simulador) =>
  estaciones.map((e) => ({ ...e, escenario: simulador?.escenario(e.id) ?? null }));

// Volver a "normal" retira las alarmas al momento, sin esperar a que bajen las lecturas.
function fijarEscenario(db, simulador, estacion, escenario) {
  if (!simulador) throw new ErrorHttp(409, 'El simulador está apagado');
  if (estacion.apagado) throw new ErrorHttp(409, 'El equipo está apagado por la empresa');
  if (!ESCENARIOS[estacion.tipo].includes(escenario)) throw new ErrorHttp(400, 'Escenario no válido');
  if (escenario === 'normal') {
    simulador.restablecer(estacion.id);
    quitarAlarmas(db, estacion.id);
  } else {
    simulador.fijar(estacion.id, escenario);
  }
}

function quitarTodas(db, simulador, estaciones) {
  for (const e of estaciones.filter((x) => x.nivel !== 'normal')) {
    simulador?.restablecer(e.id);
    quitarAlarmas(db, e.id);
  }
}

const rutas = [
  ['POST', /^\/api\/ingesta$/, 'dispositivo', async ({ db, req, estacionId }) => {
    const { lecturas } = await leerJson(req);
    if (!Array.isArray(lecturas) || lecturas.length === 0 || lecturas.length > 500) {
      throw new ErrorHttp(400, 'Se esperan entre 1 y 500 lecturas');
    }
    return ingerir(db, estacionId, lecturas);
  }],
  ['POST', /^\/api\/registro$/, null, async ({ db, req }) => {
    const { nombre, correo, clave } = await leerJson(req);
    const id = crearUsuario(db, { nombre, correo, clave, rol: 'cliente' });
    return { token: crearSesion(db, id) };
  }],
  ['POST', /^\/api\/login$/, null, async ({ db, req }) => {
    const { correo, clave } = await leerJson(req);
    const u = db.prepare(`SELECT * FROM usuario WHERE correo = ? AND estado = 'activo'`)
      .get(String(correo ?? '').trim().toLowerCase());
    if (!u || !verificarClave(String(clave ?? ''), u.clave)) {
      throw new ErrorHttp(401, 'Correo o contraseña incorrectos');
    }
    return { token: crearSesion(db, u.id), rol: u.rol };
  }],
  ['POST', /^\/api\/logout$/, 'sesion', async ({ db, token }) => {
    db.prepare('DELETE FROM sesion WHERE token_hash = ?').run(hash(token));
    return {};
  }],

  ['GET', /^\/api\/yo$/, 'cliente', async ({ db, usuario, simulador }) => ({
    usuario,
    igv: negocio.igv,
    estaciones: conEscenario(estacionesEnVivo(db, usuario.id), simulador),
    alertas: listarAlertas(db, usuario.id),
    suscripciones: listarSuscripciones(db, usuario.id),
    orden: ordenDelCliente(db, usuario.id),
  })],
  ['POST', /^\/api\/estaciones\/(\d+)\/escenario$/, 'cliente', async ({ db, req, usuario, params, simulador }) => {
    const propia = estacionesEnVivo(db, usuario.id).find((e) => e.id === Number(params[0]));
    if (!propia) throw new ErrorHttp(404, 'Estación no encontrada');
    fijarEscenario(db, simulador, propia, (await leerJson(req)).escenario);
    return {};
  }],
  ['POST', /^\/api\/alarmas\/quitar$/, 'cliente', async ({ db, usuario, simulador }) => {
    quitarTodas(db, simulador, estacionesEnVivo(db, usuario.id));
    return {};
  }],
  ['GET', /^\/api\/reporte$/, 'cliente', async ({ db, usuario, consulta }) =>
    reporteMedico(db, usuario.id, Number(consulta.get('dias')))],
  ['GET', /^\/api\/historial$/, 'cliente', async ({ db, usuario, consulta }) => ({
    puntos: historial(db, usuario.id, Number(consulta.get('estacion')), consulta.get('sensor'), consulta.get('rango')),
  })],
  // Cámara del celular: la envía el cliente desde /transmitir y solo él la ve. La empresa no tiene acceso.
  ['POST', /^\/api\/camara-en-vivo$/, 'cliente', async ({ req, usuario, camaraVivo }) => {
    const rotacion = Number(req.headers['x-rotacion'] ?? 0);
    camaraVivo.guardar(usuario.id, await leerBinario(req, MAX_CUADRO), { rotacion, espejo: req.headers['x-espejo'] === '1' });
    return {};
  }],
  // El programa de Python toma el cuadro original, dibuja el esqueleto y lo devuelve aquí con la postura.
  // Cuando detecta una caída, se dispara la misma alarma crítica que usan las cámaras de la demo.
  ['POST', /^\/api\/camara-en-vivo\/analisis$/, 'cliente', async ({ db, req, usuario, camaraVivo, simulador }) => {
    const { subida } = camaraVivo.guardarAnalisis(
      usuario.id, await leerBinario(req, MAX_CUADRO), req.headers['x-postura'], req.headers['x-estado'],
      Number(req.headers['x-personas'] ?? 1));
    const camara = estacionesEnVivo(db, usuario.id).find((e) => e.tipo === 'camara' && !e.apagado);
    if (subida && simulador && camara) fijarEscenario(db, simulador, camara, 'caida');
    return {};
  }],
  // Puntos del esqueleto (livianos, muchas veces por segundo). También disparan la alarma al pasar a "caida".
  ['POST', /^\/api\/camara-en-vivo\/puntos$/, 'cliente', async ({ db, req, usuario, camaraVivo, simulador }) => {
    const { subida } = camaraVivo.guardarPuntos(usuario.id, await leerJson(req));
    const camara = estacionesEnVivo(db, usuario.id).find((e) => e.tipo === 'camara' && !e.apagado);
    if (subida && simulador && camara) fijarEscenario(db, simulador, camara, 'caida');
    return {};
  }],
  ['GET', /^\/api\/camara-en-vivo\/puntos$/, 'cliente', async ({ usuario, camaraVivo }) => camaraVivo.ultimosPuntos(usuario.id) ?? {}],
  ['GET', /^\/api\/camara-en-vivo$/, 'cliente', async ({ usuario, camaraVivo, consulta }) =>
    camaraVivo.ultimo(usuario.id, { original: consulta.get('original') === '1' })],
  ['POST', /^\/api\/kits\/vincular$/, 'cliente', async ({ db, req, usuario }) => {
    const { serie, codigo } = await leerJson(req);
    vincularKit(db, usuario.id, serie, codigo);
    return {};
  }],

  ['POST', /^\/api\/alertas\/(\d+)\/atender$/, 'cliente', async ({ db, usuario, params }) => {
    atenderAlerta(db, Number(params[0]), usuario.id);
    return {};
  }],

  // Instalador: ve sus órdenes y activa los equipos. Nunca ve lecturas, alertas ni cámaras del cliente.
  ['GET', /^\/api\/instalador\/ordenes$/, 'instalador', async ({ db, usuario }) => ({
    usuario, ordenes: listarOrdenes(db, { tecnicoId: usuario.id }),
  })],
  ['POST', /^\/api\/instalador\/ordenes\/(\d+)\/tomar$/, 'instalador', async ({ db, usuario, params }) => {
    tomarOrden(db, Number(params[0]), usuario.id);
    return {};
  }],
  ['POST', /^\/api\/instalador\/ordenes\/(\d+)\/equipos\/(\d+)\/activar$/, 'instalador', async ({ db, usuario, params, simulador }) => {
    activarEquipoDeOrden(db, Number(params[0]), Number(params[1]), usuario.id, simulador);
    return {};
  }],
  ['POST', /^\/api\/instalador\/ordenes\/(\d+)\/activar-todos$/, 'instalador', async ({ db, usuario, params, simulador }) => {
    activarTodosDeOrden(db, Number(params[0]), usuario.id, simulador);
    return {};
  }],
  ['POST', /^\/api\/instalador\/ordenes\/(\d+)\/completar$/, 'instalador', async ({ db, usuario, params }) => {
    const resultado = completarOrden(db, Number(params[0]), usuario.id);
    automatizar(db); // la primera cuota de quien paga con cobro automático se registra sola
    return resultado;
  }],

  ['GET', /^\/api\/admin\/tablero$/, 'admin', async ({ db }) => tablero(db)],
  ['GET', /^\/api\/admin\/clientes\/(\d+)$/, 'admin', async ({ db, params }) => fichaCliente(db, Number(params[0]))],
  ['POST', /^\/api\/admin\/instaladores$/, 'admin', async ({ db, req }) => crearInstalador(db, await leerJson(req))],
  ['POST', /^\/api\/admin\/ordenes\/(\d+)\/asignar$/, 'admin', async ({ db, req, params }) => {
    asignarOrden(db, Number(params[0]), (await leerJson(req)).tecnicoId);
    return {};
  }],
  ['POST', /^\/api\/admin\/altas$/, 'admin', async ({ db, req }) => altaCompleta(db, await leerJson(req))],
  ['POST', /^\/api\/admin\/kits$/, 'admin', async ({ db }) => {
    const { serie, codigoActivacion } = registrarKitDeStock(db);
    return { serie, codigoActivacion };
  }],
  ['POST', /^\/api\/admin\/egresos$/, 'admin', async ({ db, req }) => {
    registrarEgreso(db, await leerJson(req));
    return {};
  }],
  ['POST', /^\/api\/admin\/estaciones\/(\d+)\/activar$/, 'admin', async ({ db, req, params, simulador }) => {
    activarSensor(db, Number(params[0]), (await leerJson(req)).activa, simulador);
    return {};
  }],
  ['POST', /^\/api\/admin\/clientes\/(\d+)\/equipos$/, 'admin', async ({ db, req, params, simulador }) => {
    activarEquiposDeCliente(db, Number(params[0]), (await leerJson(req)).activa, simulador);
    return {};
  }],
  ['POST', /^\/api\/admin\/clientes\/(\d+)\/cobro-automatico$/, 'admin', async ({ db, req, params }) => {
    cambiarCobroAutomatico(db, Number(params[0]), (await leerJson(req)).activo);
    return {};
  }],
  ['POST', /^\/api\/admin\/cuotas\/(\d+)\/pagar$/, 'admin', async ({ db, params }) => {
    pagarCuota(db, Number(params[0]));
    return {};
  }],
  ['POST', /^\/api\/admin\/reglas\/(\d+)$/, 'admin', async ({ db, req, params }) => {
    const { umbralMin = null, umbralMax = null, consecutivas } = await leerJson(req);
    const numero = (v) => v === null || Number.isFinite(v);
    if (!numero(umbralMin) || !numero(umbralMax) || (umbralMin === null && umbralMax === null) ||
        (umbralMin !== null && umbralMax !== null && umbralMin >= umbralMax) ||
        !Number.isInteger(consecutivas) || consecutivas < 1) {
      throw new ErrorHttp(400, 'Regla no válida');
    }
    const r = db.prepare('UPDATE regla SET umbral_min = ?, umbral_max = ?, consecutivas = ? WHERE id = ?')
      .run(umbralMin, umbralMax, consecutivas, Number(params[0]));
    if (r.changes === 0) throw new ErrorHttp(404, 'Regla no encontrada');
    db.prepare('UPDATE estado_regla SET fuera = 0, dentro = 0 WHERE regla_id = ?').run(Number(params[0]));
    return {};
  }],
];

export function crearServidor(db, { simulador = null } = {}) {
  const camaraVivo = crearCamaraEnVivo();
  return createServer(async (req, res) => {
    const responder = (estado, cuerpo, tipo = 'application/json') => {
      res.writeHead(estado, {
        'Content-Type': `${tipo}; charset=utf-8`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com",
      });
      res.end(tipo === 'application/json' ? JSON.stringify(cuerpo) : cuerpo);
    };
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      const video = /^\/videos\/(cam[12]-(?:normal|caida)\.mp4)$/.exec(pathname);
      if (req.method === 'GET' && video) return await enviarVideo(req, res, video[1]);
      if (req.method === 'GET' && Object.hasOwn(estaticos, pathname)) {
        const [archivo, tipo] = estaticos[pathname];
        return responder(200, await readFile(new URL(`../public/${archivo}`, import.meta.url)), tipo);
      }
      for (const [metodo, patron, acceso, manejar] of rutas) {
        const coincide = pathname.match(patron);
        if (!coincide || req.method !== metodo) continue;
        const contexto = { db, req, simulador, camaraVivo, consulta: searchParams, params: coincide.slice(1) };
        if (acceso === 'dispositivo') {
          contexto.estacionId = autenticarDispositivo(db, req);
        } else if (acceso) {
          contexto.token = req.headers.authorization?.replace(/^Bearer /, '');
          contexto.usuario = usuarioDeSesion(db, contexto.token);
          if (!contexto.usuario) throw new ErrorHttp(401, 'Inicia sesión');
          if (acceso !== 'sesion' && contexto.usuario.rol !== acceso) throw new ErrorHttp(403, 'Sin permiso');
        }
        const resultado = await manejar(contexto);
        if (resultado === null) { // sin cuadro: no hay nada que mostrar
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          return res.end();
        }
        if (resultado?.imagen) {
          res.writeHead(200, {
            'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
            'X-Analisis': resultado.analizada ? 'si' : 'no', ...(resultado.postura && { 'X-Postura': resultado.postura, 'X-Estado': resultado.estado }),
            ...(resultado.personas != null && { 'X-Personas': String(resultado.personas) }),
            ...(resultado.rotacion != null && { 'X-Rotacion': String(resultado.rotacion), 'X-Espejo': resultado.espejo ? '1' : '0' }),
          });
          return res.end(resultado.imagen);
        }
        return responder(200, resultado);
      }
      throw new ErrorHttp(404, 'No encontrado');
    } catch (error) {
      if (!error.estado) console.error(error);
      responder(error.estado ?? 500, { error: error.estado ? error.message : 'Error interno' });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const db = abrirBase();
  // Servidor nuevo (por ejemplo en la nube): sin usuarios no hay con qué entrar, así que se cargan los datos de ejemplo.
  if (db.prepare('SELECT COUNT(*) AS n FROM usuario').get().n === 0) sembrar(db);
  aplicarRetencion(db);
  automatizar(db);
  setInterval(() => aplicarRetencion(db), 3_600_000).unref();
  setInterval(() => automatizar(db), 60_000).unref();
  const puerto = Number(process.env.PORT ?? 3000);
  const simulador = process.env.SIMULADOR === '0' ? null : crearSimulador(db);
  simulador?.iniciar();
  crearServidor(db, { simulador }).listen(puerto, () => {
    console.log(simulador ? 'Simulador de sensores: encendido' : 'Simulador de sensores: apagado');
    console.log(`App del cliente:  http://localhost:${puerto}`);
    console.log(`Software empresa: http://localhost:${puerto}/admin`);
    for (const red of Object.values(networkInterfaces()).flat()) {
      if (red.family === 'IPv4' && !red.internal) console.log(`Desde el celular (misma Wi-Fi): http://${red.address}:${puerto}`);
    }
  });
}
