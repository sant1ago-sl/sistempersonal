// Cámara con sensor de caídas. Reproduce en bucle grabaciones de prueba (ver videos/CREDITOS.md):
// no hay cámara real ni análisis de imagen.
import { h, chip, hora, icono } from './comun.js';
import { estadoEstacion, controlesSimulacion, avisoApagado } from './monitor.js';

export function tarjetaCamara(inicial, fijar, conCliente = false, alEntrar) {
  const numero = inicial.nombre.startsWith('Cámara 2') ? 2 : 1;
  const estado = h('span', {});
  const reporte = h('small', {});
  const video = h('video', { loop: true, autoplay: true, playsinline: true, preload: 'auto', 'aria-label': `Grabación de ${inicial.nombre}` });
  video.muted = true; // sin esto el navegador no permite reproducir solo
  const etiqueta = h('span', { class: 'video-etiqueta' });
  const velo = h('div', { class: 'video-velo', hidden: true }, 'SIN SEÑAL');
  const marco = h('div', { class: 'video-marco' }, video, etiqueta, velo);
  const controles = fijar && controlesSimulacion(inicial, fijar);
  let ultimo = inicial;
  const botonEntrar = alEntrar && h('button', { class: 'primario entrar', onclick: () => alEntrar(ultimo) },
    icono('camera', 16), 'Entrar a la cámara');
  if (alEntrar) marco.addEventListener('click', () => alEntrar(ultimo));

  const caja = h('section', { class: 'tarjeta estacion camara' },
    h('div', { class: 'fila envolver' },
      h('div', { class: 'titulo-estacion' },
        h('div', { class: 'icono-caja teal' }, icono('camera')),
        h('div', {}, h('h2', {}, inicial.nombre), reporte)),
      estado),
    marco,
    avisoApagado(),
    botonEntrar,
    controles?.caja);

  return {
    caja,
    actualizar(e) {
      ultimo = e;
      caja.classList.toggle('apagado', e.apagado);
      const detectada = e.conectada && e.sensores[0]?.serie.at(-1)?.valor === 1;
      const [texto, tono] = e.conectada && (detectada || e.nivel === 'critica') ? ['Caída detectada', 'mal'] : estadoEstacion(e);
      estado.replaceChildren(chip(texto, tono));
      caja.dataset.nivel = tono;
      reporte.textContent = `Kit ${e.serie}${conCliente ? ` · ${e.cliente}` : ''} · último dato ${hora(e.ultimo_reporte)}`;

      // Sin simulador no hay escenario: manda el último dato recibido.
      const caida = e.escenario ? e.escenario === 'caida' : detectada;
      const fuente = `/videos/cam${numero}-${caida ? 'caida' : 'normal'}.mp4`;
      if (video.getAttribute('src') !== fuente) video.setAttribute('src', fuente);
      if (!e.conectada) video.pause();
      else if (video.paused) video.play().catch(() => {});
      velo.hidden = e.conectada;
      etiqueta.textContent = detectada ? '● CAÍDA DETECTADA' : '● GRABACIÓN DE PRUEBA';
      etiqueta.classList.toggle('mal', detectada);
      controles?.actualizar(e);
    },
  };
}

