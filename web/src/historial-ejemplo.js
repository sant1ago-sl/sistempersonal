// Historial INVENTADO para que la demo pueda mostrar reportes semanales y mensuales.
// Solo lo usa `npm run seed`. No son mediciones de ninguna persona.
import { demo, iot } from '../config.js';
import { inicioVentana } from './estadistica.js';

// Azar repetible, para que cada reinicio muestre el mismo historial.
function generador(semilla) {
  let x = semilla;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

// Episodios de ejemplo: [hace cuántos días, sensor, severidad, valor].
const EPISODIOS = [
  [62, 'presion_sis', 'advertencia', 142], [48, 'frecuencia', 'advertencia', 106],
  [33, 'temp_corporal', 'advertencia', 37.8], [21, 'presion_sis', 'advertencia', 148],
  [12, 'spo2', 'critica', 90], [9, 'presion_sis', 'advertencia', 139],
  [4, 'frecuencia', 'critica', 126], [2, 'temp_corporal', 'advertencia', 37.7],
];

export function crearHistorialDeEjemplo(db, kitId, dias) {
  const estacion = db.prepare(`SELECT id FROM estacion WHERE kit_id = ? AND tipo = 'simulador'`).get(kitId);
  const azar = generador(1000 + kitId);
  const metrica = db.prepare(
    `INSERT INTO metrica (estacion_id, sensor, ventana, inicio, promedio, minimo, maximo, desviacion, lecturas, pct_fuera, completa)
     VALUES (?, ?, 86400, ?, ?, ?, ?, ?, 43200, 0, 1)`
  );
  const alerta = db.prepare(
    `INSERT INTO alerta (estacion_id, regla_id, severidad, mensaje, valor, fecha, estado, cerrada_en, atendida_en)
     VALUES (?, ?, ?, ?, ?, ?, 'cerrada', ?, ?)`
  );
  const hoy = inicioVentana(Date.now(), 86400);
  const amplitud = { frecuencia: 7, spo2: 1, presion_sis: 8, presion_dia: 5, temp_corporal: 0.25 };

  for (let hace = dias; hace >= 1; hace--) {
    const inicio = hoy - hace * 86_400_000;
    for (const [sensor, def] of Object.entries(iot.sensores)) {
      if (def.estacion !== 'simulador') continue;
      const margen = amplitud[sensor];
      const promedio = demo[sensor][0] + (azar() - 0.5) * margen;
      let minimo = promedio - margen * (0.6 + azar() * 0.5);
      let maximo = promedio + margen * (0.6 + azar() * 0.5);
      if (sensor === 'spo2') maximo = Math.min(maximo, 100);

      const episodio = EPISODIOS.find(([d, s]) => d === hace && s === sensor);
      if (episodio) {
        const [, , severidad, valor] = episodio;
        minimo = Math.min(minimo, valor);
        maximo = Math.max(maximo, valor);
        const regla = db.prepare('SELECT * FROM regla WHERE sensor = ? AND severidad = ?').get(sensor, severidad);
        const alto = regla.umbral_max != null && valor > regla.umbral_max;
        const fechaAlerta = inicio + (8 + Math.floor(azar() * 12)) * 3_600_000;
        alerta.run(estacion.id, regla.id, severidad,
          `${def.nombre} ${alto ? `sobre ${regla.umbral_max}` : `bajo ${regla.umbral_min}`} ${def.unidad}`,
          valor, fechaAlerta, fechaAlerta + 600_000, fechaAlerta + 120_000);
      }
      metrica.run(estacion.id, sensor, inicio, promedio, minimo, maximo, margen / 4);
    }
  }
}
