// Reporte semanal o mensual para que la familia lo revise con el médico.
import { h, num, fechaHora, encabezado, indicador, chip } from './comun.js';
import { dibujarSerie, textoLimite, fueraDeRango } from './monitor.js';

const PERIODOS = { 7: 'Última semana', 30: 'Último mes', 90: 'Últimos 3 meses' };
const dia = (ms) => new Date(ms).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });

function descargarCsv(r, paciente) {
  const filas = [['Paciente', paciente || 'sin nombre'], ['Nota', 'Datos de demostración, no clínicos'], [],
    ['Fecha', 'Signo', 'Unidad', 'Promedio', 'Mínimo', 'Máximo']];
  for (const s of r.signos) {
    for (const d of s.dias) {
      filas.push([new Date(d.inicio).toLocaleDateString('en-CA'), s.nombre, s.unidad,
        d.promedio.toFixed(1), d.minimo.toFixed(1), d.maximo.toFixed(1)]);
    }
  }
  // Se neutraliza el inicio de fórmula para que Excel no ejecute texto escrito por el usuario.
  const celda = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  const blob = new Blob(['﻿', filas.map((f) => f.map(celda).join(',')).join('\r\n')], { type: 'text/csv' });
  const enlace = h('a', { href: URL.createObjectURL(blob), download: 'reporte-paciente.csv' });
  enlace.click();
  URL.revokeObjectURL(enlace.href);
}

export function crearReporte(api) {
  let datos = null;
  const paciente = h('input', {
    placeholder: 'Nombre del paciente', 'aria-label': 'Nombre del paciente', value: localStorage.getItem('sp-paciente') ?? '',
    oninput: () => localStorage.setItem('sp-paciente', paciente.value),
  });
  const periodo = h('select', { 'aria-label': 'Periodo', onchange: () => cargar() },
    Object.entries(PERIODOS).map(([v, t]) => h('option', { value: v, selected: v === '30' }, t)));
  const cuerpo = h('div', {});
  const nodo = h('div', {},
    encabezado('Reporte médico', 'Cómo ha estado tu familiar, para revisarlo con su médico.'),
    h('div', { class: 'tarjeta controles no-imprimir' }, paciente, periodo,
      h('button', { class: 'primario', onclick: () => window.print() }, 'Imprimir o guardar PDF'),
      h('button', { onclick: () => datos && descargarCsv(datos, paciente.value) }, 'Descargar CSV')),
    cuerpo);

  function signo(s) {
    const canvas = h('canvas', { role: 'img', 'aria-label': `Promedio diario de ${s.nombre}` });
    const r = s.resumen;
    const diasFuera = s.dias.filter((d) => fueraDeRango(d.maximo, s.preventiva) || fueraDeRango(d.minimo, s.preventiva)).length;
    return {
      canvas,
      s,
      caja: h('section', { class: 'tarjeta signo' },
        h('div', { class: 'fila envolver' }, h('h2', {}, `${s.nombre} (${s.unidad})`),
          chip(diasFuera ? `${diasFuera} día(s) fuera de lo habitual` : 'Sin días fuera de rango', diasFuera ? 'aviso' : 'bien')),
        h('p', { class: 'tenue' }, r
          ? `Promedio ${num(r.promedio, s.decimales)} · mínimo ${num(r.minimo, s.decimales)} · máximo ${num(r.maximo, s.decimales)}`
          : 'Sin datos en el periodo'),
        h('small', {}, `Línea: promedio de cada día. Límite preventivo ${textoLimite(s.preventiva)}; crítico ${textoLimite(s.regla)}.`),
        canvas,
        s.dias.length > 0 && h('div', { class: 'eje' }, h('span', {}, dia(s.dias[0].inicio)), h('span', {}, dia(s.dias.at(-1).inicio)))),
    };
  }

  function tablaDiaria(r) {
    const fechas = [...new Set(r.signos.flatMap((s) => s.dias.map((d) => d.inicio)))].sort((a, b) => b - a);
    const celda = (s, f) => {
      const d = s.dias.find((x) => x.inicio === f);
      return d ? `${num(d.promedio, s.decimales)} (${num(d.minimo, s.decimales)}-${num(d.maximo, s.decimales)})` : '-';
    };
    return h('section', { class: 'tarjeta' }, h('h2', {}, 'Detalle día por día'),
      h('p', { class: 'tenue' }, 'Promedio (mínimo-máximo)'),
      h('div', { class: 'desplazable' }, h('table', {},
        h('tr', {}, h('th', {}, 'Día'), r.signos.map((s) => h('th', {}, s.nombre))),
        fechas.map((f) => h('tr', {}, h('td', {}, dia(f)), r.signos.map((s) => h('td', {}, celda(s, f))))))));
  }

  function dibujar() {
    const r = datos;
    const criticas = r.alertas.filter((a) => a.severidad === 'critica').length;
    const por = (sensor) => r.signos.find((s) => s.sensor === sensor);
    const prom = (sensor) => num(por(sensor)?.resumen?.promedio, por(sensor)?.decimales);
    const signos = r.signos.map(signo);
    cuerpo.replaceChildren(
      h('p', { class: 'solo-impresion' }, `Paciente: ${paciente.value || '________________'} · Kit ${r.serie}`),
      h('p', { class: 'tenue' }, `Del ${dia(r.desde)} al ${dia(r.hasta)} · Datos de demostración: no son mediciones reales ni un diagnóstico.`),
      h('div', { class: 'indicadores' },
        indicador('activity', 'verde', 'Ritmo cardiaco promedio', `${prom('frecuencia')} lpm`, 'Del periodo'),
        indicador('activity', 'celeste', 'Presión arterial promedio', `${prom('presion_sis')}/${prom('presion_dia')}`, 'mmHg'),
        indicador('wifi', 'violeta', 'SpO2 promedio', `${prom('spo2')} %`, 'Del periodo'),
        indicador('temperature', 'ambar', 'Temperatura promedio', `${prom('temp_corporal')} °C`, 'Corporal'),
        indicador('alert', criticas ? 'rojo' : 'verde', 'Alertas del periodo', String(r.alertas.length),
          `${criticas} crítica(s), ${r.alertas.length - criticas} preventiva(s)`)),
      ...signos.map((x) => x.caja),
      h('section', { class: 'tarjeta' }, h('h2', {}, 'Alertas del periodo'),
        r.alertas.length ? h('div', { class: 'desplazable' }, h('table', {},
          h('tr', {}, ['Fecha', 'Nivel', 'Detalle', 'Valor'].map((t) => h('th', {}, t))),
          r.alertas.map((a) => h('tr', {},
            h('td', {}, fechaHora(a.fecha)),
            h('td', {}, a.severidad === 'critica' ? 'Crítica' : 'Preventiva'),
            h('td', {}, a.mensaje),
            h('td', {}, a.sensor === 'caida' ? '-' : String(a.valor))))))
          : h('p', { class: 'tenue' }, 'No hubo alertas.')),
      tablaDiaria(r));
    for (const { canvas, s } of signos) {
      dibujarSerie(canvas, s.dias.map((d) => d.promedio), { sensor: s.sensor, regla: s.regla, preventiva: s.preventiva });
    }
  }

  async function cargar() {
    try {
      datos = await api(`reporte?dias=${periodo.value}`);
      dibujar();
    } catch (error) {
      cuerpo.replaceChildren(h('p', { class: 'tarjeta' }, error.message));
    }
  }

  return { nodo, cargar };
}
