// Simulador de la demo: genera lecturas para todos los kits instalados y las pasa por la
// misma ingesta que usaría el hardware. El escenario de cada equipo se cambia desde el panel.
import { demo, escenariosPaciente, iot } from '../config.js';
import { ingerir } from './ingesta.js';

export const ESCENARIOS = {
  iot: ['normal', 'falla', 'desconectada'],
  simulador: ['normal', ...Object.keys(escenariosPaciente), 'desconectada'],
  camara: ['normal', 'caida', 'desconectada'],
};

export function crearSimulador(db) {
  const escenarios = new Map();
  const actuales = new Map();
  let temporizador;

  // El valor se acerca poco a poco al objetivo, así se ve subir y bajar como una señal real.
  function siguiente(estacionId, sensor, fecha) {
    if (sensor === 'caida') return escenarios.get(estacionId) === 'caida' ? 1 : 0;
    const [reposo, falla, ruido] = demo[sensor];
    const escenario = escenarios.get(estacionId);
    const grave = escenariosPaciente[escenario]?.[sensor];
    const enFalla = escenario === 'falla';
    const onda = enFalla || grave ? 0 : Math.sin(fecha / 9000 + estacionId) * ruido * 2.5;
    const objetivo = grave ? grave[0] : (enFalla ? falla : reposo) + onda;
    const agitacion = grave ? grave[1] : ruido;
    const clave = `${estacionId}:${sensor}`;
    const previo = actuales.get(clave) ?? reposo;
    // Una crisis cambia de golpe; el resto, poco a poco.
    const valor = escenario === 'paro' && sensor === 'frecuencia' ? 0
      : previo + (objetivo - previo) * (grave ? 0.7 : 0.3) + (Math.random() - 0.5) * agitacion * 2;
    actuales.set(clave, valor);
    const { minFisico, maxFisico, decimales } = iot.sensores[sensor];
    return Number(Math.min(maxFisico, Math.max(minFisico, valor)).toFixed(decimales));
  }

  const lecturasDe = (estacion, fecha) => Object.entries(iot.sensores)
    .filter(([, def]) => def.estacion === estacion.tipo)
    .map(([sensor]) => ({ sensor, valor: siguiente(estacion.id, sensor, fecha), fecha }));

  function paso(ahora = Date.now()) {
    const estaciones = db.prepare(
      `SELECT e.id, e.tipo, e.ultimo_reporte FROM estacion e JOIN kit k ON k.id = e.kit_id
       WHERE k.cliente_id IS NOT NULL AND e.activa = 1 AND e.tipo IN ('iot','simulador','camara')`
    ).all();
    for (const e of estaciones) {
      if (escenarios.get(e.id) === 'desconectada') continue;
      // Un equipo recién instalado (o la demo recién encendida) arranca con un historial corto.
      const reciente = e.ultimo_reporte != null && ahora - e.ultimo_reporte < 300_000;
      const pasos = reciente ? 1 : 45;
      const lote = [];
      for (let i = pasos - 1; i >= 0; i--) {
        lote.push(...lecturasDe(e, ahora - i * iot.intervaloSegundos * 1000));
      }
      ingerir(db, e.id, lote, ahora);
    }
  }

  return {
    paso,
    fijar: (estacionId, escenario) => escenarios.set(estacionId, escenario),
    // Vuelve a la normalidad de golpe, sin la bajada gradual.
    restablecer(estacionId) {
      escenarios.delete(estacionId);
      for (const clave of actuales.keys()) if (clave.startsWith(`${estacionId}:`)) actuales.delete(clave);
    },
    escenario: (estacionId) => escenarios.get(estacionId) ?? 'normal',
    iniciar() {
      paso();
      temporizador = setInterval(() => {
        try { paso(); } catch (error) { console.error('Simulador:', error.message); }
      }, iot.intervaloSegundos * 1000);
    },
    detener: () => clearInterval(temporizador),
  };
}
