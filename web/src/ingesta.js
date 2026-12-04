import { iot } from '../config.js';
import { transaccion } from './db.js';
import { inicioVentana, recalcularVentana } from './estadistica.js';
import { evaluarLectura } from './alertas.js';

// Devuelve el motivo de descarte, o null si la lectura es válida.
export function motivoDescarte(lectura, ahora, tipoEstacion) {
  const { sensor, valor, fecha } = lectura ?? {};
  const def = Object.hasOwn(iot.sensores, sensor) ? iot.sensores[sensor] : null;
  if (!def) return 'sensor desconocido';
  if (tipoEstacion && def.estacion !== tipoEstacion) return 'sensor no corresponde a la estación';
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return 'valor no numérico';
  if (valor < def.minFisico || valor > def.maxFisico) return 'fuera del rango físico del sensor';
  if (!Number.isInteger(fecha)) return 'marca de tiempo inválida';
  if (fecha > ahora + iot.toleranciaRelojSegundos * 1000) return 'marca de tiempo futura';
  if (fecha < ahora - iot.antiguedadMaximaDias * 86_400_000) return 'lectura demasiado antigua';
  return null;
}

export function ingerir(db, estacionId, lecturas, ahora = Date.now()) {
  return transaccion(db, () => {
    const insertar = db.prepare(
      'INSERT OR IGNORE INTO lectura (estacion_id, sensor, valor, fecha) VALUES (?, ?, ?, ?)'
    );
    const descartar = db.prepare(
      'INSERT INTO descarte (estacion_id, lectura, motivo, fecha) VALUES (?, ?, ?, ?)'
    );
    const { tipo } = db.prepare('SELECT tipo FROM estacion WHERE id = ?').get(estacionId);
    const aceptadas = [];
    let descartadas = 0;
    const ordenadas = [...lecturas].sort((a, b) => (a?.fecha ?? 0) - (b?.fecha ?? 0));

    for (const lectura of ordenadas) {
      let motivo = motivoDescarte(lectura, ahora, tipo);
      if (!motivo) {
        const r = insertar.run(estacionId, lectura.sensor, lectura.valor, lectura.fecha);
        if (r.changes === 0) motivo = 'duplicada';
      }
      if (motivo) {
        descartadas++;
        descartar.run(estacionId, JSON.stringify(lectura).slice(0, 300), motivo, ahora);
      } else {
        aceptadas.push(lectura);
      }
    }

    const ventanas = new Map();
    for (const l of aceptadas) {
      evaluarLectura(db, estacionId, l);
      for (const segundos of iot.ventanasSegundos) {
        const inicio = inicioVentana(l.fecha, segundos);
        ventanas.set(`${l.sensor}|${segundos}|${inicio}`, [l.sensor, segundos, inicio]);
      }
    }
    for (const v of ventanas.values()) recalcularVentana(db, estacionId, ...v);

    db.prepare('UPDATE estacion SET ultimo_reporte = ? WHERE id = ?').run(ahora, estacionId);
    return { aceptadas: aceptadas.length, descartadas };
  });
}
