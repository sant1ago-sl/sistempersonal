// Alarma tipo monitor de paciente: franja roja, borde parpadeante, sonido y vibración.
// Suena mientras haya una alerta crítica sin atender.
import { h, num, icono } from './comun.js';

let audio = null;
// El navegador solo permite sonido después de que la persona toca la página.
function desbloquear() {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
}
document.addEventListener('pointerdown', desbloquear);
document.addEventListener('keydown', desbloquear);

let sirena = null;

// Sirena de emergencia: barridos continuos de 700 a 1800 Hz durante 2 s, a volumen máximo.
function rafaga() {
  if (audio?.state !== 'running') return;
  const ahora = audio.currentTime;
  const oscilador = audio.createOscillator();
  const volumen = audio.createGain();
  oscilador.type = 'square';
  for (let i = 0; i < 5; i++) {
    oscilador.frequency.setValueAtTime(700, ahora + i * 0.4);
    oscilador.frequency.linearRampToValueAtTime(1800, ahora + i * 0.4 + 0.39);
  }
  volumen.gain.value = 0.5;
  oscilador.connect(volumen).connect(audio.destination);
  oscilador.start(ahora);
  oscilador.stop(ahora + 2);
  sirena = oscilador;
  navigator.userActivation?.hasBeenActive && navigator.vibrate?.([800, 200, 800]);
}

// Al quitar la alarma se corta en el acto, sin esperar a que termine el barrido.
function cortar() {
  sirena?.stop();
  sirena = null;
  navigator.userActivation?.hasBeenActive && navigator.vibrate?.(0);
}

const TITULOS = {
  pulso_elevado: 'Pulso elevado', presion_elevada: 'Presión elevada', febricula: 'Febrícula', oxigeno_bajo: 'Oxígeno algo bajo',
  infarto: 'Infarto (escenario simulado)', paro: 'Paro cardiaco (escenario simulado)', bradicardia: 'Pulso muy bajo',
  hipoxia: 'Falta de oxígeno', crisis_hipertensiva: 'Crisis de presión', fiebre_alta: 'Fiebre alta',
};

// Aviso preventivo: un solo tono suave de dos notas.
function campanada() {
  if (audio?.state !== 'running') return;
  const tipo = (inicio, frecuencia) => {
    const o = audio.createOscillator();
    const v = audio.createGain();
    o.frequency.value = frecuencia;
    v.gain.setValueAtTime(0.1, audio.currentTime + inicio);
    v.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + inicio + 0.35);
    o.connect(v).connect(audio.destination);
    o.start(audio.currentTime + inicio);
    o.stop(audio.currentTime + inicio + 0.36);
  };
  tipo(0, 660);
  tipo(0.25, 520);
}

export function crearAlarma({ atender, quitar }) {
  let bucle = null;
  let pendientes = [];
  let ultimaPreventiva = 0;
  const conSonido = () => localStorage.getItem('sp-sonido') !== 'no';

  const titulo = h('strong', {});
  const detalle = h('p', {});
  const signos = h('div', { class: 'alarma-signos' });
  const nota = h('small', {});
  const botonAtender = h('button', {
    class: 'atender',
    onclick: async () => { for (const a of pendientes) await atender(a); },
  });
  const botonQuitar = h('button', {
    class: 'quitar',
    onclick: async () => {
      // Se calla y se oculta al momento, sin esperar la siguiente actualización.
      sonar(false);
      nodo.hidden = true;
      document.body.classList.remove('en-alarma');
      await quitar();
    },
  }, '✕ Quitar alarma');
  const botonSonido = h('button', {
    onclick: () => {
      localStorage.setItem('sp-sonido', conSonido() ? 'no' : 'si');
      sonar(pendientes.some((a) => a.severidad === 'critica'));
      botonSonido.textContent = conSonido() ? 'Silenciar sonido' : 'Activar sonido';
    },
  }, conSonido() ? 'Silenciar sonido' : 'Activar sonido');

  const nodo = h('section', { class: 'alarma', role: 'alert', hidden: true },
    h('div', { class: 'alarma-icono' }, icono('alert', 30)),
    h('div', { class: 'crece' }, titulo, detalle, signos, nota),
    h('div', { class: 'alarma-botones' }, botonQuitar, botonAtender, botonSonido));

  function sonar(hayCritica) {
    const debe = hayCritica && conSonido();
    if (debe && !bucle) {
      rafaga();
      bucle = setInterval(rafaga, 2000);
    } else if (!debe && bucle) {
      clearInterval(bucle);
      bucle = null;
      cortar();
    }
  }

  return {
    nodo,
    actualizar(estaciones, alertas) {
      const abiertas = alertas.filter((a) => a.estado === 'abierta');
      pendientes = abiertas.filter((a) => !a.atendida_en);
      const critica = abiertas.some((a) => a.severidad === 'critica');
      const suena = pendientes.some((a) => a.severidad === 'critica');
      nodo.hidden = !abiertas.length;
      nodo.className = `alarma ${critica ? 'critica' : 'advertencia'}${pendientes.length ? ' activa' : ''}`;
      document.body.classList.toggle('en-alarma', suena);
      sonar(suena);
      const nuevaPreventiva = Math.max(0, ...pendientes.filter((a) => a.severidad !== 'critica').map((a) => a.id));
      if (nuevaPreventiva > ultimaPreventiva) {
        ultimaPreventiva = nuevaPreventiva;
        if (!suena && conSonido()) campanada();
      }
      if (!abiertas.length) return;

      const paciente = estaciones.find((e) => e.tipo === 'simulador' && abiertas.some((a) => a.estacion === e.nombre && a.serie === e.serie));
      const caida = abiertas.some((a) => a.sensor === 'caida');
      const motivos = [caida && 'Caída detectada', paciente && (TITULOS[paciente.escenario] ?? 'Paciente fuera de rango')].filter(Boolean);
      titulo.textContent = !critica ? `AVISO PREVENTIVO${motivos.length ? ` · ${motivos.join(' + ')}` : ''}`
        : motivos.length ? `ALARMA CRÍTICA · ${motivos.join(' + ')}` : 'ALARMA CRÍTICA DE EQUIPO';
      // Si un sensor ya está en nivel crítico no se repite su aviso preventivo.
      const clave = (a) => `${a.serie}|${a.estacion}|${a.sensor}`;
      const enCritico = new Set(abiertas.filter((a) => a.severidad === 'critica').map(clave));
      detalle.textContent = [...new Set(abiertas.filter((a) => a.severidad === 'critica' || !enCritico.has(clave(a)))
        .map((a) => `${a.estacion}: ${a.mensaje}`))].join(' · ');
      signos.replaceChildren(...(paciente?.sensores ?? []).map((s) => h('span', {}, `${s.nombre} `,
        h('b', {}, `${num(paciente.conectada ? s.serie.at(-1)?.valor : null, s.decimales)} ${s.unidad}`))));
      nota.textContent = !pendientes.length ? 'Atendida. La alarma se retira cuando los valores vuelvan a la normalidad.'
        : suena && conSonido() && audio?.state !== 'running' ? 'Toca la pantalla para activar el sonido.' : 'Datos simulados.';
      botonAtender.hidden = !pendientes.length;
      botonAtender.textContent = 'Atender alarma';
    },
    detener() {
      sonar(false);
      document.body.classList.remove('en-alarma');
    },
  };
}
