import { iot } from '../config.js';

export const fueraDeUmbral = (valor, regla) =>
  (regla.umbral_max != null && valor > regla.umbral_max) ||
  (regla.umbral_min != null && valor < regla.umbral_min);

// Se abre tras N lecturas seguidas fuera de umbral y se cierra tras N seguidas normales.
export function avanzarRegla(estado, valor, regla) {
  const excede = fueraDeUmbral(valor, regla);
  const fuera = excede ? estado.fuera + 1 : 0;
  const dentro = excede ? 0 : estado.dentro + 1;
  let accion = null;
  if (fuera >= regla.consecutivas) accion = 'abrir';
  else if (dentro >= regla.consecutivas) accion = 'cerrar';
  return { fuera, dentro, accion };
}

export function evaluarLectura(db, estacionId, lectura) {
  // Cada nivel (preventivo y crítico) lleva su propia cuenta y su propia alerta.
  for (const regla of db.prepare('SELECT * FROM regla WHERE sensor = ?').all(lectura.sensor)) {
    evaluarRegla(db, estacionId, regla, lectura);
  }
}

function evaluarRegla(db, estacionId, regla, { sensor, valor, fecha }) {
  const previo = db.prepare('SELECT * FROM estado_regla WHERE estacion_id = ? AND regla_id = ?')
    .get(estacionId, regla.id) ?? { fuera: 0, dentro: 0, ultima_fecha: 0 };
  // Una lectura tardía entra en las métricas, pero no reescribe el historial de alertas.
  if (fecha <= previo.ultima_fecha) return;

  const { fuera, dentro, accion } = avanzarRegla(previo, valor, regla);
  db.prepare(
    `INSERT INTO estado_regla (estacion_id, regla_id, fuera, dentro, ultima_fecha) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, regla_id) DO UPDATE SET
       fuera = excluded.fuera, dentro = excluded.dentro, ultima_fecha = excluded.ultima_fecha`
  ).run(estacionId, regla.id, fuera, dentro, fecha);

  let abierta = db.prepare(
    `SELECT id, valor FROM alerta WHERE estacion_id = ? AND regla_id = ? AND estado = 'abierta'`
  ).get(estacionId, regla.id);

  // Si pasa de "demasiado alto" a "demasiado bajo" (o al revés) es un evento nuevo y vuelve a sonar.
  const alto = (v) => regla.umbral_max != null && v > regla.umbral_max;
  if (accion === 'abrir' && abierta && alto(valor) !== alto(abierta.valor)) {
    db.prepare(`UPDATE alerta SET estado = 'cerrada', cerrada_en = ? WHERE id = ?`).run(fecha, abierta.id);
    abierta = null;
  }

  if (accion === 'abrir' && !abierta) {
    const { nombre, unidad, evento } = iot.sensores[sensor];
    const limite = regla.umbral_max != null && valor > regla.umbral_max
      ? `sobre ${regla.umbral_max}` : `bajo ${regla.umbral_min}`;
    const mensaje = evento ?? `${nombre} ${limite} ${unidad} en ${regla.consecutivas} lecturas seguidas`;
    db.prepare(
      'INSERT INTO alerta (estacion_id, regla_id, severidad, mensaje, valor, fecha) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(estacionId, regla.id, regla.severidad, mensaje, valor, fecha);
  } else if (accion === 'cerrar' && abierta) {
    db.prepare(`UPDATE alerta SET estado = 'cerrada', cerrada_en = ? WHERE id = ?`).run(fecha, abierta.id);
  }
}
