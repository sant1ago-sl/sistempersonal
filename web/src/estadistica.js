import { iot } from '../config.js';
import { fueraDeUmbral } from './alertas.js';

// Métricas de una ventana a partir de sus lecturas válidas.
export function calcularMetricas(valores, { regla, esperadas }) {
  const n = valores.length;
  if (n === 0) return null;
  const promedio = valores.reduce((a, b) => a + b, 0) / n;
  // Desviación estándar muestral: no está definida con una sola lectura.
  const desviacion = n < 2 ? null
    : Math.sqrt(valores.reduce((a, v) => a + (v - promedio) ** 2, 0) / (n - 1));
  return {
    promedio,
    minimo: Math.min(...valores),
    maximo: Math.max(...valores),
    desviacion,
    lecturas: n,
    pctFuera: regla ? (valores.filter((v) => fueraDeUmbral(v, regla)).length / n) * 100 : null,
    completa: n >= esperadas * iot.completitudMinima,
  };
}

export function inicioVentana(fecha, segundos) {
  const tam = segundos * 1000;
  const desfase = iot.desfaseHorarioHoras * 3_600_000;
  return Math.floor((fecha + desfase) / tam) * tam - desfase;
}

// Recalcula desde las lecturas crudas, así las lecturas tardías corrigen su ventana.
export function recalcularVentana(db, estacionId, sensor, segundos, inicio) {
  const valores = db.prepare(
    'SELECT valor FROM lectura WHERE estacion_id = ? AND sensor = ? AND fecha >= ? AND fecha < ?'
  ).all(estacionId, sensor, inicio, inicio + segundos * 1000).map((f) => f.valor);
  const regla = db.prepare(`SELECT umbral_min, umbral_max FROM regla WHERE sensor = ? ORDER BY severidad = 'advertencia' DESC`).get(sensor);
  const m = calcularMetricas(valores, {
    regla,
    esperadas: segundos / iot.intervaloSegundos,
  });
  if (!m) return;
  db.prepare(
    `INSERT INTO metrica (estacion_id, sensor, ventana, inicio, promedio, minimo, maximo, desviacion, lecturas, pct_fuera, completa)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, sensor, ventana, inicio) DO UPDATE SET
       promedio = excluded.promedio, minimo = excluded.minimo, maximo = excluded.maximo,
       desviacion = excluded.desviacion, lecturas = excluded.lecturas,
       pct_fuera = excluded.pct_fuera, completa = excluded.completa`
  ).run(estacionId, sensor, segundos, inicio, m.promedio, m.minimo, m.maximo, m.desviacion,
    m.lecturas, m.pctFuera, m.completa ? 1 : 0);
}
