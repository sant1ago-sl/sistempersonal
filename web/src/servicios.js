import { iot, materialesPorKitCentimos, negocio } from '../config.js';
import { registrarMovimiento } from './movimientos.js';
import { transaccion } from './db.js';
import { inicioVentana } from './estadistica.js';
import { aleatorio, cifrarClave, hash } from './seguridad.js';
import { crearSuscripcion, hoyLima } from './suscripciones.js';

export class ErrorHttp extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

export function crearUsuario(db, { nombre, correo, clave, rol = 'cliente' }) {
  nombre = String(nombre ?? '').trim();
  correo = String(correo ?? '').trim().toLowerCase();
  if (!nombre) throw new ErrorHttp(400, 'Falta el nombre');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) throw new ErrorHttp(400, 'Correo no válido');
  if (String(clave ?? '').length < 8) throw new ErrorHttp(400, 'La contraseña debe tener al menos 8 caracteres');
  if (db.prepare('SELECT 1 FROM usuario WHERE correo = ?').get(correo)) {
    throw new ErrorHttp(409, 'Ese correo ya está registrado');
  }
  const r = db.prepare('INSERT INTO usuario (nombre, correo, clave, rol) VALUES (?, ?, ?, ?)')
    .run(nombre, correo, cifrarClave(String(clave)), rol);
  return Number(r.lastInsertRowid);
}

// Crea el kit físico: 2 de soldadura, 2 IoT, 2 multímetros, 1 simulador médico y 2 cámaras.
// Envían datos las IoT, el simulador y las cámaras.
// Las claves de dispositivo se devuelven una sola vez; en la base queda su hash.
export function crearKit(db, serie) {
  serie = String(serie ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,30}$/.test(serie)) throw new ErrorHttp(400, 'Serie no válida (letras, números y guiones)');
  if (db.prepare('SELECT 1 FROM kit WHERE serie = ?').get(serie)) throw new ErrorHttp(409, 'Esa serie ya existe');
  return transaccion(db, () => {
    const codigo = aleatorio(4).toUpperCase();
    const kitId = Number(db.prepare('INSERT INTO kit (serie, codigo_activacion) VALUES (?, ?)')
      .run(serie, codigo).lastInsertRowid);
    const insertar = db.prepare(
      'INSERT INTO estacion (kit_id, tipo, nombre, dispositivo_id, clave_hash) VALUES (?, ?, ?, ?, ?)'
    );
    const dispositivos = [];
    const conDatos = (tipo, nombre, sufijo) => {
      const dispositivoId = `${serie}-${sufijo}`;
      const clave = aleatorio(16);
      insertar.run(kitId, tipo, nombre, dispositivoId, hash(clave));
      dispositivos.push({ dispositivoId, clave });
    };
    for (const n of [1, 2]) {
      insertar.run(kitId, 'soldadura', `Estación de soldadura ${n}`, null, null);
      insertar.run(kitId, 'multimetro', `Multímetro ${n}`, null, null);
      conDatos('iot', `Estación IoT ${n}`, `IOT${n}`);
    }
    conDatos('simulador', 'Simulador médico', 'SIM');
    conDatos('camara', 'Cámara 1 · Entrada', 'CAM1');
    conDatos('camara', 'Cámara 2 · Silla', 'CAM2');
    return { id: kitId, serie, codigoActivacion: codigo, dispositivos };
  });
}

export function asignarKit(db, kitId, clienteId, ahora = Date.now()) {
  return transaccion(db, () => {
    const cliente = db.prepare(`SELECT id FROM usuario WHERE id = ? AND rol = 'cliente'`).get(clienteId);
    if (!cliente) throw new ErrorHttp(404, 'Cliente no encontrado');
    const hoy = hoyLima(ahora);
    const r = db.prepare(
      `UPDATE kit SET cliente_id = ?, fecha_instalacion = ?, estado = 'instalado' WHERE id = ? AND cliente_id IS NULL`
    ).run(clienteId, hoy, kitId);
    if (r.changes === 0) throw new ErrorHttp(409, 'El kit no existe o ya está asignado');
    crearSuscripcion(db, clienteId, kitId, hoy);
    const { serie } = db.prepare('SELECT serie FROM kit WHERE id = ?').get(kitId);
    // Supuesto: el kit y la instalación se cobran el día en que se instala.
    for (const [tipo, categoria, monto] of [
      ['ingreso', 'Venta de kit', negocio.kitCentimos],
      ['ingreso', 'Instalación', negocio.instalacionCentimos],
      ['egreso', 'Materiales', materialesPorKitCentimos],
    ]) {
      registrarMovimiento(db, {
        fecha: hoy, tipo, categoria, concepto: `${categoria} · kit ${serie}`, monto,
        clienteId: tipo === 'ingreso' ? clienteId : null, referencia: `kit:${kitId}:${categoria}`,
      });
    }
  });
}

