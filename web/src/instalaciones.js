// Instalaciones: el cliente ya pagó y un técnico va a su casa, instala y activa los equipos.
// El kit queda reservado y apagado hasta que el técnico termina; solo entonces empieza la suscripción.
// El técnico ve nombre, dirección y estado de los equipos, nunca las lecturas ni las cámaras del cliente.
import { materialesPorKitCentimos, negocio } from '../config.js';
import { transaccion } from './db.js';
import { registrarMovimiento } from './movimientos.js';
import { aleatorio } from './seguridad.js';
import { ErrorHttp, crearUsuario, estaConectada } from './servicios.js';
import { crearSuscripcion, hoyLima } from './suscripciones.js';

// El pago del kit y de la instalación se registra al crear la orden, porque ya se cobró.
export function crearOrden(db, { nombre, correo, clave = aleatorio(5), direccion, cobroAutomatico = true, kit }, ahora = Date.now()) {
  direccion = String(direccion ?? '').trim();
  if (direccion.length < 5) throw new ErrorHttp(400, 'Falta la dirección de instalación');
  return transaccion(db, () => {
    const clienteId = crearUsuario(db, { nombre, correo, clave });
    const reservado = db.prepare(`UPDATE kit SET cliente_id = ?, estado = 'reservado' WHERE id = ? AND cliente_id IS NULL`)
      .run(clienteId, kit.id);
    if (reservado.changes === 0) throw new ErrorHttp(409, 'El kit no existe o ya está asignado');
    // Hasta que el técnico lo active, ningún equipo del kit envía datos.
    db.prepare('UPDATE estacion SET activa = 0 WHERE kit_id = ? AND dispositivo_id IS NOT NULL').run(kit.id);
    const hoy = hoyLima(ahora);
    for (const [categoria, monto] of [['Venta de kit', negocio.kitCentimos], ['Instalación', negocio.instalacionCentimos]]) {
      registrarMovimiento(db, {
        fecha: hoy, tipo: 'ingreso', categoria, concepto: `${categoria} · kit ${kit.serie}`, monto,
        clienteId, referencia: `kit:${kit.id}:${categoria}`,
      });
    }
    const orden = db.prepare(
      'INSERT INTO orden (cliente_id, kit_id, direccion, cobro_automatico, creada_en) VALUES (?, ?, ?, ?, ?)'
    ).run(clienteId, kit.id, direccion, cobroAutomatico ? 1 : 0, ahora);
    return {
      ordenId: Number(orden.lastInsertRowid), clienteId,
      correo: String(correo).trim().toLowerCase(), clave, serie: kit.serie,
    };
  });
}

export function crearInstalador(db, { nombre, correo }) {
  const clave = aleatorio(5);
  const id = crearUsuario(db, { nombre, correo, clave, rol: 'instalador' });
  return { id, correo: String(correo).trim().toLowerCase(), clave };
}

const ORDEN_ESTADOS = `CASE o.estado WHEN 'en curso' THEN 0 WHEN 'pendiente' THEN 1 ELSE 2 END`;

// Sin tecnicoId: todas (administrador). Con tecnicoId: las libres y las suyas.
export function listarOrdenes(db, { tecnicoId = null, conContacto = false } = {}, ahora = Date.now()) {
  const ordenes = db.prepare(
    `SELECT o.id, o.estado, o.direccion, o.creada_en, o.tomada_en, o.completada_en, o.cliente_id, o.tecnico_id,
            u.nombre AS cliente, u.correo, k.serie, t.nombre AS tecnico
     FROM orden o JOIN usuario u ON u.id = o.cliente_id JOIN kit k ON k.id = o.kit_id
     LEFT JOIN usuario t ON t.id = o.tecnico_id
     WHERE ?1 IS NULL OR o.tecnico_id IS NULL OR o.tecnico_id = ?1
     ORDER BY ${ORDEN_ESTADOS}, o.creada_en DESC LIMIT 200`
  ).all(tecnicoId);
  const equipos = db.prepare(
    `SELECT e.id, e.nombre, e.tipo, e.activa, e.ultimo_reporte FROM estacion e
     JOIN orden o ON o.kit_id = e.kit_id WHERE o.id = ? AND e.dispositivo_id IS NOT NULL ORDER BY e.tipo, e.nombre`
  );
  return ordenes.map(({ correo, ...o }) => {
    const lista = equipos.all(o.id).map(({ ultimo_reporte, ...e }) => ({
      ...e, estado: !e.activa ? 'por activar' : estaConectada(ultimo_reporte, ahora) ? 'en línea' : 'sin señal',
    }));
    return {
      ...o, ...(conContacto && { correo }), equipos: lista,
      listos: lista.filter((e) => e.estado === 'en línea').length, total: lista.length,
    };
  });
}

function buscar(db, ordenId) {
  const orden = db.prepare('SELECT * FROM orden WHERE id = ?').get(ordenId);
  if (!orden) throw new ErrorHttp(404, 'Orden no encontrada');
  return orden;
}

