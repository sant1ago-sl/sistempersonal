// Gráficos y tarjetas en vivo. Los nodos se crean una vez y luego solo se actualizan.
import { h, chip, hora, num, icono } from './comun.js';
import { tarjetaCamara } from './camara.js';

// Verde azulado y azul marino del logo.
const COLORES = {
  frecuencia: '#0e8f84', spo2: '#2563a8', temperatura: '#0e8f84', corriente: '#10324f',
  presion_sis: '#10324f', presion_dia: '#2563a8', temp_corporal: '#0e8f84',
};

function ajustar(canvas) {
  const escala = window.devicePixelRatio || 1;
  const { clientWidth: ancho, clientHeight: alto } = canvas;
  if (!ancho) return null;
  if (canvas.width !== Math.round(ancho * escala) || canvas.height !== Math.round(alto * escala)) {
    canvas.width = Math.round(ancho * escala);
    canvas.height = Math.round(alto * escala);
  }
  const c = canvas.getContext('2d');
  c.setTransform(escala, 0, 0, escala, 0, 0);
  c.clearRect(0, 0, ancho, alto);
  return { c, ancho, alto };
}

function cuadricula({ c, ancho, alto }, color, paso = 28) {
  c.strokeStyle = color;
  c.lineWidth = 1;
  c.beginPath();
  for (let x = 0.5; x < ancho; x += paso * 2) { c.moveTo(x, 0); c.lineTo(x, alto); }
  for (let y = 0.5; y < alto; y += paso) { c.moveTo(0, y); c.lineTo(ancho, y); }
  c.stroke();
}

// Área con línea, como en la plantilla, más los umbrales en línea discontinua.
export function dibujarSerie(canvas, valores, { sensor, regla, preventiva, posiciones = valores.length }) {
  const g = ajustar(canvas);
  if (!g) return;
  const { c, ancho, alto } = g;
  cuadricula(g, '#eef2f4');
  if (!valores.length) return;
  const niveles = [[preventiva, '#f59e0b'], [regla, '#e11d48']];
  const limites = niveles.flatMap(([r]) => [r?.umbral_min, r?.umbral_max]).filter((v) => v != null);
  let min = Math.min(...valores, ...limites);
  let max = Math.max(...valores, ...limites);
  const margen = (max - min) * 0.15 || 1;
  min -= margen;
  max += margen;
  const y = (v) => alto - ((v - min) / (max - min)) * alto;
  const paso = (ancho - 6) / Math.max(posiciones - 1, 1);
  const x = (i) => ancho - 4 - (valores.length - 1 - i) * paso;

  c.setLineDash([4, 4]);
  for (const [r, color] of niveles) {
    c.strokeStyle = color;
    for (const limite of [r?.umbral_min, r?.umbral_max].filter((v) => v != null)) {
      c.beginPath(); c.moveTo(0, y(limite)); c.lineTo(ancho, y(limite)); c.stroke();
    }
  }
  c.setLineDash([]);

  const trazar = () => valores.forEach((v, i) => (i ? c.lineTo(x(i), y(v)) : c.moveTo(x(i), y(v))));
  const relleno = c.createLinearGradient(0, 0, 0, alto);
  relleno.addColorStop(0, `${COLORES[sensor]}33`);
  relleno.addColorStop(1, `${COLORES[sensor]}00`);
  c.beginPath(); trazar(); c.lineTo(x(valores.length - 1), alto); c.lineTo(x(0), alto);
  c.fillStyle = relleno; c.fill();
  c.beginPath(); trazar();
  c.strokeStyle = COLORES[sensor]; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
  c.beginPath(); c.arc(x(valores.length - 1), y(valores.at(-1)), 3.5, 0, Math.PI * 2);
  c.fillStyle = '#fff'; c.fill(); c.stroke();
}

// Forma de un latido según la fase (0 a 1). Es ilustrativa, no una señal medida.
function latido(fase, infarto) {
  const pico = (centro, ancho, altura) => altura * Math.exp(-(((fase - centro) / ancho) ** 2));
  const onda = pico(0.18, 0.035, 0.12) - pico(0.36, 0.012, 0.18) + pico(0.39, 0.014, 1)
    - pico(0.43, 0.016, 0.28) + pico(0.66, 0.06, 0.26);
  // En el infarto simulado el tramo posterior al pico queda elevado.
  return infarto ? onda * 0.75 + pico(0.53, 0.11, 0.42) : onda;
}