export function vincularKit(db, clienteId, serie, codigo, ahora = Date.now()) {
  const kit = db.prepare('SELECT id FROM kit WHERE serie = ? AND codigo_activacion = ?')
    .get(String(serie ?? '').trim().toUpperCase(), String(codigo ?? '').trim().toUpperCase());
  if (!kit) throw new ErrorHttp(404, 'Serie o código de activación incorrectos');
  asignarKit(db, kit.id, clienteId, ahora);
}

// Sin conexión tras perder 3 envíos (con un mínimo de 6 s de margen).
export const estaConectada = (ultimoReporte, ahora = Date.now()) =>
  ultimoReporte != null && ahora - ultimoReporte <= Math.max(iot.intervaloSegundos * 3, 6) * 1000;

// Estaciones que envían datos. Sin clienteId devuelve las de todos los kits instalados.
export function estacionesEnVivo(db, clienteId = null, ahora = Date.now()) {
  const estaciones = db.prepare(
    `SELECT e.id, e.nombre, e.tipo, e.activa, e.ultimo_reporte, k.serie, k.fecha_instalacion, u.nombre AS cliente
     FROM estacion e JOIN kit k ON k.id = e.kit_id JOIN usuario u ON u.id = k.cliente_id
     WHERE e.tipo IN ('iot','simulador','camara') AND k.estado = 'instalado' AND (?1 IS NULL OR k.cliente_id = ?1)
     ORDER BY k.serie, e.tipo = 'simulador' DESC, e.nombre`
  ).all(clienteId);
  const recientes = db.prepare(
    'SELECT valor, fecha FROM lectura WHERE estacion_id = ? AND sensor = ? ORDER BY fecha DESC LIMIT 60'
  );
  const ventana = db.prepare(
    `SELECT promedio, minimo, maximo, desviacion, lecturas, pct_fuera, completa FROM metrica
     WHERE estacion_id = ? AND sensor = ? AND ventana = ? ORDER BY inicio DESC LIMIT 1`
  );
  const regla = db.prepare('SELECT umbral_min, umbral_max FROM regla WHERE sensor = ? AND severidad = ?');
  const abiertas = db.prepare(`SELECT severidad FROM alerta WHERE estacion_id = ? AND estado = 'abierta'`);

  return estaciones.map((e) => {
    const alertas = abiertas.all(e.id);
    return {
      ...e,
      apagado: !e.activa,
      conectada: Boolean(e.activa) && estaConectada(e.ultimo_reporte, ahora),
      nivel: alertas.some((a) => a.severidad === 'critica') ? 'critica' : alertas.length ? 'advertencia' : 'normal',
      sensores: Object.entries(iot.sensores).filter(([, d]) => d.estacion === e.tipo).map(([sensor, def]) => ({
        sensor,
        nombre: def.nombre,
        unidad: def.unidad,
        decimales: def.decimales,
        regla: regla.get(sensor, 'critica') ?? null,
        preventiva: regla.get(sensor, 'advertencia') ?? null,
        // Apagado: no se muestra ningún valor anterior como si fuera actual.
        serie: e.activa ? recientes.all(e.id, sensor).reverse() : [],
        hora: e.activa ? ventana.get(e.id, sensor, 3600) ?? null : null,
        dia: e.activa ? ventana.get(e.id, sensor, 86400) ?? null : null,
      })),
    };
  });
}

export function listarAlertas(db, clienteId = null) {
  return db.prepare(
    `SELECT a.id, a.severidad, a.mensaje, a.valor, a.fecha, a.estado, a.cerrada_en, a.atendida_en, r.sensor,
            e.nombre AS estacion, k.serie, u.nombre AS cliente
     FROM alerta a JOIN regla r ON r.id = a.regla_id JOIN estacion e ON e.id = a.estacion_id JOIN kit k ON k.id = e.kit_id
     LEFT JOIN usuario u ON u.id = k.cliente_id
     WHERE ?1 IS NULL OR k.cliente_id = ?1
     ORDER BY a.estado = 'abierta' DESC, a.fecha DESC LIMIT 100`
  ).all(clienteId);
}

// Historial agregado de una estación del propio cliente.
const RANGOS = { '6h': [6, 60], '24h': [24, 60], '7d': [168, 3600] };