// Cámara real del celular: pide cuadros al servidor sin pausa (dos pedidos a la vez) mientras se ve en pantalla.
// El análisis de caídas sigue siendo simulado; los botones lo prueban.
export function tarjetaCamaraCelular({ traer, simular, puntos }) {
  const pantallaCompleta = (e) => {
    const marco = e.currentTarget;
    if (document.fullscreenElement) document.exitFullscreen();
    else marco.requestFullscreen?.().catch(() => {});
  };
  const estado = h('span', {});
  const lienzo = h('canvas', { width: 640, height: 480, role: 'img', 'aria-label': 'Cámara del celular en vivo' });
  const etiqueta = h('span', { class: 'video-etiqueta' }, '● EN VIVO · CELULAR');
  const postura = h('small', { class: 'postura' });
  const velo = h('div', { class: 'video-velo' }, h('span', {}, 'SIN SEÑAL'));
  const ayuda = h('small', {}, 'Abre /transmitir en el celular, inicia sesión y toca "Iniciar cámara".');
  const caja = h('section', { class: 'tarjeta estacion camara celular' },
    h('div', { class: 'fila envolver' },
      h('div', { class: 'titulo-estacion' },
        h('div', { class: 'icono-caja teal' }, icono('camera')),
        h('div', {}, h('h2', {}, 'Cámara del celular'), ayuda)),
      estado),
    h('div', { class: 'video-marco', title: 'Toca para ver en pantalla completa', onclick: pantallaCompleta }, lienzo, etiqueta, velo),
    postura,
    h('div', { class: 'escenarios' },
      h('button', { onclick: () => simular(true) }, 'Simular caída'),
      h('button', { onclick: () => simular(false) }, 'Paciente de pie')));

  let ultimoCuadro = 0;
  const POSTURAS = { de_pie: 'de pie', sentado: 'sentado', acostado: 'acostado', inclinado: 'inclinado', erguido: 'erguido', parcial: 'solo se ve la parte de arriba (aléjate para ver el cuerpo entero)', sin_persona: 'no se ve a nadie' };
  let analisis = null;
  let delCelular = null; // lo que calcula la app en el propio celular: postura y estado (llega cada 0.25 s)
  const pintarEstado = () => {
    const viva = Date.now() - ultimoCuadro < 6000;
    velo.hidden = viva;
    etiqueta.hidden = !viva;
    const info = delCelular ?? analisis;
    etiqueta.textContent = info ? '● EN VIVO · CON ESQUELETO' : '● EN VIVO · CELULAR';
    const n = Number(info?.personas ?? 1);
    postura.textContent = viva && info
      ? `${n} persona${n === 1 ? '' : 's'} en cuadro · ${POSTURAS[info.postura] ?? info.postura}${info.estado === 'caida' ? ' · CAÍDA' : info.estado === 'verificando' ? ' · POSIBLE CAÍDA' : ''}`
      : viva ? 'Sin análisis de postura. La app del celular lo calcula al tocar "Enviar al sistema".' : '';
    postura.classList.toggle('mal', viva && info?.estado === 'caida');
    estado.replaceChildren(chip(viva ? 'En vivo' : 'Sin señal', viva ? 'bien vivo' : 'aviso'));
  };
  pintarEstado();

  // Dos ciclos de pedidos a la vez y sin pausa fija: así la imagen se actualiza tan rápido como llegan los cuadros
  // (antes: un pedido, una espera de 0.25 s y recién el siguiente, unos 3 cuadros por segundo).
  let montada = false;
  let numeroPedido = 0;
  let ultimoPintado = 0;
  const ciclo = async () => {
    for (;;) {
      if (caja.isConnected) montada = true;
      else if (montada) return; // la pantalla se cerró (cerró sesión): termina el ciclo
      if (caja.isConnected && caja.offsetParent !== null) {
        const mio = ++numeroPedido;
        try {
          const recibido = await traer();
          // Con dos pedidos en el aire, uno puede volver después del más nuevo: ese se descarta.
          if (mio > ultimoPintado) {
            ultimoPintado = mio;
            analisis = recibido?.analizada ? recibido : null;
            if (recibido) {
              const cuadro = await createImageBitmap(recibido.imagen);
              // El cuadro sin analizar llega como sale del sensor del celular: se gira y, si hace falta, se voltea.
              const giro = recibido.rotacion || 0;
              const vertical = giro === 90 || giro === 270;
              lienzo.width = vertical ? cuadro.height : cuadro.width;
              lienzo.height = vertical ? cuadro.width : cuadro.height;
              const g = lienzo.getContext('2d');
              g.save();
              g.translate(lienzo.width / 2, lienzo.height / 2);
              g.scale(recibido.espejo ? -1 : 1, 1);
              g.rotate((giro * Math.PI) / 180);
              g.drawImage(cuadro, -cuadro.width / 2, -cuadro.height / 2);
              g.restore();
              cuadro.close();
              ultimoCuadro = Date.now();
            }
          }
        } catch { /* un cuadro perdido no importa: llega el siguiente */ }
        pintarEstado();
        await new Promise((r) => setTimeout(r, 30));
      } else {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  };
  ciclo();
  setTimeout(ciclo, 60);

  // La app del celular calcula el esqueleto y la caída ella misma y manda solo el resultado: se lee aparte, cada medio segundo.
  (async () => {
    for (;;) {
      if (montada && !caja.isConnected) return;
      if (puntos && caja.isConnected && caja.offsetParent !== null) {
        try {
          const r = await puntos();
          const visibles = (r?.personas ?? []).filter((p) => Object.keys(p.puntos ?? {}).length > 0);
          delCelular = r && r.estado
            ? { personas: visibles.length, postura: visibles[0]?.postura ?? 'sin_persona', estado: r.estado }
            : null;
          pintarEstado();
        } catch { /* se reintenta enseguida */ }
      }
      await new Promise((res) => setTimeout(res, 500));
    }
  })();

  return { caja };
}