function trazoEcg(canvas) {
  const historia = [];
  let fase = 0;
  let previo = performance.now();
  let ppm = null;
  let escenario = 'normal';
  let irregular = 1;
  function cuadro(ahora) {
    if (!canvas.isConnected && historia.length) return;
    const dt = Math.min((ahora - previo) / 1000, 0.1);
    previo = ahora;
    const g = ajustar(canvas);
    if (g) {
      const nuevos = Math.max(1, Math.round(dt * 110));
      for (let i = 0; i < nuevos; i++) {
        if (ppm) {
          const siguiente = fase + (dt / nuevos) * (ppm / 60) * irregular;
          if (siguiente >= 1) irregular = escenario === 'infarto' ? 0.65 + Math.random() * 0.7 : 1;
          fase = siguiente % 1;
        }
        historia.push(ppm ? latido(fase, escenario === 'infarto') : 0);
      }
      historia.splice(0, Math.max(0, historia.length - Math.floor(g.ancho)));
      cuadricula(g, 'rgba(255,255,255,0.06)', 20);
      g.c.strokeStyle = escenario === 'infarto' || escenario === 'paro' ? '#fb7185' : '#2dd4bf';
      g.c.lineWidth = 1.8;
      g.c.beginPath();
      historia.forEach((v, i) => {
        const x = g.ancho - historia.length + i;
        const y = g.alto * 0.72 - v * g.alto * 0.62;
        if (i) g.c.lineTo(x, y); else g.c.moveTo(x, y);
      });
      g.c.stroke();
    }
    requestAnimationFrame(cuadro);
  }
  requestAnimationFrame(cuadro);
  return (valor, modo) => { ppm = valor; escenario = modo; };
}

export const estadoEstacion = (e) => (e.apagado ? ['Apagado', ''] : !e.conectada ? ['Sin señal', '']
  : e.nivel === 'critica' ? ['Alerta crítica', 'mal']
    : e.nivel === 'advertencia' ? ['Advertencia', 'aviso'] : ['Conectada', 'bien']);

export const fueraDeRango = (valor, regla) => valor != null && regla != null &&
  ((regla.umbral_max != null && valor > regla.umbral_max) || (regla.umbral_min != null && valor < regla.umbral_min));

export const textoLimite = (regla) => [
  regla?.umbral_min != null && `mín. ${regla.umbral_min}`,
  regla?.umbral_max != null && `máx. ${regla.umbral_max}`,
].filter(Boolean).join(' · ');

function canalSensor(inicial) {
  const valor = h('span', { class: 'valor' }, '--');
  const flecha = h('span', { class: 'flecha' });
  const limite = h('small', {});
  const stats = h('p', { class: 'stats' });
  const canvas = h('canvas', { class: 'tendencia', role: 'img', 'aria-label': `Tendencia de ${inicial.nombre}` });
  const caja = h('div', { class: 'canal' },
    h('div', { class: 'fila' }, h('span', { class: 'rotulo' }, inicial.nombre), limite),
    h('div', {}, valor, h('span', { class: 'unidad' }, inicial.unidad), flecha),
    canvas, stats);
  return {
    caja,
    actualizar(s, conectada) {
      const ultimo = s.serie.at(-1)?.valor;
      const delta = ultimo - s.serie.at(-4)?.valor;
      valor.textContent = conectada ? num(ultimo, s.decimales) : '--';
      flecha.textContent = !conectada || Number.isNaN(delta) ? ''
        : delta > 10 ** -s.decimales ? '▲' : delta < -(10 ** -s.decimales) ? '▼' : '▬';
      limite.textContent = `Crítico: ${textoLimite(s.regla)}`;
      const critico = conectada && fueraDeRango(ultimo, s.regla);
      caja.classList.toggle('fuera', critico);
      caja.classList.toggle('preventivo', conectada && !critico && fueraDeRango(ultimo, s.preventiva));
      const m = s.hora;
      stats.textContent = m
        ? `Última hora: prom. ${num(m.promedio, s.decimales)} · mín. ${num(m.minimo, s.decimales)} · máx. ${num(m.maximo, s.decimales)} · desv. ${num(m.desviacion, 2)} · ${num(m.pct_fuera, 0)} % fuera`
        : 'Sin datos en la última hora';
      dibujarSerie(canvas, s.serie.map((p) => p.valor), { sensor: s.sensor, regla: s.regla, preventiva: s.preventiva, posiciones: 60 });
    },
  };
}

export function tarjetaEcg() {
  const canvas = h('canvas', { class: 'ecg', role: 'img', 'aria-label': 'Trazo cardiaco ilustrativo' });
  const ritmo = trazoEcg(canvas);
  const valores = h('div', { class: 'vitales' });
  const nodo = h('div', { class: 'pantalla-ecg' }, valores, canvas,
    h('small', {}, 'Trazo ilustrativo según la frecuencia · datos simulados, no usar en pacientes'));
  return {
    nodo,
    actualizar(e) {
      const leer = (s) => (e.conectada ? s.serie.at(-1)?.valor : null);
      const diastolica = e.sensores.find((s) => s.sensor === 'presion_dia');
      valores.replaceChildren(...e.sensores.filter((s) => s !== diastolica).map((s) => {
        const par = s.sensor === 'presion_sis' && diastolica ? [s, diastolica] : [s];
        const clase = par.some((x) => fueraDeRango(leer(x), x.regla)) ? 'fuera'
          : par.some((x) => fueraDeRango(leer(x), x.preventiva)) ? 'preventivo' : '';
        return h('div', { class: clase },
          h('span', {}, par.length > 1 ? 'Presión arterial' : s.nombre),
          h('strong', {}, par.map((x) => num(leer(x), x.decimales)).join('/'), h('i', {}, ` ${s.unidad}`)));
      }));
      ritmo(e.conectada ? e.sensores.find((s) => s.sensor === 'frecuencia')?.serie.at(-1)?.valor : null, e.escenario);
    },
  };
}