function propia(db, ordenId, tecnicoId) {
  const orden = buscar(db, ordenId);
  if (orden.estado === 'completada') throw new ErrorHttp(409, 'La instalación ya está completada');
  if (orden.estado !== 'en curso' || orden.tecnico_id !== tecnicoId) {
    throw new ErrorHttp(409, 'Primero toma la orden');
  }
  return orden;
}

export function tomarOrden(db, ordenId, tecnicoId, ahora = Date.now()) {
  const orden = buscar(db, ordenId);
  if (orden.estado === 'completada') throw new ErrorHttp(409, 'La instalación ya está completada');
  if (orden.tecnico_id && orden.tecnico_id !== tecnicoId) throw new ErrorHttp(409, 'Esta orden es de otro técnico');
  db.prepare(`UPDATE orden SET estado = 'en curso', tecnico_id = ?, tomada_en = COALESCE(tomada_en, ?) WHERE id = ?`)
    .run(tecnicoId, ahora, ordenId);
}

// El administrador deja la orden asignada; el técnico la empieza al tomarla.
export function asignarOrden(db, ordenId, tecnicoId) {
  const orden = buscar(db, ordenId);
  if (orden.estado === 'completada') throw new ErrorHttp(409, 'La instalación ya está completada');
  if (orden.estado === 'en curso') throw new ErrorHttp(409, 'El técnico ya empezó esta orden');
  const tecnico = db.prepare(`SELECT id FROM usuario WHERE id = ? AND rol = 'instalador' AND estado = 'activo'`).get(tecnicoId);
  if (!tecnico) throw new ErrorHttp(404, 'Técnico no encontrado');
  db.prepare('UPDATE orden SET tecnico_id = ? WHERE id = ?').run(tecnicoId, ordenId);
}

export function activarEquipoDeOrden(db, ordenId, estacionId, tecnicoId, simulador) {
  const orden = propia(db, ordenId, tecnicoId);
  const r = db.prepare('UPDATE estacion SET activa = 1 WHERE id = ? AND kit_id = ? AND dispositivo_id IS NOT NULL')
    .run(estacionId, orden.kit_id);
  if (r.changes === 0) throw new ErrorHttp(404, 'Equipo no encontrado en esta orden');
  simulador?.restablecer(estacionId);
}

export function activarTodosDeOrden(db, ordenId, tecnicoId, simulador) {
  const orden = propia(db, ordenId, tecnicoId);
  const ids = db.prepare('SELECT id FROM estacion WHERE kit_id = ? AND dispositivo_id IS NOT NULL').all(orden.kit_id);
  db.prepare('UPDATE estacion SET activa = 1 WHERE kit_id = ? AND dispositivo_id IS NOT NULL').run(orden.kit_id);
  for (const { id } of ids) simulador?.restablecer(id);
}

// Solo se completa con todos los equipos encendidos y enviando datos: así queda comprobado que funcionan.
export function completarOrden(db, ordenId, tecnicoId, ahora = Date.now()) {
  return transaccion(db, () => {
    const orden = propia(db, ordenId, tecnicoId);
    const equipos = db.prepare(
      'SELECT nombre, activa, ultimo_reporte FROM estacion WHERE kit_id = ? AND dispositivo_id IS NOT NULL'
    ).all(orden.kit_id);
    const apagados = equipos.filter((e) => !e.activa).map((e) => e.nombre);
    if (apagados.length) throw new ErrorHttp(409, `Faltan equipos por activar: ${apagados.join(', ')}`);
    const mudos = equipos.filter((e) => !estaConectada(e.ultimo_reporte, ahora)).map((e) => e.nombre);
    if (mudos.length) throw new ErrorHttp(409, `Estos equipos aún no envían datos: ${mudos.join(', ')}`);

    const hoy = hoyLima(ahora);
    const { serie } = db.prepare('SELECT serie FROM kit WHERE id = ?').get(orden.kit_id);
    db.prepare(`UPDATE kit SET estado = 'instalado', fecha_instalacion = ? WHERE id = ?`).run(hoy, orden.kit_id);
    const suscripcionId = crearSuscripcion(db, orden.cliente_id, orden.kit_id, hoy);
    db.prepare('UPDATE suscripcion SET cobro_automatico = ? WHERE id = ?').run(orden.cobro_automatico, suscripcionId);
    registrarMovimiento(db, {
      fecha: hoy, tipo: 'egreso', categoria: 'Materiales', concepto: `Materiales · kit ${serie}`,
      monto: materialesPorKitCentimos, referencia: `kit:${orden.kit_id}:Materiales`,
    });
    db.prepare(`UPDATE orden SET estado = 'completada', completada_en = ? WHERE id = ?`).run(ahora, ordenId);
    return { serie, clienteId: orden.cliente_id, inicio: hoy };
  });
}

// Lo que ve el cliente mientras espera: estado de su instalación, sin datos de otras personas.
export function ordenDelCliente(db, clienteId) {
  return db.prepare(
    `SELECT o.estado, o.direccion, k.serie, t.nombre AS tecnico FROM orden o
     JOIN kit k ON k.id = o.kit_id LEFT JOIN usuario t ON t.id = o.tecnico_id
     WHERE o.cliente_id = ? AND o.estado != 'completada' ORDER BY o.id DESC LIMIT 1`
  ).get(clienteId) ?? null;
}
