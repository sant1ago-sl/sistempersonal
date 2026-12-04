// Software de la empresa. No muestra cámaras, alertas ni lecturas de los clientes.
// Todas las pantallas salen de la misma consulta (tablero) y se actualizan solas.
import { h, soles, fecha, sesion, formulario, marca, chip, indicador, encabezado, estructura } from './comun.js';

const s = sesion('sp-admin');
const raiz = document.getElementById('raiz');
const SECCIONES = {
  panel: ['Panel', 'grid'],
  estadisticas: ['Estadísticas', 'activity'],
  clientes: ['Clientes', 'users'],
  cobranza: ['Cobranza', 'credit'],
  caja: ['Caja', 'shield'],
  kits: ['Instalaciones', 'device'],
  config: ['Configuración', 'settings'],
};
const TONOS = { pendiente: 'aviso', 'en curso': 'aviso vivo', completada: 'bien', 'por activar': 'aviso', activa: 'bien', 'por vencer': 'aviso', 'con atraso': 'mal', vencida: 'mal', 'en línea': 'bien', 'sin señal': 'aviso' };
const dinero = (n) => (n < 0 ? `(${soles(-n)})` : soles(n)); // negativos entre paréntesis
const nombreMes = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('es-PE', { month: 'short', year: '2-digit' });

let ui = null;
let datos = null;
let ficha = null;
let seccion = 'panel';
let abierto = null; // id del cliente cuya ficha está abierta
let turno = 0;

// ---------- piezas ----------
function notificar(texto, mal = false) {
  const n = h('div', { class: `notificacion ${mal ? 'mal' : ''}`, role: 'status' }, texto);
  document.body.append(n);
  setTimeout(() => n.remove(), 4000);
}

// Evita el doble clic, avisa el resultado y refresca la pantalla.
function boton(texto, fn, { clase = '', confirmar, listo = 'Hecho' } = {}) {
  const b = h('button', {
    class: clase,
    onclick: async () => {
      if (confirmar && !window.confirm(confirmar)) return;
      b.disabled = true;
      try {
        await fn();
        notificar(listo);
        await traer();
      } catch (e) {
        notificar(e.message, true);
      }
      b.disabled = false;
    },
  }, texto);
  return b;
}

// columnas: [título, función(fila), esNumero]
function tabla(columnas, filas, { vacio = 'Sin registros.', totales } = {}) {
  if (!filas.length) return h('p', { class: 'tenue' }, vacio);
  const celda = (etiqueta, contenido, numero) => h(etiqueta, { class: numero ? 'num' : '' }, contenido ?? '-');
  return h('div', { class: 'desplazable' }, h('table', { class: 'datos' },
    h('thead', {}, h('tr', {}, columnas.map(([t, , n]) => celda('th', t, n)))),
    h('tbody', {}, filas.map((f) => h('tr', {}, columnas.map(([, valor, n]) => celda('td', valor(f), n))))),
    totales && h('tfoot', {}, h('tr', {}, totales.map((t, i) => celda('td', t, columnas[i][2]))))));
}
const tarjeta = (titulo, ...contenido) => h('section', { class: 'tarjeta' }, h('h2', {}, titulo), ...contenido);