export function historial(db, clienteId, estacionId, sensor, rango, ahora = Date.now()) {
  if (!Object.hasOwn(RANGOS, rango)) throw new ErrorHttp(400, 'Rango no válido');
  const propia = db.prepare(
    'SELECT 1 FROM estacion e JOIN kit k ON k.id = e.kit_id WHERE e.id = ? AND k.cliente_id = ?'
  ).get(estacionId, clienteId);
  if (!propia) throw new ErrorHttp(404, 'Estación no encontrada');
  const [horas, ventana] = RANGOS[rango];
  return db.prepare(
    `SELECT inicio, promedio, minimo, maximo, lecturas FROM metrica
     WHERE estacion_id = ? AND sensor = ? AND ventana = ? AND inicio >= ? ORDER BY inicio`
  ).all(estacionId, String(sensor), ventana, ahora - horas * 3_600_000 - ventana * 1000);
}

// "Atender" deja constancia de que alguien la vio; se cierra sola cuando el valor vuelve a la normalidad.
export function atenderAlerta(db, alertaId, clienteId = null, ahora = Date.now()) {
  const r = db.prepare(
    `UPDATE alerta SET atendida_en = ?1 WHERE id = ?2 AND atendida_en IS NULL AND (?3 IS NULL OR estacion_id IN
       (SELECT e.id FROM estacion e JOIN kit k ON k.id = e.kit_id WHERE k.cliente_id = ?3))`
  ).run(ahora, alertaId, clienteId);
  if (r.changes === 0) throw new ErrorHttp(404, 'Alerta no encontrada o ya atendida');
}

// Retira a mano las alarmas de una estación (para la demo) y reinicia sus contadores.
export function quitarAlarmas(db, estacionId, ahora = Date.now()) {
  db.prepare(
    `UPDATE alerta SET estado = 'cerrada', cerrada_en = ?1, atendida_en = COALESCE(atendida_en, ?1)
     WHERE estacion_id = ?2 AND estado = 'abierta'`
  ).run(ahora, estacionId);
  db.prepare('UPDATE estado_regla SET fuera = 0, dentro = 0 WHERE estacion_id = ?').run(estacionId);
}

// Reporte por días de los signos del paciente (solo del propio cliente).
export function reporteMedico(db, clienteId, dias, ahora = Date.now()) {
  if (![7, 30, 90].includes(dias)) throw new ErrorHttp(400, 'Periodo no válido');
  const desde = inicioVentana(ahora, 86400) - (dias - 1) * 86_400_000;
  const paciente = db.prepare(
    `SELECT e.id, k.serie FROM estacion e JOIN kit k ON k.id = e.kit_id
     WHERE k.cliente_id = ? AND e.tipo = 'simulador' ORDER BY k.id LIMIT 1`
  ).get(clienteId);
  if (!paciente) throw new ErrorHttp(404, 'No tienes un simulador médico vinculado');
  const filas = db.prepare(
    `SELECT inicio, promedio, minimo, maximo, lecturas FROM metrica
     WHERE estacion_id = ? AND sensor = ? AND ventana = 86400 AND inicio >= ? ORDER BY inicio`
  );
  const regla = db.prepare('SELECT umbral_min, umbral_max FROM regla WHERE sensor = ? AND severidad = ?');
  const signos = Object.entries(iot.sensores).filter(([, d]) => d.estacion === 'simulador').map(([sensor, def]) => {
    const puntos = filas.all(paciente.id, sensor, desde);
    const n = puntos.reduce((a, p) => a + p.lecturas, 0);
    return {
      sensor, nombre: def.nombre, unidad: def.unidad, decimales: def.decimales,
      regla: regla.get(sensor, 'critica') ?? null,
      preventiva: regla.get(sensor, 'advertencia') ?? null,
      dias: puntos,
      resumen: n ? {
        promedio: puntos.reduce((a, p) => a + p.promedio * p.lecturas, 0) / n,
        minimo: Math.min(...puntos.map((p) => p.minimo)),
        maximo: Math.max(...puntos.map((p) => p.maximo)),
      } : null,
    };
  });
  const alertas = db.prepare(
    `SELECT a.fecha, a.mensaje, a.severidad, a.valor, r.sensor, e.nombre AS estacion FROM alerta a
     JOIN regla r ON r.id = a.regla_id JOIN estacion e ON e.id = a.estacion_id JOIN kit k ON k.id = e.kit_id
     WHERE k.cliente_id = ? AND e.tipo IN ('simulador','camara') AND a.fecha >= ? ORDER BY a.fecha DESC`
  ).all(clienteId, desde);
  return { serie: paciente.serie, desde, hasta: ahora, signos, alertas };
}
