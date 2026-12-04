import { h, soles, fecha, sesion, formulario, marca, chip, itemAlerta, encabezado, icono, estructura } from './comun.js';
import { crearMonitor, textoLimite } from './monitor.js';
import { crearInicio } from './inicio.js';
import { crearAlarma } from './alarma.js';
import { crearReporte } from './reporte.js';
import { tarjetaCamaraCelular } from './camara.js';

const s = sesion('sp-cliente');
const raiz = document.getElementById('raiz');
const SECCIONES = {
  inicio: ['Inicio', 'grid'],
  estaciones: ['Mis estaciones', 'device'],
  camaras: ['Cámaras', 'camera'],
  reporte: ['Reporte médico', 'activity'],
  alertas: ['Alertas', 'bell'],
  suscripcion: ['Suscripción', 'credit'],
  kit: ['Vincular kit', 'wifi'],
  configuracion: ['Configuración', 'settings'],
  ayuda: ['Ayuda', 'help'],
};
let ui = null;
let datos = null;
let seccion = 'inicio';
let turno = 0; // invalida el ciclo de actualización anterior
let firmas = {};
let camaraAbierta = null; // id de la cámara en la que se entró

function pantallaAcceso(registro = false) {
  turno++;
  ui?.alarma.detener();
  ui = null;
  const campos = [['correo', 'Correo electrónico', 'email'], ['clave', 'Contraseña', 'password']];
  if (registro) campos.unshift(['nombre', 'Nombre completo']);
  const pestana = (texto, esRegistro) => h('button', {
    type: 'button', class: registro === esRegistro ? 'activa' : '', onclick: () => pantallaAcceso(esRegistro),
  }, texto);
  raiz.replaceChildren(h('div', { class: 'acceso' },
    marca(),
    h('div', { class: 'tarjeta' },
      h('p', { class: 'sobretitulo' }, 'Portal del cliente'),
      h('h1', {}, registro ? 'Crea tu cuenta' : 'Bienvenido de nuevo'),
      h('p', { class: 'tenue' }, registro ? 'Registra tus datos para acceder al monitoreo del kit.' : 'Ingresa para supervisar tus estaciones y alertas.'),
      h('div', { class: 'selector' }, pestana('Iniciar sesión', false), pestana('Crear cuenta', true)),
      formulario(campos, registro ? 'Crear cuenta y continuar' : 'Ingresar al panel', async (v) => {
        const r = await s.api(registro ? 'registro' : 'login', v);
        if (r.rol !== 'cliente') throw new Error('Esta cuenta es del equipo de la empresa. Usa su app o /admin');
        s.token = r.token;
        iniciar();
      })),
    h('p', { class: 'pie' }, 'Cuida a tu familiar aunque no puedas estar a su lado. · Demostración académica')));
}

async function atender(a) {
  await s.api(`alertas/${a.id}/atender`, {}).catch((e) => alert(e.message));
}

async function fijar(id, escenario) {
  await s.api(`estaciones/${id}/escenario`, { escenario }).catch((e) => alert(e.message));
}