// Gráfico de columnas verticales. series: [nombre, valores]
function grafico(titulo, etiquetas, series, formato = (v) => String(v)) {
  const canvas = h('canvas', { class: 'columnas-grafico', role: 'img', 'aria-label': titulo });
  const colores = ['#0e8f84', '#10324f'];
  const caja = tarjeta(titulo, canvas,
    series.length > 1 && h('div', { class: 'leyenda' }, series.map(([n], i) => h('span', { class: `c${i + 1}` }, n))));
  requestAnimationFrame(() => {
    const escala = window.devicePixelRatio || 1;
    const { clientWidth: ancho, clientHeight: alto } = canvas;
    if (!ancho || !etiquetas.length) return;
    canvas.width = ancho * escala;
    canvas.height = alto * escala;
    const c = canvas.getContext('2d');
    c.scale(escala, escala);
    const base = alto - 20;
    const maximo = Math.max(1, ...series.flatMap(([, v]) => v));
    c.strokeStyle = '#e8edf0';
    for (let i = 0; i <= 4; i++) {
      const y = 18 + ((base - 18) * i) / 4;
      c.beginPath(); c.moveTo(0, y); c.lineTo(ancho, y); c.stroke();
    }
    const grupo = ancho / etiquetas.length;
    const columna = Math.min(46, (grupo * 0.7) / series.length);
    c.textAlign = 'center';
    etiquetas.forEach((etiqueta, i) => {
      const centro = grupo * (i + 0.5);
      series.forEach(([, valores], j) => {
        const altura = (valores[i] / maximo) * (base - 18);
        const x = centro - (columna * series.length) / 2 + columna * j;
        c.fillStyle = colores[j];
        c.fillRect(x + 1, base - altura, columna - 2, altura);
        if (columna >= 30 || series.length === 1) {
          c.fillStyle = '#475569';
          c.font = '10px system-ui';
          c.fillText(formato(valores[i]), x + columna / 2, base - altura - 4);
        }
      });
      c.fillStyle = '#64748b';
      c.font = '11px system-ui';
      c.fillText(etiqueta, centro, alto - 5);
    });
  });
  return caja;
}
const corto = (centimos) => (centimos >= 100_000 ? `${(centimos / 100_000).toFixed(1)}k` : String(Math.round(centimos / 100)));

// ---------- secciones: devuelven nodos a partir de `datos` ----------
function panel() {
  const r = datos.resumen;
  const saldo = r.ingresos - r.egresos;
  const atrasadas = datos.pendientes.filter((p) => p.atrasada);
  const problemas = datos.equipos.filter((e) => e.estado !== 'en línea');
  return [
    h('div', { class: 'indicadores' },
      indicador('users', 'celeste', 'Clientes activos', String(r.clientesActivos), `${r.clientes} registrados`),
      indicador('credit', 'verde', 'Ingreso mensual recurrente', soles(r.ingresoRecurrente), 'Suscripciones vigentes'),
      indicador('activity', 'verde', 'Cobrado este mes', soles(r.cobradoMes), `${r.cobranza} % de cuotas vencidas cobradas`),
      indicador('alert', r.atrasado ? 'rojo' : 'verde', 'Atrasado', soles(r.atrasado), `${atrasadas.length} cuota(s)`),
      indicador('grid', saldo < 0 ? 'rojo' : 'celeste', 'Saldo de caja', dinero(saldo), 'Acumulado registrado'),
      indicador('wifi', r.equiposEncendidos < r.equipos ? 'ambar' : 'verde', 'Equipos encendidos', `${r.equiposEncendidos} de ${r.equipos}`, `${r.sinSenal} sin señal`)),
    grafico('Entradas y salidas por mes (S/)', datos.porMes.map((m) => nombreMes(m.mes)),
      [['Entra', datos.porMes.map((m) => m.ingresos)], ['Sale', datos.porMes.map((m) => m.egresos)]], corto),
    h('div', { class: 'rejilla-2' },
      tarjeta('Cuotas atrasadas', tabla([
        ['Cliente', (p) => p.cliente], ['Venció', (p) => fecha(p.vence)], ['Monto', (p) => soles(p.monto), true],
        ['', (p) => botonCobrar(p)],
      ], atrasadas, { vacio: 'Nadie está atrasado.' })),
      tarjeta('Equipos que no están en línea', tabla([
        ['Cliente', (e) => e.cliente], ['Equipo', (e) => e.nombre], ['Estado', (e) => chip(e.estado, TONOS[e.estado] ?? '')],
      ], problemas, { vacio: 'Todos los equipos están en línea.' }))),
  ];
}

function botonCobrar(p) {
  return boton('Registrar pago', () => s.api(`admin/cuotas/${p.id}/pagar`, {}), {
    clase: 'primario',
    confirmar: `¿Registrar el pago de ${soles(p.monto)} de ${p.cliente}? No se puede deshacer.`,
    listo: 'Pago registrado',
  });
}

