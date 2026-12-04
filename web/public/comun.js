// Los textos se insertan como nodos, nunca como HTML.
export function h(etiqueta, atributos = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...hijos.flat().filter((x) => x != null && x !== false));
  return el;
}

export const soles = (centimos) =>
  `S/ ${(centimos / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const hora = (ms) => (ms ? new Date(ms).toLocaleTimeString('es-PE', { hour12: false }) : 'nunca');
export const fechaHora = (ms) => (ms ? new Date(ms).toLocaleString('es-PE', { hour12: false }) : 'nunca');
export const fecha = (iso) => (iso
  ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
export const num = (v, d = 1) => (v == null ? '--' : v.toFixed(d));

// Iconos de la plantilla. Son constantes del código, no datos del usuario.
const ICONOS = {
  activity: '<path d="M3 12h4l2.2-7 4 14 2.5-7H21"/>',
  alert: '<path d="M12 9v4M12 17h.01M10.3 3.8 2.1 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  camera: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  credit: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  device: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 18h6M8 6h8v8H8z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.7 2.7 0 1 1 4.3 2.2c-1.4 1-1.8 1.5-1.8 2.8M12 18h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  shield: '<path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10Z"/><path d="m9 12 2 2 4-5"/>',
  temperature: '<path d="M14 14.8V5a4 4 0 0 0-8 0v9.8a6 6 0 1 0 8 0ZM10 9v8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/><circle cx="9" cy="7" r="4"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01M2 9a15 15 0 0 1 20 0"/>',
};

export function icono(nombre, tam = 19) {
  const molde = document.createElement('template');
  molde.innerHTML = `<svg aria-hidden="true" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONOS[nombre]}</svg>`;
  return molde.content.firstChild;
}

export function sesion(nombre) {
  return {
    get token() { return localStorage.getItem(nombre); },
    set token(v) { if (v) localStorage.setItem(nombre, v); else localStorage.removeItem(nombre); },
    async api(ruta, cuerpo) {
      const res = await fetch(`/api/${ruta}`, {
        method: cuerpo ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', ...(this.token && { Authorization: `Bearer ${this.token}` }) },
        body: cuerpo && JSON.stringify(cuerpo),
      });
      const datos = await res.json();
      if (!res.ok) throw Object.assign(new Error(datos.error), { estado: res.status });
      return datos;
    },
    // Imágenes: se envían y se traen con el token, por eso no sirve un <img src>.
    async enviar(ruta, imagen) {
      const res = await fetch(`/api/${ruta}`, {
        method: 'POST', headers: { 'Content-Type': imagen.type, Authorization: `Bearer ${this.token}` }, body: imagen,
      });
      if (!res.ok) throw Object.assign(new Error('No se pudo enviar'), { estado: res.status });
    },
    async imagen(ruta) {
      const res = await fetch(`/api/${ruta}`, { headers: { Authorization: `Bearer ${this.token}` } });
      if (res.status === 204) return null;
      if (!res.ok) throw Object.assign(new Error('No se pudo leer'), { estado: res.status });
      return {
        imagen: await res.blob(), analizada: res.headers.get('X-Analisis') === 'si',
        postura: res.headers.get('X-Postura'), estado: res.headers.get('X-Estado'), personas: res.headers.get('X-Personas'),
        rotacion: Number(res.headers.get('X-Rotacion') ?? 0), espejo: res.headers.get('X-Espejo') === '1',
      };
    },
  };
}

// Formulario que muestra el error debajo del botón.
export function formulario(campos, boton, alEnviar) {
  const error = h('p', { class: 'error', role: 'alert' });
  return h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      try {
        await alEnviar(Object.fromEntries(new FormData(e.target)));
        e.target.reset();
      } catch (err) {
        error.textContent = err.message;
      }
    },
  },
  campos.map(([nombre, etiqueta, tipo = 'text']) =>
    h('label', {}, etiqueta, h('input', { name: nombre, type: tipo, required: true }))),
  h('button', { class: 'primario' }, boton),
  error);
}

export const marca = () => h('div', { class: 'marca' },
  h('img', { src: '/icono.svg', alt: '', width: 40, height: 40 }),
  h('div', {},
    h('strong', {}, 'Sistem', h('em', {}, 'Personal')),
    h('span', {}, 'Tecnología que cuida')));

export const chip = (texto, tono = '') => h('span', { class: `chip ${tono}` }, texto);

export const indicador = (nombreIcono, tono, etiqueta, valor, detalle) => h('div', { class: 'tarjeta indicador' },
  h('div', { class: `icono-caja ${tono}` }, icono(nombreIcono)),
  h('div', {}, h('p', {}, etiqueta), h('strong', {}, valor), h('small', {}, detalle)));

export const encabezado = (titulo, subtitulo, accion) => h('div', { class: 'encabezado' },
  h('div', {}, h('h1', {}, titulo), h('p', { class: 'tenue' }, subtitulo)), accion);

export function itemAlerta(a, alAtender, conCliente = false) {
  const abierta = a.estado === 'abierta';
  return h('article', { class: 'alerta' },
    h('div', { class: `icono-caja ${abierta ? (a.severidad === 'critica' ? 'rojo' : 'ambar') : 'verde'}` },
      icono(abierta ? 'alert' : 'check', 17)),
    h('div', { class: 'crece' },
      h('strong', {}, a.mensaje),
      h('p', {}, [conCliente && a.cliente, a.serie, a.estacion].filter(Boolean).join(' · ')),
      h('p', {}, `${fechaHora(a.fecha)}${a.sensor === 'caida' ? '' : ` · valor ${a.valor}`}${a.cerrada_en ? ` · normalizada ${hora(a.cerrada_en)}` : ''}`)),
    h('div', { class: 'lateral' },
      chip(abierta ? (a.severidad === 'critica' ? 'Crítica' : 'Preventiva') : 'Normalizada',
        abierta ? (a.severidad === 'critica' ? 'mal' : 'aviso') : 'bien'),
      a.atendida_en ? h('small', {}, `Atendida ${hora(a.atendida_en)}`)
        : h('button', { class: 'texto', onclick: () => alAtender(a) }, 'Atender')));
}

// Barra lateral y cabecera de la plantilla.
export function estructura({ secciones, titulo, usuario, alSalir, alCambiar }) {
  const botones = {};
  const vistas = {};
  const contadores = {};
  const lateral = h('aside', { class: 'lateral-menu' });
  const velo = h('button', { class: 'velo', 'aria-label': 'Cerrar menú', hidden: true });
  const abrir = (si) => { lateral.classList.toggle('abierta', si); velo.hidden = !si; };
  velo.addEventListener('click', () => abrir(false));
  const subtitulo = h('strong', {}, titulo);

  function mostrar(id) {
    for (const k of Object.keys(vistas)) {
      vistas[k].hidden = k !== id;
      botones[k].classList.toggle('activa', k === id);
    }
    abrir(false);
    window.scrollTo(0, 0);
    alCambiar(id);
  }

  for (const [id, [nombre, nombreIcono]] of Object.entries(secciones)) {
    contadores[id] = h('span', { class: 'contador', hidden: true });
    botones[id] = h('button', { class: 'nav-item', onclick: () => mostrar(id) },
      icono(nombreIcono), h('span', {}, nombre), contadores[id]);
    vistas[id] = h('div', { hidden: true });
  }

  const estado = h('div', {});
  const iniciales = usuario.nombre.split(' ').slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  lateral.append(
    h('div', { class: 'lateral-marca' }, marca()),
    h('nav', {}, h('p', { class: 'rotulo' }, 'Principal'), Object.values(botones)),
    h('div', { class: 'protegido' },
      h('strong', {}, icono('shield', 18), 'Plataforma de demostración'),
      h('p', {}, 'Todos los datos son simulados.')),
    h('div', { class: 'perfil' },
      h('span', { class: 'avatar' }, iniciales),
      h('div', { class: 'crece' }, h('strong', {}, usuario.nombre), h('small', {}, usuario.correo)),
      h('button', { class: 'texto', onclick: alSalir }, 'Salir')));

  const hoy = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  const nodo = h('div', {},
    lateral, velo,
    h('div', { class: 'contenido' },
      h('header', { class: 'cabecera' },
        h('button', { class: 'boton-menu', 'aria-label': 'Abrir menú', onclick: () => abrir(true) }, icono('menu')),
        h('div', { class: 'crece' }, h('small', {}, hoy), subtitulo),
        estado),
      h('main', {}, Object.values(vistas),
        h('footer', {},
          h('span', {}, 'SistemPersonal · Plataforma de demostración académica'),
          h('span', {}, 'Los umbrales son referenciales y requieren validación técnica.')))));

  return {
    nodo,
    vistas,
    mostrar,
    estado,
    contar(id, n) { contadores[id].textContent = n; contadores[id].hidden = !n; },
  };
}
