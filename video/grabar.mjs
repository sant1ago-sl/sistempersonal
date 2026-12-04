// Graba un video de la demo web con voz masculina en español. Todo en esta computadora:
//   - el navegador (Edge) se controla por DevTools y se graba en una ventana limpia de 1280x720
//   - la voz se genera sin internet con Piper (voz masculina es_MX)
//   - ffmpeg une imagen y voz
// Uso:  node grabar.mjs cliente     |     node grabar.mjs admin
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const casa = homedir();
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PYTHON_VOZ = join(casa, 'develop/voz-venv/Scripts/python.exe');
const PYTHON_CAMARA = join(casa, 'develop/camara-venv/Scripts/python.exe');
const VOZ = join(casa, 'develop/voces/es_MX-ald-medium.onnx');
const BASE = 'http://localhost:3200';
const SIRENA = join(aqui, '../movil/assets/alarma.wav');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const quien = process.argv[2];
const { guion } = await import(`./guion-${quien}.mjs`);
const trabajo = join(casa, 'develop/grabacion', quien);
rmSync(trabajo, { recursive: true, force: true });
mkdirSync(join(trabajo, 'cuadros'), { recursive: true });
mkdirSync(join(aqui, 'salida'), { recursive: true });

// ---------- 1. La voz de cada frase ----------
console.log('Generando la voz...');
const audios = guion.pasos.map((paso, i) => {
  const archivo = join(trabajo, `voz${i}.wav`);
  execFileSync(PYTHON_VOZ, ['-m', 'piper', '-m', VOZ, '--length-scale', '0.92', '--sentence-silence', '0.25', '-f', archivo, '--', paso.texto], { stdio: 'pipe' });
  const duracion = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]).toString());
  return { archivo, duracion };
});
console.log('Duración de la voz:', audios.reduce((a, x) => a + x.duracion, 0).toFixed(1), 's en', audios.length, 'frases');

// ---------- 2. El navegador ----------
const perfil = join(trabajo, 'perfil');
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=9340', `--user-data-dir=${perfil}`, '--window-size=1280,720',
  '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