function estadisticas() {
  const meses = datos.porMes.map((m) => nombreMes(m.mes));
  const r = datos.resumen;
  const m = datos.modelo;
  const avance = (r.clientesActivos / m.puntoEquilibrio) * 100;
  const total = (lista, campo) => lista.reduce((a, x) => a + x[campo], 0);
  return [
    h('div', { class: 'rejilla-2' },
      grafico('Clientes nuevos por mes', meses, [['Clientes nuevos', datos.porMes.map((x) => x.clientesNuevos)]]),
      grafico('Cuotas: esperado y cobrado (S/)', meses,
        [['Esperado', datos.porMes.map((x) => x.cuotasEsperadas)], ['Cobrado', datos.porMes.map((x) => x.cuotasCobradas)]], corto),
      grafico('Ingresos por concepto (S/)', datos.ingresosPorCategoria.map((x) => x.categoria),
        [['Ingresos', datos.ingresosPorCategoria.map((x) => x.monto)]], corto),
      grafico('Egresos por categoría (S/)', datos.egresosPorCategoria.map((x) => x.categoria),
        [['Egresos', datos.egresosPorCategoria.map((x) => x.monto)]], corto)),
    tarjeta('Resumen mensual', tabla([
      ['Mes', (x) => nombreMes(x.mes)], ['Clientes nuevos', (x) => x.clientesNuevos, true],
      ['Entra', (x) => soles(x.ingresos), true], ['Sale', (x) => `(${soles(x.egresos)})`, true],
      ['Saldo del mes', (x) => dinero(x.saldo), true], ['Acumulado', (x) => dinero(x.acumulado), true],
    ], datos.porMes, {
      totales: ['Total', total(datos.porMes, 'clientesNuevos'), soles(r.ingresos), `(${soles(r.egresos)})`, dinero(r.ingresos - r.egresos), ''],
    })),
    h('div', { class: 'rejilla-2' },
      tarjeta('Suscripciones por estado', tabla([
        ['Estado', (x) => chip(x.estado, TONOS[x.estado])], ['Cantidad', (x) => x.total, true],
      ], datos.suscripcionesPorEstado)),
      tarjeta('Equipos por tipo', tabla([
        ['Tipo', (x) => x.tipo], ['Instalados', (x) => x.instalados, true], ['En línea', (x) => x.enLinea, true],
        ['Sin señal', (x) => x.sinSenal, true], ['Apagados', (x) => x.apagados, true],
      ], datos.equiposPorTipo))),
    tarjeta('Clientes por valor', tabla([
      ['Cliente', (c) => c.nombre], ['Pagado', (c) => soles(c.pagado), true], ['Por cobrar', (c) => soles(c.pendiente), true],
      ['Atrasado', (c) => soles(c.atrasado), true], ['Suscripción', (c) => chip(c.suscripcion, TONOS[c.suscripcion] ?? '')],
    ], [...datos.clientes].sort((a, b) => b.pagado - a.pagado))),
    tarjeta('Avance frente al plan',
      h('p', {}, `Punto de equilibrio 2027: ${m.puntoEquilibrio} clientes. Activos hoy: ${r.clientesActivos} (${avance.toFixed(1)} %).`),
      h('progress', { max: m.puntoEquilibrio, value: r.clientesActivos }),
      h('p', { class: 'tenue' }, `El plan proyecta ${m.clientesPlan2027} clientes nuevos en 2027. Los datos actuales son de ejemplo.`)),
  ];
}