function armar() {
  const monitor = crearMonitor({ fijar });
  // Entrar a una cámara dispara su caso: reproduce la caída y el sensor la reporta.
  const entrarCamara = (e) => {
    camaraAbierta = e.id;
    ui.base.mostrar('camaras');
    if (e.conectada && e.escenario !== 'caida') fijar(e.id, 'caida');
  };
  const camaras = crearMonitor({ fijar, alEntrar: (e) => (camaraAbierta === e.id ? null : entrarCamara(e)) });
  const volver = h('button', { onclick: () => { camaraAbierta = null; pintar(); } }, 'Ver todas las cámaras');
  const camaraCelular = tarjetaCamaraCelular({
    traer: () => s.imagen('camara-en-vivo'),
    puntos: () => s.api('camara-en-vivo/puntos'),
    simular: (caida) => {
      const camara = datos.estaciones.find((e) => e.tipo === 'camara' && e.conectada && !e.apagado);
      if (camara) fijar(camara.id, caida ? 'caida' : 'normal');
    },
  });
  const inicio = crearInicio({
    api: (r) => s.api(r), atender, fijar, alEntrar: (e) => entrarCamara(e), irA: (id) => ui.base.mostrar(id),
  });
  const alarma = crearAlarma({
    atender,
    quitar: () => s.api('alarmas/quitar', {}).catch((e) => alert(e.message)),
  });
  const base = estructura({
    secciones: SECCIONES,
    titulo: 'Panel del cliente',
    usuario: datos.usuario,
    alSalir: salir,
    alCambiar: (id) => {
      if (id !== 'camaras') camaraAbierta = null;
      seccion = id;
      if (ui) {
        pintar();
        if (id === 'reporte') ui.reporte.cargar();
      }
    },
  });
  const alertas = h('div', {});
  const suscripcion = h('div', {});
  const umbrales = h('div', {});

  base.vistas.inicio.append(inicio.nodo);
  base.vistas.estaciones.append(
    encabezado('Mis estaciones', 'Señales en vivo de los equipos vinculados a tu kit.'), monitor.caja);
  base.vistas.camaras.append(
    encabezado('Cámaras', 'La del celular es video en vivo. Las demás son grabaciones de prueba (UR Fall Detection Dataset): entra a una para reproducir su caso.', volver),
    camaraCelular.caja,
    camaras.caja);
  const reporte = crearReporte((r) => s.api(r));
  base.vistas.reporte.append(reporte.nodo);
  base.vistas.alertas.append(
    encabezado('Alertas', 'Eventos detectados en tus equipos.', h('button', {
      class: 'primario',
      onclick: async () => {
        for (const a of datos.alertas.filter((x) => !x.atendida_en)) await atender(a);
      },
    }, icono('check', 16), 'Marcar todo como atendido')), alertas);
  base.vistas.suscripcion.append(encabezado('Suscripción', 'Tu plan, sus cuotas y la próxima fecha de pago.'), suscripcion);
  base.vistas.kit.append(
    encabezado('Vincular un kit', 'La suscripción empieza el día en que lo vinculas.'),
    h('section', { class: 'tarjeta estrecha' },
      h('p', { class: 'tenue' }, 'Escribe la serie y el código de activación entregados en la instalación.'),
      formulario([['serie', 'Serie del kit'], ['codigo', 'Código de activación']], 'Vincular', async (v) => {
        await s.api('kits/vincular', v);
        base.mostrar('inicio');
      })));
  const casilla = h('input', {
    type: 'checkbox', checked: localStorage.getItem('sp-sonido') !== 'no',
    onchange: (e) => localStorage.setItem('sp-sonido', e.target.checked ? 'si' : 'no'),
  });
  base.vistas.configuracion.append(
    encabezado('Configuración', 'Umbrales vigentes y avisos en este dispositivo.'),
    h('section', { class: 'tarjeta estrecha' }, h('h2', {}, 'Umbrales de alerta'),
      h('p', { class: 'tenue' }, 'Los define el equipo técnico de SistemPersonal.'), umbrales),
    h('section', { class: 'tarjeta estrecha' }, h('h2', {}, 'Sonido'),
      h('label', { class: 'casilla' }, casilla, 'Sonar mientras haya una alarma crítica sin atender')));
  const pregunta = (q, r) => h('details', {}, h('summary', {}, q), h('p', {}, r));
  base.vistas.ayuda.append(
    encabezado('Ayuda y soporte', 'Respuestas rápidas sobre la plataforma.'),
    h('section', { class: 'tarjeta estrecha' },
      pregunta('¿Cómo vinculo mi kit?', 'Entra a Vincular kit y escribe la serie y el código de activación.'),
      pregunta('¿Por qué una estación figura sin señal?', 'No ha enviado datos en los últimos segundos. Revisa su alimentación y el Wi-Fi.'),
      pregunta('¿Qué hace el botón Atender?', 'Deja constancia de que viste la alerta. Se cierra sola cuando el valor vuelve a la normalidad.'),
      pregunta('¿Cómo pago mi suscripción?', 'En esta versión no hay pagos en línea. El equipo registra cada cuota.')));

  base.nodo.querySelector('main').prepend(alarma.nodo);
  ui = { base, monitor, camaras, camaraCelular, reporte, volver, inicio, alarma, alertas, suscripcion, umbrales };
  raiz.replaceChildren(base.nodo);
  base.mostrar(seccion);
}

// Solo redibuja una sección cuando sus datos cambian, para no perder el desplazamiento.
function siCambia(nombre, valor, dibujar) {
  const firma = JSON.stringify(valor);
  if (firmas[nombre] === firma) return;
  firmas[nombre] = firma;
  dibujar();
}