await dormir(3500);
const [pagina] = (await (await fetch('http://localhost:9340/json')).json()).filter((t) => t.type === 'page');
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0;
const espera = new Map();
const cuadros = [];
let t0 = 0;
ws.addEventListener('message', async ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) espera.get(m.id)?.(m);
  if (m.method === 'Page.screencastFrame') {
    const k = cuadros.length;
    cuadros.push({ t: Date.now() - t0, archivo: `cuadros/c${String(k).padStart(5, '0')}.jpg` });
    writeFileSync(join(trabajo, cuadros[k].archivo), Buffer.from(m.params.data, 'base64'));
    cdp('Page.screencastFrameAck', { sessionId: m.params.sessionId });
  }
});
const cdp = (method, params = {}) => new Promise((r) => { espera.set(++n, (m) => r(m.result)); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluar = async (expresion) => (await cdp('Runtime.evaluate', { expression: expresion, returnByValue: true, awaitPromise: true, userGesture: true })).result?.value;
await cdp('Runtime.enable');
await cdp('Page.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

// ---------- Piezas visibles: cursor, clic, subtítulo y tarjetas de título ----------
const PIEZAS = `(() => {
  if (window.__piezas) return;
  window.__piezas = true;
  const crear = (estilos) => { const d = document.createElement('div'); Object.assign(d.style, estilos); document.body.appendChild(d); return d; };
  window.__cursor = crear({ position: 'fixed', zIndex: 2147483647, pointerEvents: 'none', width: '28px', height: '28px', borderRadius: '50%',
    border: '3px solid #0b7d72', background: 'rgba(11,125,114,.28)', left: '640px', top: '360px', transform: 'translate(-50%,-50%)',
    transition: 'left .5s ease, top .5s ease', boxShadow: '0 0 0 2px rgba(255,255,255,.9)' });
  window.__sub = crear({ position: 'fixed', zIndex: 2147483646, pointerEvents: 'none', left: '50%', bottom: '22px', transform: 'translateX(-50%)',
    maxWidth: '1000px', padding: '10px 22px', borderRadius: '12px', background: 'rgba(16,50,79,.92)', color: '#fff', font: '600 22px/1.3 "DM Sans", system-ui, sans-serif',
    textAlign: 'center', opacity: '0', transition: 'opacity .3s' });
  window.__titulo = crear({ position: 'fixed', zIndex: 2147483647, inset: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    background: 'linear-gradient(135deg,#10324f,#0b7d72)', color: '#fff', font: '700 54px "DM Sans", system-ui, sans-serif', opacity: '0', transition: 'opacity .5s', pointerEvents: 'none', gap: '14px', textAlign: 'center', padding: '0 80px' });
  window.__ondas = (x, y) => { const o = crear({ position: 'fixed', zIndex: 2147483645, pointerEvents: 'none', left: x + 'px', top: y + 'px', width: '12px', height: '12px', borderRadius: '50%', border: '3px solid #0b7d72', transform: 'translate(-50%,-50%) scale(1)', opacity: '0.9', transition: 'transform .5s ease-out, opacity .5s ease-out' });
    requestAnimationFrame(() => { o.style.transform = 'translate(-50%,-50%) scale(5)'; o.style.opacity = '0'; }); setTimeout(() => o.remove(), 600); };
})()`;
const piezas = async () => evaluar(PIEZAS);
const subtitulo = (texto) => evaluar(`(() => { window.__sub.textContent = ${JSON.stringify(texto)}; window.__sub.style.opacity = ${texto ? 1 : 0}; })()`);
const tarjeta = async (linea1, linea2, visible) => evaluar(`(() => { const t = window.__titulo; t.replaceChildren();
  const a = document.createElement('div'); a.textContent = ${JSON.stringify(linea1)}; const b = document.createElement('div'); b.textContent = ${JSON.stringify(linea2 ?? '')};
  b.style.fontSize = '28px'; b.style.fontWeight = '500'; b.style.opacity = '.9'; t.append(a, b); t.style.opacity = ${visible ? 1 : 0}; })()`);

const centro = async (buscar) => evaluar(`(() => {
  const b = ${JSON.stringify(buscar)};
  const todos = [...document.querySelectorAll(b.selector ?? 'button, a, input, select, summary')];
  const el = b.texto ? todos.find((e) => e.offsetParent !== null && (e.textContent || e.value || '').trim().toLowerCase().includes(b.texto.toLowerCase())) : todos.find((e) => e.offsetParent !== null);
  if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
})()`);

const c = {
  esperar: dormir,
  evaluar,
  async ir(url) { await cdp('Page.navigate', { url: BASE + url }); await dormir(1800); await piezas(); },
  async clic(buscar) {
    const p = await centro(buscar);
    if (!p) throw new Error('No encontré ' + JSON.stringify(buscar));
    await evaluar(`(() => { window.__cursor.style.left = '${p[0]}px'; window.__cursor.style.top = '${p[1]}px'; })()`);
    await dormir(560);
    await evaluar(`window.__ondas(${p[0]}, ${p[1]})`);
    for (const tipo of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: tipo, x: p[0], y: p[1], button: 'left', clickCount: 1 });
    await dormir(250);
  },
  async escribir(buscar, texto) {
    await c.clic(buscar);
    for (const letra of texto) { await cdp('Input.insertText', { text: letra }); await dormir(26); }
  },
  async esperarVisible(selector, tope = 15000) {
    const inicio = Date.now();
    while (Date.now() - inicio < tope) {
      if (await evaluar(`!!document.querySelector(${JSON.stringify(selector)}) && document.querySelector(${JSON.stringify(selector)}).offsetParent !== null`)) return Date.now() - t0;
      await dormir(150);
    }
    return null;
  },
  marcas: {},
  marca(nombre) { c.marcas[nombre] = Date.now() - t0; },
  tarjeta,
  subtitulo,
  // Los procesos de apoyo (análisis, celular de prueba) escriben su salida en un archivo, por si algo falla.
  comando(exe, args, cwd, nombre = 'apoyo') { const log = openSync(join(trabajo, `${nombre}.log`), 'w'); return spawn(exe, args, { stdio: ['ignore', log, log], cwd }); },
  async desplazar(buscar) { return centro(buscar); },
  base: BASE, aqui, PYTHON_CAMARA,
};

// ---------- 3. Grabar ----------
await guion.preparar?.(c); // por ejemplo, encender el análisis y esperar a que cargue, ANTES de abrir la página
await cdp('Page.navigate', { url: BASE + '/' + (guion.entrada ?? '') });
await dormir(2200);
await piezas();
await tarjeta(guion.titulo[0], guion.titulo[1], true);
await dormir(400);
t0 = Date.now();
await cdp('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
console.log('Grabando...');
const inicios = [];
for (const [i, paso] of guion.pasos.entries()) {
  const inicio = Date.now();
  inicios.push(inicio - t0);
  const fin = inicio + (audios[i].duracion + 0.9) * 1000;
  await subtitulo(paso.texto);
  const accion = paso.acciones ? paso.acciones(c).catch((e) => { console.error('Paso', i, 'falló:', e.message); }) : Promise.resolve();
  await accion;
  const falta = fin - Date.now();
  if (falta > 0) await dormir(falta);
}
await subtitulo('');
const duracionTotal = Date.now() - t0;
await cdp('Page.stopScreencast');
await dormir(400);
ws.close();
edge.kill();
await guion.alTerminar?.(c);
console.log(`Grabado: ${(duracionTotal / 1000).toFixed(1)} s, ${cuadros.length} cuadros`);

// ---------- 4. Video mudo desde los cuadros ----------
const lista = ['ffconcat version 1.0'];
cuadros.forEach((q, i) => {
  const hasta = i + 1 < cuadros.length ? cuadros[i + 1].t : duracionTotal;
  lista.push(`file '${q.archivo}'`, `duration ${Math.max((hasta - q.t) / 1000, 0.001).toFixed(3)}`);
});
lista.push(`file '${cuadros.at(-1).archivo}'`);
writeFileSync(join(trabajo, 'lista.txt'), lista.join('\n'));
const mudo = join(trabajo, 'mudo.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(trabajo, 'lista.txt'),
  '-vf', 'fps=30,scale=1280:720:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', mudo]);

// ---------- 5. Audio: voz en su sitio y, si hubo alarma, la sirena de fondo ----------
const entradas = [];
const filtros = [];
audios.forEach((a, i) => {
  entradas.push('-i', a.archivo);
  filtros.push(`[${i + 1}]adelay=${Math.round(inicios[i] + 250)}:all=1[v${i}]`); // la entrada 0 es el video mudo
});
filtros.push(`${audios.map((_, i) => `[v${i}]`).join('')}amix=inputs=${audios.length}:normalize=0:duration=longest,loudnorm=I=-15:TP=-1.5:LRA=11[voz]`);
let mezcla = '[voz]';
const sirenas = (c.marcas.sirenas ?? []);
const marcasSirena = Object.entries(c.marcas).filter(([k]) => k.startsWith('sirena_ini'));
if (existsSync(SIRENA) && marcasSirena.length) {
  marcasSirena.forEach(([k, ini], j) => {
    const fin = c.marcas[k.replace('ini', 'fin')] ?? ini + 3500;
    const dur = Math.max((fin - ini) / 1000, 1);
    entradas.push('-stream_loop', '-1', '-i', SIRENA);
    const idx = audios.length + 1 + j;
    filtros.push(`[${idx}]atrim=0:${dur.toFixed(2)},afade=t=out:st=${Math.max(dur - 0.4, 0).toFixed(2)}:d=0.4,volume=0.22,adelay=${ini}:all=1[s${j}]`);
    mezcla += `[s${j}]`;
  });
  filtros.push(`${mezcla}amix=inputs=${marcasSirena.length + 1}:normalize=0:duration=first[audio]`);
} else {
  filtros.push('[voz]anull[audio]');
}
const salida = join(aqui, 'salida', guion.salida);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mudo, ...entradas, '-filter_complex', filtros.join(';'),
  '-map', '0:v', '-map', '[audio]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', salida]);
const total = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', salida]).toString());
console.log(`Listo: ${salida} (${total.toFixed(1)} s)`);