// Formularios y filtros se crean una sola vez para no borrar lo que se escribe.
function montarClientes(contenedor) {
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre, correo o kit', 'aria-label': 'Buscar cliente' });
  const estado = h('select', { 'aria-label': 'Estado' }, h('option', { value: '' }, 'Todos los estados'),
    ['activa', 'con atraso', 'por vencer', 'vencida', 'instalación pendiente', 'sin kit'].map((e) => h('option', { value: e }, e)));
  const lista = h('div', {});
  const credenciales = h('pre', { class: 'claves', hidden: true });
  const automatico = h('input', { type: 'checkbox', checked: true });
  const alta = formulario([['nombre', 'Nombre completo'], ['correo', 'Correo', 'email'], ['direccion', 'Dirección de instalación']], 'Registrar pago y crear orden de instalación', async (v) => {
    const r = await s.api('admin/altas', { ...v, cobroAutomatico: automatico.checked });
    credenciales.textContent = ['Pago registrado y orden creada. Entrégale estos datos al cliente (la contraseña no se vuelve a mostrar):',
      `Correo: ${r.correo}`, `Contraseña: ${r.clave}`, `Kit reservado: ${r.serie}`,
      'Un técnico debe instalar y activar los equipos; la suscripción empieza al terminar.'].join('\n');
    credenciales.hidden = false;
    notificar('Orden de instalación creada');
    await traer();
    automatico.checked = true;
  });
  alta.querySelector('button').before(h('label', { class: 'casilla' }, automatico, 'Cobro automático de las cuotas (simulado)'));
  const cartera = h('div', {}, tarjeta('Nuevo cliente', alta, credenciales),
    tarjeta('Cartera', h('div', { class: 'filtros' }, buscar, estado), lista));
  const detalle = h('div', {});
  contenedor.append(cartera, detalle);

  function pintar() {
    cartera.hidden = Boolean(abierto);
    detalle.hidden = !abierto;
    if (abierto) return pintarFicha(detalle);
    const q = buscar.value.trim().toLowerCase();
    const filtrados = datos.clientes.filter((c) =>
      (!q || `${c.nombre} ${c.correo} ${c.kits.join(' ')}`.toLowerCase().includes(q)) && (!estado.value || c.suscripcion === estado.value));
    lista.replaceChildren(tabla([
      ['Cliente', (c) => h('div', {}, h('strong', {}, c.nombre), h('br'), h('small', {}, c.correo))],
      ['Kit', (c) => c.kits.join(', ') || '-'],
      ['Equipos encendidos', (c) => `${c.encendidos} de ${c.equipos}`, true],
      ['Suscripción', (c) => chip(c.suscripcion, TONOS[c.suscripcion] ?? '')],
      ['Cobro', (c) => (c.automatico ? 'Automático' : 'Manual')],
      ['Pagado', (c) => soles(c.pagado), true],
      ['Atrasado', (c) => soles(c.atrasado), true],
      ['', (c) => h('button', { class: 'primario', onclick: () => { abierto = c.id; ficha = null; traer(); } }, 'Ver ficha')],
    ], filtrados, { vacio: 'Ningún cliente coincide.' }));
  }
  buscar.addEventListener('input', pintar);
  estado.addEventListener('change', pintar);
  return pintar;
}