function pintarSuscripcion() {
  const conIgv = (c) => soles(Math.round(c * (1 + datos.igv)));
  ui.suscripcion.replaceChildren(...(datos.suscripciones.length ? datos.suscripciones.map((x) => {
    const pagadas = x.cuotas.filter((c) => c.pagada_en).length;
    return h('section', { class: 'tarjeta estrecha' },
      h('div', { class: 'fila' }, h('h2', {}, `Kit ${x.serie}`), chip(x.estado, x.estado === 'activa' ? 'bien' : 'aviso')),
      h('p', {}, `Vigencia: ${fecha(x.inicio)} a ${fecha(x.fin)} (${x.diasRestantes} días restantes)`),
      h('p', { class: 'tenue' }, `Anual ${soles(x.monto_anual)} sin IGV (${conIgv(x.monto_anual)} con IGV)`),
      h('progress', { max: x.cuotas.length, value: pagadas }),
      h('p', { class: 'tenue' }, `${pagadas} de ${x.cuotas.length} cuotas pagadas`),
      x.atrasadas > 0 && h('p', { class: 'error' }, `Cuotas atrasadas: ${x.atrasadas}`),
      h('table', {},
        h('tr', {}, ['N.°', 'Vence', 'Con IGV', 'Estado'].map((t) => h('th', {}, t))),
        x.cuotas.map((c) => h('tr', {},
          [c.numero, fecha(c.vence), conIgv(c.monto), c.pagada_en ? 'Pagada' : 'Pendiente'].map((t) => h('td', {}, t))))));
  }) : [h('p', { class: 'tarjeta' }, 'No tienes suscripciones.')]));
}

function pintar() {
  const abiertas = datos.alertas.filter((a) => a.estado === 'abierta').length;
  ui.base.contar('alertas', abiertas);
  ui.alarma.actualizar(datos.estaciones, datos.alertas);
  const apagados = datos.estaciones.filter((e) => e.apagado).length;
  const caidas = datos.estaciones.filter((e) => !e.conectada && !e.apagado).length;
  ui.base.estado.replaceChildren(abiertas ? chip(`${abiertas} alerta(s) abierta(s)`, 'mal vivo')
    : apagados ? chip(`${apagados} equipo(s) apagado(s)`, 'aviso')
      : caidas ? chip(`${caidas} sin señal`, 'aviso vivo')
      : datos.orden ? chip(`Instalación ${datos.orden.estado}`, 'aviso')
        : chip(datos.estaciones.length ? 'Sistemas operativos' : 'Sin kit', 'bien vivo'));

  if (seccion === 'inicio') ui.inicio.actualizar(datos);
  if (seccion === 'estaciones') ui.monitor.actualizar(datos.estaciones.filter((e) => e.tipo !== 'camara'));
  if (seccion === 'camaras') {
    const todas = datos.estaciones.filter((e) => e.tipo === 'camara');
    const abierta = todas.filter((e) => e.id === camaraAbierta);
    ui.volver.hidden = !abierta.length;
    ui.camaras.caja.classList.toggle('solo', abierta.length > 0);
    ui.camaraCelular.caja.hidden = abierta.length > 0;
    ui.camaras.actualizar(abierta.length ? abierta : todas);
  }
  if (seccion === 'alertas') {
    siCambia('alertas', datos.alertas, () => ui.alertas.replaceChildren(
      ...(datos.alertas.length ? datos.alertas.map((a) => itemAlerta(a, atender))
        : [h('p', { class: 'tarjeta' }, 'No hay alertas.')])));
  }
  if (seccion === 'suscripcion') siCambia('suscripcion', datos.suscripciones, pintarSuscripcion);
  if (seccion === 'configuracion') {
    const sensores = new Map(datos.estaciones.flatMap((e) => e.sensores).map((x) => [x.sensor, x]));
    siCambia('umbrales', [...sensores.values()].map((x) => x.regla), () => ui.umbrales.replaceChildren(
      h('table', {}, [...sensores.values()].map((x) =>
        h('tr', {}, h('td', {}, x.nombre), h('td', {}, x.sensor === 'caida' ? 'Alarma al detectar una caída'
          : `Preventivo: ${textoLimite(x.preventiva)} · Crítico: ${textoLimite(x.regla)} ${x.unidad}`))))));
  }
}

async function ciclo(miTurno) {
  try {
    const nuevos = await s.api('yo');
    if (miTurno !== turno) return;
    datos = nuevos;
    if (!ui) armar();
    pintar();
  } catch (error) {
    if (miTurno !== turno) return;
    if (error.estado === 401 || error.estado === 403) return salir();
    if (ui) ui.base.estado.replaceChildren(chip('Sin servidor', 'mal'));
    else raiz.replaceChildren(h('p', { class: 'error' }, 'No se pudo conectar con el servidor.'));
  }
  setTimeout(() => miTurno === turno && ciclo(miTurno), 1500);
}

async function salir() {
  turno++;
  ui?.alarma.detener();
  await s.api('logout', {}).catch(() => {});
  s.token = null;
  datos = null;
  pantallaAcceso();
}

function iniciar() {
  ui = null;
  seccion = 'inicio';
  camaraAbierta = null;
  firmas = {};
  ciclo(++turno);
}

if (s.token) iniciar();
else pantallaAcceso();
