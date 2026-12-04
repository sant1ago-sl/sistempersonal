// Cámara en vivo del celular. Guarda solo el último cuadro de cada cliente (y el último cuadro con el
// esqueleto que dibuja el programa de Python), en memoria: no se graba nada y al apagar el servidor desaparece.
import { ErrorHttp } from './servicios.js';

const CADUCA_MS = 5000;     // pasado este tiempo sin cuadros nuevos, se considera sin señal
const ANALISIS_MS = 2000;   // el análisis se muestra mientras sigan llegando cuadros analizados
export const MAX_CUADRO = 2_000_000; // un cuadro de celular en alta resolución pesa unos 300 a 600 KB
const POSTURAS = ['de_pie', 'sentado', 'acostado', 'inclinado', 'erguido', 'parcial', 'sin_persona'];
const ESTADOS = ['normal', 'verificando', 'caida'];
const MAX_PERSONAS = 20;

const validarJpeg = (datos) => {
  if (!(datos.length > 3 && datos[0] === 0xff && datos[1] === 0xd8 && datos[2] === 0xff)) {
    throw new ErrorHttp(400, 'Se esperaba una imagen JPEG');
  }
};

const PUNTOS_CADUCAN_MS = 2000;
const PUNTO = /^[a-z_]{3,12}$/;
const numero01 = (v) => typeof v === 'number' && v >= -0.5 && v <= 1.5;

// Los puntos del esqueleto de cada persona, en coordenadas de 0 a 1. Pesan unos cientos de bytes: la app los dibuja
// sobre su propio video, así el video se ve fluido aunque el análisis tarde.
function validarPuntos(d) {
  const malo = () => { throw new ErrorHttp(400, 'Puntos no válidos'); };
  if (!d || !Number.isInteger(d.ancho) || !Number.isInteger(d.alto) || d.ancho < 1 || d.alto < 1) malo();
  if (!ESTADOS.includes(d.estado) || !Array.isArray(d.personas) || d.personas.length > MAX_PERSONAS) malo();
  const personas = d.personas.map((p) => {
    if (!p || !Number.isInteger(p.id) || !ESTADOS.includes(p.estado) || !POSTURAS.includes(p.postura)) malo();
    if (p.angulo !== null && typeof p.angulo !== 'number') malo();
    const entradas = Object.entries(p.puntos ?? {});
    if (entradas.length > 24) malo();
    const puntos = {};
    for (const [nombre, xy] of entradas) {
      if (!PUNTO.test(nombre) || !Array.isArray(xy) || xy.length !== 2 || !xy.every(numero01)) malo();
      puntos[nombre] = [xy[0], xy[1]];
    }
    return { id: p.id, estado: p.estado, postura: p.postura, encorvado: p.encorvado === true, angulo: p.angulo ?? null, puntos };
  });
  return { ancho: d.ancho, alto: d.alto, estado: d.estado, personas };
}

export function crearCamaraEnVivo(reloj = Date.now) {
  const cuadros = new Map();
  const analisis = new Map();
  const puntos = new Map();
  const estados = new Map(); // último estado informado por el análisis: de ahí sale "una alarma por caída"
  // Devuelve true solo cuando el estado pasa a "caida" (no una vez por cada cuadro).
  const subida = (clienteId, estado, ahora) => {
    const previo = estados.get(clienteId);
    const habiaCaida = previo?.estado === 'caida' && ahora - previo.fecha <= CADUCA_MS;
    estados.set(clienteId, { estado, fecha: ahora });
    return estado === 'caida' && !habiaCaida;
  };
  return {
    guardarPuntos(clienteId, datos) {
      const limpio = validarPuntos(datos);
      const ahora = reloj();
      puntos.set(clienteId, { ...limpio, fecha: ahora });
      return { subida: subida(clienteId, limpio.estado, ahora) };
    },

    ultimosPuntos(clienteId) {
      const p = puntos.get(clienteId);
      return p && reloj() - p.fecha <= PUNTOS_CADUCAN_MS ? { ...p, edad: reloj() - p.fecha } : null;
    },

    // rotacion: grados (0, 90, 180 o 270) que hay que girar el cuadro para verlo derecho; espejo: voltearlo de izquierda a derecha.
    // Así el celular manda el JPEG tal como sale del sensor, sin gastar tiempo en girarlo.
    guardar(clienteId, datos, { rotacion = 0, espejo = false } = {}) {
      validarJpeg(datos);
      if (![0, 90, 180, 270].includes(rotacion)) throw new ErrorHttp(400, 'Rotación no válida');
      cuadros.set(clienteId, { datos, fecha: reloj(), rotacion, espejo: espejo === true });
    },

    guardarAnalisis(clienteId, datos, postura, estado, personas = 1) {
      validarJpeg(datos);
      if (!POSTURAS.includes(postura) || !ESTADOS.includes(estado)) throw new ErrorHttp(400, 'Postura o estado no válidos');
      if (!Number.isInteger(personas) || personas < 0 || personas > MAX_PERSONAS) throw new ErrorHttp(400, 'Cantidad de personas no válida');
      const ahora = reloj();
      analisis.set(clienteId, { datos, postura, estado, personas, fecha: ahora });
      return { subida: subida(clienteId, estado, ahora) };
    },

    // Con original = true, siempre el cuadro sin dibujar (lo usa el programa que analiza).
    ultimo(clienteId, { original = false } = {}) {
      const ahora = reloj();
      const crudo = cuadros.get(clienteId);
      const hecho = analisis.get(clienteId);
      const analizado = !original && hecho && ahora - hecho.fecha <= ANALISIS_MS ? hecho : null;
      if (analizado) {
        return { imagen: analizado.datos, analizada: true, postura: analizado.postura, estado: analizado.estado, personas: analizado.personas };
      }
      if (!crudo || ahora - crudo.fecha > CADUCA_MS) return null;
      return { imagen: crudo.datos, analizada: false, postura: null, estado: null, personas: null, rotacion: crudo.rotacion, espejo: crudo.espejo };
    },
  };
}