function pintarFicha(contenedor) {
  if (!ficha) return contenedor.replaceChildren(h('p', { class: 'tarjeta' }, 'Cargando ficha…'));
  const c = ficha.cliente;
  const todos = (activa) => s.api(`admin/clientes/${c.id}/equipos`, { activa });
  contenedor.replaceChildren(
    encabezado(c.nombre, `${c.correo} · kit ${c.kits.join(', ') || 'sin asignar'}`,
      h('div', { class: 'controles' },
        h('button', { onclick: () => { abierto = null; pintar(); } }, 'Volver a clientes'),
        c.equipos > 0 && boton('Encender todos', () => todos(true), { listo: 'Equipos encendidos' }),
        c.equipos > 0 && boton('Apagar todos', () => todos(false), {
          clase: 'peligroso', listo: 'Equipos apagados',
          confirmar: `¿Apagar TODOS los equipos de ${c.nombre}? Se detiene el monitoreo del paciente y sus alarmas.`,
        }),
        c.kits.length > 0 && boton(c.automatico ? 'Pasar a cobro manual' : 'Activar cobro automático',
          () => s.api(`admin/clientes/${c.id}/cobro-automatico`, { activo: !c.automatico })))),
    h('div', { class: 'indicadores' },
      indicador('wifi', c.encendidos < c.equipos ? 'ambar' : 'verde', 'Equipos encendidos', `${c.encendidos} de ${c.equipos}`, 'Con sensor'),
      indicador('credit', 'verde', 'Total pagado', soles(c.pagado), 'Sin IGV'),
      indicador('alert', c.atrasado ? 'rojo' : 'verde', 'Atrasado', soles(c.atrasado), `Por cobrar ${soles(c.pendiente)}`),
      indicador('users', 'celeste', 'Suscripción', c.suscripcion, c.automatico ? 'Cobro automático' : 'Cobro manual')),
    tarjeta('Equipos asignados', tabla([
      ['Equipo', (e) => e.nombre], ['Kit', (e) => e.serie], ['Estado', (e) => chip(e.estado, TONOS[e.estado] ?? '')],
      ['', (e) => boton(e.activa ? 'Apagar' : 'Encender', () => s.api(`admin/estaciones/${e.id}/activar`, { activa: !e.activa }), {
        clase: e.activa ? 'peligroso' : 'primario',
        listo: e.activa ? `${e.nombre} apagado` : `${e.nombre} encendido`,
        confirmar: e.activa ? `¿Apagar ${e.nombre} de ${c.nombre}?` : null,
      })],
    ], ficha.equipos, { vacio: 'Sin equipos.' }),
    h('p', { class: 'tenue' }, 'El kit incluye además 2 estaciones de soldadura y 2 multímetros, que no tienen sensor.')),
    ...ficha.suscripciones.map((x) => tarjeta(`Cuotas del kit ${x.serie}`, tabla([
      ['N.°', (q) => q.numero, true], ['Vence', (q) => fecha(q.vence)], ['Monto', (q) => soles(q.monto), true],
      ['Pago', (q) => (q.pagada_en ? `Pagada el ${fecha(q.pagada_en)}`
        : botonCobrar({ id: q.id, monto: q.monto, cliente: c.nombre }))],
    ], x.cuotas))),
    tarjeta('Historial de pagos', tabla([
      ['Fecha', (p) => fecha(p.fecha)], ['Tipo', (p) => p.categoria], ['Detalle', (p) => p.concepto], ['Monto', (p) => soles(p.monto), true],
    ], ficha.pagos, { vacio: 'Todavía no ha pagado nada.' })));
}

function cobranza() {
  const hoy = new Date().toLocaleDateString('en-CA');
  const en30 = new Date(Date.now() + 30 * 86_400_000).toLocaleDateString('en-CA');
  const atrasadas = datos.pendientes.filter((p) => p.atrasada);
  const proximas = datos.pendientes.filter((p) => p.vence >= hoy && p.vence <= en30);
  const columnas = [
    ['Cliente', (p) => p.cliente], ['Kit', (p) => p.serie], ['Cuota', (p) => p.numero, true], ['Vence', (p) => fecha(p.vence)],
    ['Monto', (p) => soles(p.monto), true], ['Cobro', (p) => (p.automatico ? 'Automático' : 'Manual')], ['', botonCobrar],
  ];
  const total = (l) => soles(l.reduce((a, p) => a + p.monto, 0));
  return [
    tarjeta(`Atrasadas: ${total(atrasadas)}`, tabla(columnas, atrasadas, { vacio: 'Nadie está atrasado.' })),
    tarjeta(`Vencen en los próximos 30 días: ${total(proximas)}`,
      h('p', { class: 'tenue' }, 'Las de cobro automático se registran solas el día que vencen (simulado).'),
      tabla(columnas, proximas, { vacio: 'No hay cuotas próximas.' })),
  ];
}

