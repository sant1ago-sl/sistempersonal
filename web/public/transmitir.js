// Usa la cámara de este celular y manda cuadros JPEG al servidor para que la familia los vea en vivo.
// Solo funciona en un sitio seguro: http://localhost (con "adb reverse") o https.
import { h, sesion, formulario, marca, chip } from './comun.js';

const s = sesion('sp-cliente');
const raiz = document.getElementById('raiz');
const ANCHO = 640;
const PAUSA_MS = 200; // unos 5 cuadros por segundo
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function acceso() {
  raiz.replaceChildren(h('div', { class: 'acceso' },
    marca(),
    h('div', { class: 'tarjeta' },
      h('p', { class: 'sobretitulo' }, 'Cámara del celular'),
      h('h1', {}, 'Ingresa con tu cuenta'),
      h('p', { class: 'tenue' }, 'Usa la misma cuenta del cliente: solo tu familia verá este video.'),
      formulario([['correo', 'Correo electrónico', 'email'], ['clave', 'Contraseña', 'password']], 'Ingresar', async (v) => {
        const r = await s.api('login', v);
        if (r.rol !== 'cliente') throw new Error('Esta cuenta es del equipo. Usa la de un cliente.');
        s.token = r.token;
        panel();
      }))));
}

function panel() {
  const video = h('video', { playsinline: true, 'aria-label': 'Vista previa de la cámara' });
  video.muted = true;
  const lienzo = document.createElement('canvas');
  const estado = h('div', {}, chip('Apagada', 'aviso'));
  const INDICACION = 'Apunta el celular al lugar donde está tu familiar y déjalo fijo, con la pantalla encendida y cargando.';
  const detalle = h('p', { class: 'tenue', role: 'status' }, INDICACION);
  let flujo = null;
  let bloqueo = null;
  let activa = false;
  let enviados = 0;

  const poner = (texto, tono, nota) => {
    estado.replaceChildren(chip(texto, tono));
    if (nota) detalle.textContent = nota;
  };

  async function detener(texto = 'Apagada', tono = 'aviso', nota = INDICACION) {
    activa = false;
    flujo?.getTracks().forEach((t) => t.stop());
    flujo = null;
    video.srcObject = null;
    await bloqueo?.release().catch(() => {});
    bloqueo = null;
    boton.textContent = 'Iniciar cámara';
    poner(texto, tono, nota);
  }

  async function enviar() {
    while (activa) {
      const inicio = Date.now();
      try {
        if (video.videoWidth) {
          lienzo.width = Math.min(ANCHO, video.videoWidth);
          lienzo.height = Math.round(lienzo.width * video.videoHeight / video.videoWidth);
          lienzo.getContext('2d').drawImage(video, 0, 0, lienzo.width, lienzo.height);
          const cuadro = await new Promise((r) => lienzo.toBlob(r, 'image/jpeg', 0.6));
          await s.enviar('camara-en-vivo', cuadro);
          enviados++;
          poner('Transmitiendo', 'bien vivo', `${enviados} cuadros enviados. Tu familia ya puede verte en Cámaras.`);
        }
      } catch (error) {
        if (error.estado === 401 || error.estado === 403) {
          s.token = null;
          await detener();
          return acceso();
        }
        poner('Sin conexión', 'mal', 'No se pudo llegar al servidor. Reintentando…');
        await dormir(1000);
      }
      await dormir(Math.max(0, PAUSA_MS - (Date.now() - inicio)));
    }
  }

  async function iniciar() {
    if (!navigator.mediaDevices?.getUserMedia) {
      return poner('No disponible', 'mal', 'El navegador solo da la cámara en un sitio seguro. Abre http://localhost:3000/transmitir con el cable USB (adb reverse) o usa https.');
    }
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: ANCHO } }, audio: false });
    } catch (error) {
      flujo = null;
      return poner('Sin permiso', 'mal', 'No se pudo abrir la cámara. Acepta el permiso del navegador y vuelve a intentarlo.');
    }
    video.srcObject = flujo;
    await video.play().catch(() => {});
    bloqueo = await navigator.wakeLock?.request('screen').catch(() => null) ?? null; // pantalla siempre encendida
    activa = true;
    enviados = 0;
    boton.textContent = 'Detener cámara';
    poner('Iniciando', 'aviso');
    enviar();
  }

  const boton = h('button', { class: 'primario', onclick: () => (activa ? detener() : iniciar()) }, 'Iniciar cámara');
  // Al volver a la pantalla, el navegador suelta el bloqueo de pantalla: se vuelve a pedir.
  document.addEventListener('visibilitychange', async () => {
    if (activa && document.visibilityState === 'visible') bloqueo = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
  });

  raiz.replaceChildren(h('div', { class: 'acceso' },
    marca(),
    h('div', { class: 'tarjeta' },
      h('p', { class: 'sobretitulo' }, 'Cámara del celular'),
      h('h1', {}, 'Este celular es la cámara'),
      h('div', { class: 'video-marco transmision' }, video),
      estado, detalle, boton,
      h('button', { class: 'texto', onclick: async () => { await detener(); s.token = null; acceso(); } }, 'Cerrar sesión'))));
}

if (s.token) panel();
else acceso();
