// Resumen del cliente, con la disposición de la plantilla de Figma y datos en vivo.
import { h, chip, hora, num, fecha, fechaHora, soles, icono, indicador, encabezado, itemAlerta } from './comun.js';
import { dibujarSerie, tarjetaEcg, estadoEstacion, fueraDeRango, controlesSimulacion, crearMonitor, avisoApagado } from './monitor.js';

const RANGOS = { vivo: 'En vivo', '6h': 'Últimas 6 horas', '24h': 'Últimas 24 horas', '7d': 'Últimos 7 días' };

export function crearInicio({ api, atender, irA, fijar, alEntrar }) {
  let datos = null;
  let historia = { clave: '', puntos: [], pedido: 0 };
  let firmaOpciones = '';

  const titulo = h('div', {});
  const indicadores = h('div', { class: 'indicadores' });

  // Gráfico principal
  const selSenal = h('select', { 'aria-label': 'Señal del gráfico', onchange: () => grafico() });
  const selRango = h('select', { 'aria-label': 'Rango del gráfico', onchange: () => grafico() },
    Object.entries(RANGOS).map(([v, t]) => h('option', { value: v }, t)));
  const grande = h('div', { class: 'valor-grande' });
  const lienzo = h('canvas', { class: 'principal', role: 'img', 'aria-label': 'Gráfico de la señal elegida' });
  const eje = h('div', { class: 'eje' });
  const resumen = h('div', { class: 'tres' });
  const tarjetaGrafico = h('section', { class: 'tarjeta' },
    h('div', { class: 'fila envolver' },
      h('h2', {}, 'Monitoreo en tiempo real'),
      h('div', { class: 'controles' }, selSenal, selRango)),
    grande, lienzo, eje, resumen);

  const listaAlertas = h('div', {});
  const tarjetaAlertas = h('section', { class: 'tarjeta' },
    h('div', { class: 'fila' }, h('h2', {}, 'Alertas recientes'),
      h('button', { class: 'texto', onclick: () => irA('alertas') }, 'Ver todas')),
    listaAlertas);

  const ecg = tarjetaEcg();
  const estadoMedico = h('span', {});
  const controlesMedicos = h('div', {});
  let simulacionMedica = null;
  const tarjetaMedica = h('section', { class: 'tarjeta' },
    h('div', { class: 'fila' }, h('h2', {}, 'Paciente · Simulador médico'), estadoMedico), ecg.nodo, avisoApagado(), controlesMedicos);
  // Las tarjetas de estación se conservan entre actualizaciones para que los botones respondan.
  const cortas = new Map();

  const camaras = crearMonitor({ fijar, alEntrar });
  const seccionCamaras = h('div', {},
    h('div', { class: 'fila separada' }, h('h2', {}, 'Cámaras con sensor de caídas'),
      h('button', { class: 'texto', onclick: () => irA('camaras') }, 'Ver cámaras')),
    camaras.caja);
  const rejillaEstaciones = h('div', { class: 'dos' });
  const detalleKit = h('p', { class: 'tenue' });
  const tarjetaEstaciones = h('section', { class: 'tarjeta' },
    h('div', { class: 'fila' }, h('div', {}, h('h2', {}, 'Mis estaciones IoT'), detalleKit),
      h('button', { class: 'texto', onclick: () => irA('estaciones') }, 'Ver detalle')),
    rejillaEstaciones);
  const plan = h('section', { class: 'plan' });

  const vacio = h('section', { class: 'tarjeta' },
    h('p', {}, 'Aún no tienes un kit vinculado.'),
    h('button', { class: 'primario', onclick: () => irA('kit') }, 'Vincular mi kit'));
  const cuerpo = h('div', {},
    tarjetaMedica,
    seccionCamaras,
    indicadores,
    h('div', { class: 'columnas' }, tarjetaGrafico, tarjetaAlertas),
    h('div', { class: 'columnas' }, tarjetaEstaciones, plan));
  const nodo = h('div', {}, titulo, vacio, cuerpo);

  const senalElegida = () => {
    const [id, sensor] = selSenal.value.split(':');
    const estacion = datos?.estaciones.find((e) => e.id === Number(id));
    return { estacion, s: estacion?.sensores.find((x) => x.sensor === sensor) };
  };

  async function pedirHistoria(estacion, sensor, rango) {
    const clave = `${estacion}:${sensor}:${rango}`;
    // El historial agregado se refresca cada 15 s; la vista en vivo usa los datos recientes.
    if (historia.clave === clave && Date.now() - historia.pedido < 15_000) return;
    const pedido = Date.now();
    historia = { clave, pedido, puntos: historia.clave === clave ? historia.puntos : [] };
    try {
      const { puntos } = await api(`historial?estacion=${estacion}&sensor=${sensor}&rango=${rango}`);
      if (historia.clave !== clave) return;
      historia.puntos = puntos;
      grafico();
    } catch {
      historia.pedido = 0;
    }
  }

  function grafico() {
    const { estacion, s } = senalElegida();
    if (!s) return;
    const rango = selRango.value;
    const vivo = rango === 'vivo';
    if (!vivo) pedirHistoria(estacion.id, s.sensor, rango);
    const vigente = historia.clave === `${estacion.id}:${s.sensor}:${rango}`;
    const puntos = vivo ? s.serie.map((p) => ({ t: p.fecha, v: p.valor, min: p.valor, max: p.valor, n: 1 }))
      : (vigente ? historia.puntos : []).map((p) => ({ t: p.inicio, v: p.promedio, min: p.minimo, max: p.maximo, n: p.lecturas }));

    const actual = estacion.conectada ? s.serie.at(-1)?.valor : null;
    const [texto, tono] = !estacion.conectada ? ['SIN SEÑAL', '']
      : fueraDeRango(actual, s.regla) ? ['CRÍTICO', 'mal']
        : fueraDeRango(actual, s.preventiva) ? ['PREVENTIVO', 'aviso'] : ['NORMAL', 'bien'];
    grande.replaceChildren(h('strong', {}, num(actual, s.decimales)), h('span', {}, s.unidad), chip(texto, tono));
    dibujarSerie(lienzo, puntos.map((p) => p.v), {
      sensor: s.sensor, regla: s.regla, preventiva: s.preventiva, posiciones: vivo ? 60 : puntos.length,
    });

    const etiqueta = rango === '7d' || rango === '24h' ? fechaHora : hora;
    eje.replaceChildren(h('span', {}, puntos.length ? etiqueta(puntos[0].t) : 'Sin datos todavía'),
      h('span', {}, puntos.length ? etiqueta(puntos.at(-1).t) : ''));
    const total = puntos.reduce((a, p) => a + p.n, 0);
    const dato = (nombre, v) => h('div', {}, h('small', {}, nombre), h('strong', {}, `${num(v, s.decimales)} ${s.unidad}`));
    resumen.replaceChildren(
      dato('Mínima', total ? Math.min(...puntos.map((p) => p.min)) : null),
      dato('Promedio', total ? puntos.reduce((a, p) => a + p.v * p.n, 0) / total : null),
      dato('Máxima', total ? Math.max(...puntos.map((p) => p.max)) : null));
  }

  function opciones(todas) {
    const estaciones = todas.filter((e) => e.tipo !== 'camara' && !e.apagado);
    const firma = estaciones.map((e) => e.id).join();
    if (firma === firmaOpciones) return;
    firmaOpciones = firma;
    selSenal.replaceChildren(...estaciones.flatMap((e) =>
      e.sensores.map((s) => h('option', { value: `${e.id}:${s.sensor}` }, `${s.nombre} · ${e.nombre} (${e.serie})`))));
    const inicial = estaciones.find((e) => e.tipo === 'iot');
    if (inicial) selSenal.value = `${inicial.id}:temperatura`;
  }

  function promedio(estaciones, sensor) {
    const valores = estaciones.filter((e) => e.conectada)
      .map((e) => e.sensores.find((s) => s.sensor === sensor)?.serie.at(-1)?.valor).filter((v) => v != null);
    return valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null;
  }

  function estacionCorta(e) {
    const [texto, tono] = estadoEstacion(e);
    return h('button', { class: `estacion-corta ${tono}`, onclick: () => irA('estaciones') },
      h('div', { class: 'fila' },
        h('div', { class: 'titulo-estacion' }, h('div', { class: 'icono-caja teal' }, icono('device')),
          h('div', {}, h('strong', {}, e.nombre), h('small', {}, `Kit ${e.serie} · Zona B: IoT`))),
        chip(texto, tono)),
      h('div', { class: 'dos' }, e.sensores.map((s) => h('div', { class: 'dato' }, h('small', {}, s.nombre),
        h('strong', {}, `${num(e.conectada ? s.serie.at(-1)?.valor : null, s.decimales)} ${s.unidad}`)))),
      h('small', {}, `Último reporte: ${hora(e.ultimo_reporte)}`));
  }

  function actualizarPlan() {
    const x = datos.suscripciones[0];
    if (!x) return plan.replaceChildren(h('p', {}, 'Sin suscripción'));
    const siguiente = x.cuotas.find((c) => !c.pagada_en);
    const fila = (a, b) => h('div', { class: 'fila' }, h('span', {}, a), h('strong', {}, b));
    plan.replaceChildren(
      h('div', { class: 'fila' }, h('div', { class: 'icono-caja claro' }, icono('credit')),
        chip(x.estado, x.estado === 'activa' ? 'bien' : 'aviso')),
      h('small', {}, 'PLAN SISTEMPERSONAL'),
      h('p', { class: 'precio' }, soles(siguiente?.monto ?? x.cuotas[0].monto), h('span', {}, ' / mes')),
      fila('Próximo pago', siguiente ? fecha(siguiente.vence) : 'Al día'),
      fila('Cuotas pagadas', `${x.cuotas.filter((c) => c.pagada_en).length} de ${x.cuotas.length}`),
      h('button', { onclick: () => irA('suscripcion') }, 'Ver mi suscripción'),
      h('small', {}, 'Montos sin IGV'));
  }

  return {
    nodo,
    actualizar(nuevos) {
      datos = nuevos;
      const { estaciones, alertas, usuario } = datos;
      const abiertas = alertas.filter((a) => a.estado === 'abierta');
      const h24 = new Date().getHours();
      const saludo = h24 < 12 ? 'Buenos días' : h24 < 19 ? 'Buenas tardes' : 'Buenas noches';
      const apagados = estaciones.filter((e) => e.apagado).length;
      const caidas = estaciones.filter((e) => !e.conectada && !e.apagado).length;
      titulo.replaceChildren(encabezado(`${saludo}, ${usuario.nombre.split(' ')[0]}`,
        !estaciones.length ? 'Vincula tu kit para empezar a monitorear.'
          : abiertas.length ? `Hay ${abiertas.length} alerta(s) abierta(s) que requieren revisión.`
            : apagados ? `${apagados} equipo(s) apagado(s) por la empresa.`
            : caidas ? `${caidas} equipo(s) sin señal.` : 'Tu sistema está funcionando correctamente. Este es el estado de tu kit en tiempo real.',
        h('button', { class: 'primario', onclick: () => irA('configuracion') }, icono('settings', 17), 'Alertas y avisos')));

      vacio.hidden = estaciones.length > 0;
      cuerpo.hidden = !estaciones.length;
      if (!estaciones.length) return;

      const iot = estaciones.filter((e) => e.tipo === 'iot');
      const detalle = (sensor) => {
        const regla = iot[0]?.sensores.find((s) => s.sensor === sensor)?.regla;
        const v = promedio(iot, sensor);
        return v == null ? 'Sin señal' : fueraDeRango(v, regla) ? 'Fuera de rango' : 'Dentro del rango';
      };
      indicadores.replaceChildren(
        indicador('wifi', caidas || apagados ? 'ambar' : 'verde', 'Equipos conectados', `${estaciones.length - caidas - apagados} de ${estaciones.length}`,
          apagados ? `${apagados} apagado(s)` : caidas ? 'Revisa la conexión' : '100 % operativos'),
        indicador('temperature', 'celeste', 'Temperatura promedio', `${num(promedio(iot, 'temperatura'))} °C`, detalle('temperatura')),
        indicador('activity', 'violeta', 'Corriente promedio', `${num(promedio(iot, 'corriente'), 2)} A`, detalle('corriente')),
        indicador('alert', abiertas.length ? 'rojo' : 'ambar', 'Alertas activas', String(abiertas.length),
          abiertas.length ? 'Requieren revisión' : 'Sin pendientes'));

      opciones(estaciones);
      // Sin ningún equipo encendido no se deja el gráfico con el último dato.
      tarjetaGrafico.hidden = !estaciones.some((e) => e.tipo !== 'camara' && !e.apagado);
      const conCamara = estaciones.filter((e) => e.tipo === 'camara');
      seccionCamaras.hidden = !conCamara.length;
      camaras.actualizar(conCamara);
      grafico();

      listaAlertas.replaceChildren(...(alertas.length ? alertas.slice(0, 3).map((a) => itemAlerta(a, atender))
        : [h('div', { class: 'sin-alertas' }, h('div', { class: 'icono-caja verde' }, icono('check')),
          h('strong', {}, 'Sin alertas pendientes'), h('small', {}, 'Todo funciona con normalidad.'))]));

      const medico = estaciones.find((e) => e.tipo === 'simulador');
      tarjetaMedica.hidden = !medico;
      if (medico) {
        estadoMedico.replaceChildren(chip(...estadoEstacion(medico)));
        ecg.actualizar(medico);
        tarjetaMedica.classList.toggle('apagado', medico.apagado);
        if (simulacionMedica?.id !== medico.id) {
          simulacionMedica = { id: medico.id, ...controlesSimulacion(medico, fijar) };
          controlesMedicos.replaceChildren(simulacionMedica.caja);
        }
        simulacionMedica.actualizar(medico);
      }

      detalleKit.textContent = iot[0] ? `Kit ${iot[0].serie} · instalado el ${fecha(iot[0].fecha_instalacion)}` : '';
      const firma = iot.map((e) => e.id).join();
      if (firma !== [...cortas.keys()].join()) {
        cortas.clear();
        for (const e of iot) {
          const cuerpoTarjeta = h('div', {});
          const controles = controlesSimulacion(e, fijar);
          cortas.set(e.id, { cuerpoTarjeta, controles, caja: h('div', {}, cuerpoTarjeta, controles.caja) });
        }
        rejillaEstaciones.replaceChildren(...[...cortas.values()].map((c) => c.caja));
      }
      for (const e of iot) {
        const c = cortas.get(e.id);
        c.cuerpoTarjeta.replaceChildren(estacionCorta(e));
        c.controles.caja.hidden = e.apagado;
        c.controles.actualizar(e);
      }
      actualizarPlan();
    },
  };
}