function montarCaja(contenedor) {
  const hoy = new Date().toLocaleDateString('en-CA');
  const mes = h('select', { 'aria-label': 'Mes' }, h('option', { value: '' }, 'Todos los meses'));
  const tipo = h('select', { 'aria-label': 'Tipo' }, h('option', { value: '' }, 'Entradas y salidas'),
    h('option', { value: 'ingreso' }, 'Solo entradas'), h('option', { value: 'egreso' }, 'Solo salidas'));
  const lista = h('div', {});
  const error = h('p', { class: 'error', role: 'alert' });
  const formEgreso = h('form', {
    class: 'campos',
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      const enviar = e.target.querySelector('button');
      enviar.disabled = true;
      try {
        await s.api('admin/egresos', Object.fromEntries(new FormData(e.target)));
        e.target.reset();
        notificar('Egreso registrado');
        await traer();
      } catch (err) {
        error.textContent = err.message;
      }
      enviar.disabled = false;
    },
  },
  h('label', {}, 'Fecha', h('input', { name: 'fecha', type: 'date', value: hoy, max: hoy, required: true })),
  h('label', {}, 'Categoría', h('select', { name: 'categoria' },
    ['Materiales', 'Transporte', 'Mantenimiento', 'Servicios', 'Otros'].map((c) => h('option', {}, c)))),
  h('label', {}, 'Concepto', h('input', { name: 'concepto', required: true, maxlength: 120 })),
  h('label', {}, 'Monto (S/)', h('input', { name: 'monto', type: 'number', step: '0.01', min: '0.01', required: true })),
  h('button', { class: 'primario' }, 'Registrar egreso'));
  contenedor.append(
    tarjeta('Registrar un gasto adicional',
      h('p', { class: 'tenue' }, 'Los costos fijos del mes y los materiales de cada kit se registran solos.'), formEgreso, error),
    tarjeta('Movimientos', h('div', { class: 'filtros' }, mes, tipo), lista));

  function pintar() {
    const opciones = datos.porMes.map((m) => m.mes);
    if (mes.options.length !== opciones.length + 1) {
      const elegido = mes.value;
      mes.replaceChildren(h('option', { value: '' }, 'Todos los meses'), ...opciones.map((m) => h('option', { value: m }, nombreMes(m))));
      mes.value = elegido;
    }
    const filas = datos.movimientos.filter((m) => m.fecha.startsWith(mes.value) && (!tipo.value || m.tipo === tipo.value));
    const neto = filas.reduce((a, m) => a + (m.tipo === 'ingreso' ? m.monto : -m.monto), 0);
    lista.replaceChildren(tabla([
      ['Fecha', (m) => fecha(m.fecha)], ['Categoría', (m) => m.categoria], ['Concepto', (m) => m.concepto], ['Cliente', (m) => m.cliente],
      ['Entra', (m) => (m.tipo === 'ingreso' ? h('span', { class: 'entra' }, soles(m.monto)) : ''), true],
      ['Sale', (m) => (m.tipo === 'egreso' ? h('span', { class: 'sale' }, `(${soles(m.monto)})`) : ''), true],
    ], filas, { totales: ['Saldo', '', '', '', '', dinero(neto)] }));
  }
  mes.addEventListener('change', pintar);
  tipo.addEventListener('change', pintar);
  return pintar;
}

let ultimoTecnico = null; // la contraseña se muestra una sola vez

function asignador(o) {
  if (o.estado !== 'pendiente') return o.tecnico ?? '-';
  const lista = h('select', { 'aria-label': `Técnico para ${o.cliente}` },
    h('option', { value: '' }, o.tecnico ?? 'Sin asignar'),
    datos.instaladores.map((i) => h('option', { value: i.id }, i.nombre)));
  lista.addEventListener('change', async () => {
    if (!lista.value) return;
    try {
      await s.api(`admin/ordenes/${o.id}/asignar`, { tecnicoId: Number(lista.value) });
      notificar('Técnico asignado');
      await traer();
    } catch (e) {
      notificar(e.message, true);
    }
  });
  return lista;
}