export const avisoApagado = () => h('div', { class: 'aviso-apagado' },
  h('strong', {}, 'EQUIPO APAGADO'), h('p', {}, 'La empresa lo desactivó: no envía datos ni genera alertas.'));

// [valor, texto, nivel]. Un grupo sin título son los botones básicos.
const GRUPOS = {
  iot: [['', [['normal', 'Normal'], ['falla', 'Sobrecalentamiento', 'peligro'], ['desconectada', 'Desconectar']]]],
  camara: [['', [['normal', 'Paciente de pie'], ['caida', 'Simular caída', 'peligro'], ['desconectada', 'Desconectar']]]],
  simulador: [
    ['', [['normal', 'Paciente estable'], ['desconectada', 'Desconectar']]],
    ['Preventivas', [['pulso_elevado', 'Pulso elevado', 'precaucion'], ['presion_elevada', 'Presión elevada', 'precaucion'],
      ['febricula', 'Febrícula', 'precaucion'], ['oxigeno_bajo', 'Oxígeno algo bajo', 'precaucion']]],
    ['Críticas', [['infarto', 'Simular infarto', 'peligro'], ['paro', 'Paro cardiaco', 'peligro'],
      ['bradicardia', 'Pulso muy bajo', 'peligro'], ['hipoxia', 'Falta de oxígeno', 'peligro'],
      ['crisis_hipertensiva', 'Crisis de presión', 'peligro'], ['fiebre_alta', 'Fiebre alta', 'peligro']]],
  ],
};

// Botones que cambian lo que envía el simulador de la demo para un equipo.
export function controlesSimulacion(estacion, fijar) {
  const botones = [];
  const caja = h('div', { class: 'escenarios' }, GRUPOS[estacion.tipo].map(([titulo, opciones]) =>
    h('div', { class: 'grupo' }, h('small', {}, titulo || 'Simulación'), opciones.map(([valor, texto, clase = '']) => {
      const b = h('button', { class: clase, onclick: () => fijar(estacion.id, valor) }, texto);
      botones.push([valor, b]);
      return b;
    }))));
  return {
    caja,
    actualizar(e) {
      for (const [valor, b] of botones) {
        b.classList.toggle('activa', e.escenario === valor);
        b.disabled = e.escenario === null;
      }
    },
  };
}

function tarjetaEstacion(inicial, fijar, conCliente, alEntrar) {
  if (inicial.tipo === 'camara') return tarjetaCamara(inicial, fijar, conCliente, alEntrar);
  const estado = h('span', {});
  const reporte = h('small', {});
  const canales = new Map(inicial.sensores.map((s) => [s.sensor, canalSensor(s)]));
  const ecg = inicial.tipo === 'simulador' ? tarjetaEcg() : null;
  const controles = fijar && controlesSimulacion(inicial, fijar);
  const caja = h('section', { class: `tarjeta estacion ${inicial.tipo}` },
    h('div', { class: 'fila' },
      h('div', { class: 'titulo-estacion' },
        h('div', { class: 'icono-caja teal' }, icono(inicial.tipo === 'simulador' ? 'activity' : 'device')),
        h('div', {}, h('h2', {}, inicial.nombre), reporte)),
      estado),
    ecg?.nodo,
    h('div', { class: 'canales' }, [...canales.values()].map((c) => c.caja)),
    avisoApagado(),
    controles?.caja);

  return {
    caja,
    actualizar(e) {
      caja.classList.toggle('apagado', e.apagado);
      const [texto, tono] = estadoEstacion(e);
      estado.replaceChildren(chip(texto, tono));
      reporte.textContent = `Kit ${e.serie}${conCliente ? ` · ${e.cliente}` : ''} · último dato ${hora(e.ultimo_reporte)}`;
      caja.dataset.nivel = tono;
      for (const s of e.sensores) canales.get(s.sensor).actualizar(s, e.conectada);
      ecg?.actualizar(e);
      controles?.actualizar(e);
    },
  };
}

export function crearMonitor({ fijar, conCliente = false, alEntrar } = {}) {
  const caja = h('div', { class: 'monitor' });
  let tarjetas = new Map();
  let firma = '';
  return {
    caja,
    actualizar(estaciones) {
      const nueva = estaciones.map((e) => e.id).join();
      if (nueva !== firma) {
        firma = nueva;
        tarjetas = new Map(estaciones.map((e) => [e.id, tarjetaEstacion(e, fijar, conCliente, alEntrar)]));
        caja.replaceChildren(...[...tarjetas.values()].map((t) => t.caja));
      }
      for (const e of estaciones) tarjetas.get(e.id).actualizar(e);
    },
  };
}