function instalaciones() {
  const pendientes = datos.ordenes.filter((o) => o.estado !== 'completada').length;
  const nuevoTecnico = formulario([['nombre', 'Nombre del técnico'], ['correo', 'Correo', 'email']], 'Crear técnico', async (v) => {
    const r = await s.api('admin/instaladores', v);
    ultimoTecnico = `Técnico creado. Contraseña (no se vuelve a mostrar): ${r.clave}
Correo: ${r.correo}`;
    notificar('Técnico creado');
    await traer();
  });
  return [
    h('div', { class: 'indicadores' },
      indicador('device', 'verde', 'Instalaciones por hacer', String(pendientes), 'Pendientes o en curso'),
      indicador('users', 'celeste', 'Técnicos', String(datos.instaladores.length), 'Con acceso a su app'),
      indicador('grid', 'celeste', 'Kits en stock', String(datos.kits.filter((k) => !k.cliente_id).length), 'Disponibles')),
    tarjeta('Órdenes de instalación',
      h('p', { class: 'tenue' }, 'El cliente paga, un técnico instala y activa los equipos desde su app, y recién entonces empieza la suscripción.'),
      tabla([
        ['Cliente', (o) => o.cliente], ['Dirección', (o) => o.direccion], ['Kit', (o) => o.serie],
        ['Estado', (o) => chip(o.estado, TONOS[o.estado])], ['Técnico', asignador],
        ['Equipos listos', (o) => `${o.listos} de ${o.total}`, true],
        ['Terminada', (o) => (o.completada_en ? fecha(new Date(o.completada_en).toISOString().slice(0, 10)) : '-')],
      ], datos.ordenes, { vacio: 'Aún no hay órdenes.' })),
    tarjeta('Técnicos',
      tabla([['Nombre', (i) => i.nombre], ['Correo', (i) => i.correo]], datos.instaladores, { vacio: 'Aún no hay técnicos.' }),
      nuevoTecnico,
      ultimoTecnico && h('pre', { class: 'claves' }, ultimoTecnico)),
  ];
}

function kits() {
  return [
    tarjeta('Kits',
      h('p', { class: 'tenue' }, 'Al crear un cliente se usa un kit en stock o se registra uno nuevo. La serie es automática.'),
      boton('Registrar kit en stock', () => s.api('admin/kits', {}), { clase: 'primario', listo: 'Kit registrado' }),
      tabla([
        ['Serie', (k) => k.serie], ['Cliente', (k) => k.cliente ?? chip('En stock')],
        ['Instalado', (k) => (k.fecha_instalacion ? fecha(k.fecha_instalacion) : '-')],
        ['Código de activación', (k) => (k.cliente_id ? '-' : k.codigo_activacion)],
      ], datos.kits)),
  ];
}

function config() {
  const m = datos.modelo;
  const centimos = (n) => Math.round(n * 100);
  const flujo = (titulo, filas) => tarjeta(titulo, tabla([
    ['Año', (f) => f[0]], ['Flujo', (f) => dinero(centimos(f[1])), true], ['Acumulado', (f) => dinero(centimos(f[2])), true],
  ], filas));
  const fila = (r) => {
    const campo = (valor, etiqueta) => h('input', { type: 'number', step: 'any', value: valor, 'aria-label': etiqueta });
    const min = campo(r.umbral_min, `Mínimo de ${r.nombre}`);
    const max = campo(r.umbral_max, `Máximo de ${r.nombre}`);
    const n = campo(r.consecutivas, `Lecturas seguidas de ${r.nombre}`);
    const opcional = (i) => (i.value === '' ? null : Number(i.value));
    return {
      r, min, max, n,
      guardar: boton('Guardar', () => s.api(`admin/reglas/${r.id}`, {
        umbralMin: opcional(min), umbralMax: opcional(max), consecutivas: Number(n.value),
      }), { listo: 'Umbral guardado' }),
    };
  };
  return [
    tarjeta('Umbrales de los sensores',
      h('p', { class: 'tenue' }, 'Valores de demostración: un médico debe definirlos antes de un uso real.'),
      tabla([
        ['Sensor', (f) => f.r.nombre],
        ['Nivel', (f) => chip(f.r.severidad === 'critica' ? 'Crítica' : 'Preventiva', f.r.severidad === 'critica' ? 'mal' : 'aviso')],
        ['Mínimo', (f) => f.min], ['Máximo', (f) => f.max], ['Lecturas seguidas', (f) => f.n], ['', (f) => f.guardar],
      ], datos.reglas.map(fila))),
    h('p', { class: 'tenue' }, `Plan a 5 años (cifras del Laboratorio 13; si difieren del Excel, manda el Excel). Inversión ${soles(centimos(m.inversionTotal))}; préstamo supuesto ${soles(centimos(m.prestamo))}.`),
    h('div', { class: 'rejilla-2' }, flujo('Flujo económico', m.economico), flujo('Flujo financiero', m.financiero)),
  ];
}

const DESCRIPCION = {
  panel: 'El negocio de un vistazo. Se actualiza solo. Montos sin IGV.',
  estadisticas: 'Tendencias y tablas de clientes, cobros, caja y equipos.',
  clientes: 'Cada cliente con sus equipos y su historial de pagos.',
  cobranza: 'Cuotas atrasadas y próximas.',
  caja: 'Todo lo que entra y sale.',
  kits: 'Órdenes de instalación, técnicos y stock de kits.',
  config: 'Umbrales de sensores y plan financiero.',
};
const ESTATICAS = { panel, estadisticas, cobranza, kits: () => [...instalaciones(), ...kits()], config };
const MONTADAS = { clientes: montarClientes, caja: montarCaja };
let firma = '';

function pintar() {
  if (!ui || !datos) return;
  ui.contar('cobranza', datos.pendientes.filter((p) => p.atrasada).length);
  if (MONTADAS[seccion]) return ui.pintores[seccion]();
  const contenedor = ui.cuerpos[seccion];
  // No se redibuja si nada cambió, ni mientras se está escribiendo en la sección.
  const nueva = `${seccion}|${JSON.stringify(datos)}`;
  if (nueva === firma || (contenedor.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) return;
  firma = nueva;
  contenedor.replaceChildren(...ESTATICAS[seccion]());
}

let pidiendo = 0;
async function traer() {
  const miTurno = turno;
  const pedido = ++pidiendo;
  const [tablero, detalle] = await Promise.all([
    s.api('admin/tablero'),
    abierto ? s.api(`admin/clientes/${abierto}`) : null,
  ]);
  // Una respuesta vieja no debe pisar a una más reciente.
  if (miTurno !== turno || pedido !== pidiendo) return;
  datos = tablero;
  ficha = detalle;
  pintar();
}

async function ciclo(miTurno) {
  try {
    // Mientras se revisa la ficha de un cliente también se mantiene al día.
    await traer();
    ui.estado.replaceChildren(chip('Actualizado', 'bien vivo'));
  } catch (error) {
    if (miTurno !== turno) return;
    if (error.estado === 401 || error.estado === 403) { s.token = null; return acceso(); }
    ui.estado.replaceChildren(chip('Sin servidor', 'mal'));
  }
  setTimeout(() => miTurno === turno && ciclo(miTurno), 4000);
}

function armar() {
  const base = estructura({
    secciones: SECCIONES,
    titulo: 'Software de la empresa',
    usuario: { nombre: 'Equipo SistemPersonal', correo: 'Administrador' },
    alSalir: async () => { await s.api('logout', {}).catch(() => {}); s.token = null; acceso(); },
    alCambiar: (id) => { seccion = id; abierto = null; firma = ''; pintar(); },
  });
  base.cuerpos = {};
  base.pintores = {};
  for (const [id, [nombre]] of Object.entries(SECCIONES)) {
    base.cuerpos[id] = h('div', {});
    base.vistas[id].append(encabezado(nombre, DESCRIPCION[id]), base.cuerpos[id]);
    if (MONTADAS[id]) base.pintores[id] = MONTADAS[id](base.cuerpos[id]);
  }
  ui = base;
  datos = null;
  firma = '';
  raiz.replaceChildren(base.nodo);
  base.mostrar(seccion);
  ciclo(++turno);
}

function acceso() {
  turno++;
  ui = null;
  raiz.replaceChildren(h('div', { class: 'acceso' },
    marca(),
    h('div', { class: 'tarjeta' },
      h('p', { class: 'sobretitulo' }, 'Software de la empresa'),
      h('h1', {}, 'Acceso administrador'),
      formulario([['correo', 'Correo electrónico', 'email'], ['clave', 'Contraseña', 'password']], 'Ingresar', async (v) => {
        const r = await s.api('login', v);
        if (r.rol !== 'admin') throw new Error('Esta cuenta no es de la empresa');
        s.token = r.token;
        armar();
      }))));
}

if (s.token) armar();
else acceso();
