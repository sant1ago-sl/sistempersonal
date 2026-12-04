"""Detecta si cada persona está de pie, sentada, acostada o se cayó, usando su esqueleto en la imagen.

  python analizar.py --video ../web/public/videos/cam2-caida.mp4 --salida anotado.mp4
  python analizar.py --webcam 0
  python analizar.py --servidor http://localhost:3000 --correo cliente@demo.pe --clave demo1234

Con --servidor toma los cuadros de la cámara del celular, calcula el esqueleto de cada persona y se lo manda al servidor:
la app dibuja los puntos sobre el video en vivo y, si alguien cae, salta la alarma. A cada persona se le asigna un número
(P1, P2...). Solo cuentan los cuerpos que se mueven: un póster, una silla o una sombra que el modelo confunde con una
persona se descartan porque nunca se mueven.
"""
import argparse
import http.client
import json
import os
import queue
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque

import cv2
import numpy as np

from esqueleto import CARPETA, MODELOS, ModeloPose, dibujar, enderezar
from postura import SeguidorPersonas, peor_estado

DEPURAR = os.environ.get('SP_DEPURAR') == '1'  # imprime las medidas del cuerpo cada 0.4 s, para ajustar las reglas con una prueba real
UMBRAL_MOVIMIENTO = 2.0  # niveles de gris de cambio medio dentro del cuerpo para decir "se mueve" (el ruido de la cámara da menos de 1)


class MedidorMovimiento:
    """Compara la imagen con la de hace unos instantes, solo dentro del cuerpo de cada persona.

    Una persona viva siempre cambia algo en la imagen (respira, se balancea, mueve la ropa); un póster, una silla o una
    sombra no. Se descuenta el cambio de brillo de toda la imagen, que es solo el ajuste automático de la cámara."""

    def __init__(self):
        self._historia: deque[tuple[float, np.ndarray]] = deque()

    def agregar(self, t, cuadro_bgr):
        alto, ancho = cuadro_bgr.shape[:2]
        gris = cv2.cvtColor(cv2.resize(cuadro_bgr, (160, max(1, int(160 * alto / ancho)))), cv2.COLOR_BGR2GRAY)
        if self._historia and self._historia[-1][1].shape != gris.shape:
            self._historia.clear()  # cambió la imagen (otra cámara u orientación): lo anterior ya no sirve para comparar
        self._historia.append((t, gris.astype(np.float32)))
        while self._historia and t - self._historia[0][0] > 2.0:
            self._historia.popleft()

    def se_mueve(self, t, esqueleto):
        """True / False, o None si todavía no hay una imagen anterior con la que comparar."""
        antes = next(((ta, g) for ta, g in self._historia if t - ta >= 0.5), None)
        if antes is None or not esqueleto:
            return None
        actual = self._historia[-1][1]
        if antes[1].shape != actual.shape:
            return None
        alto, ancho = actual.shape
        xs = [p.x for p in esqueleto.values() if p.visibilidad >= 0.5]
        ys = [p.y for p in esqueleto.values() if p.visibilidad >= 0.5]
        if not xs:
            return None
        x0, x1 = max(0, int(min(xs) * ancho)), min(ancho, int(max(xs) * ancho) + 1)
        y0, y1 = max(0, int(min(ys) * alto)), min(alto, int(max(ys) * alto) + 1)
        if x1 - x0 < 4 or y1 - y0 < 4:
            return None
        a, b = actual[y0:y1, x0:x1], antes[1][y0:y1, x0:x1]
        return float(np.abs((a - a.mean()) - (b - b.mean())).mean()) > UMBRAL_MOVIMIENTO


def medir_movimiento(medidor, seguidor, t):
    for p in seguidor.personas:
        if p.detectada and p.esqueleto:
            movimiento = medidor.se_mueve(t, p.esqueleto)
            if movimiento is not None:
                seguidor.registrar_movimiento(p.id, t, movimiento)


class Informe:
    """Escribe en pantalla solo lo que cambia: personas que entran o salen, posturas y caídas."""

    def __init__(self):
        self.posturas: dict[int, str] = {}
        self.cantidad = -1

    def avisar(self, t, personas):
        visibles = sum(1 for p in personas if p.detectada)
        if visibles != self.cantidad:
            print(f'[{t:6.1f} s] personas en cuadro: {visibles}')
            self.cantidad = visibles
        for p in personas:
            r = p.resultado
            if r.evento:
                print(f'[{t:6.1f} s] P{p.id}: {r.evento.upper()}')
            if p.detectada and self.posturas.get(p.id) != r.postura:
                extra = ' (encorvado)' if r.encorvado else ''
                print(f'[{t:6.1f} s] P{p.id}: {r.postura}{extra}')
                self.posturas[p.id] = r.postura


def resumen(personas):
    """Lo que se le cuenta al servidor: postura principal, estado más grave y cuántas personas se ven."""
    visibles = [p for p in personas if p.detectada]
    estado = peor_estado(personas)
    principal = next((p for p in personas if p.resultado.estado == estado and estado != 'normal'), None) or (visibles[0] if visibles else None)
    return (principal.resultado.postura if principal else 'sin_persona'), estado, len(visibles)


def datos_puntos(personas, ancho, alto):
    """Los puntos del cuerpo de cada persona, en coordenadas de 0 a 1: pesan unos cientos de bytes, no cientos de KB."""
    lista = []
    for p in personas:
        r = p.resultado
        puntos = {}
        if p.detectada and p.esqueleto:
            puntos = {n: [round(q.x, 4), round(q.y, 4)] for n, q in p.esqueleto.items() if q.visibilidad >= 0.5}
        lista.append({
            'id': p.id, 'estado': r.estado, 'postura': r.postura, 'encorvado': r.encorvado,
            'angulo': round(r.medidas.angulo) if r.medidas else None, 'puntos': puntos,
        })
    return {'ancho': ancho, 'alto': alto, 'estado': peor_estado(personas), 'personas': lista}


_conexiones = threading.local()


def pedir(url, token=None, cuerpo=None, cabeceras=None, tipo='application/json'):
    """GET o POST que reutiliza la conexión de cada hilo (mantiene la conexión abierta): hacia la nube, abrir una nueva
    en cada pedido cuesta unos 0.2 s. Devuelve (estado, cuerpo, cabeceras); lanza HTTPError si el estado es 4xx/5xx."""
    partes = urllib.parse.urlsplit(url)
    clave = (partes.scheme, partes.netloc)
    cache = getattr(_conexiones, 'cache', None)
    if cache is None:
        cache = _conexiones.cache = {}
    ruta = partes.path + (f'?{partes.query}' if partes.query else '')
    encabezados = {'Connection': 'keep-alive'}
    if cuerpo is not None:
        encabezados['Content-Type'] = tipo
    if token:
        encabezados['Authorization'] = f'Bearer {token}'
    encabezados.update(cabeceras or {})
    for intento in (0, 1):
        conexion = cache.get(clave)
        if conexion is None:
            clase = http.client.HTTPSConnection if partes.scheme == 'https' else http.client.HTTPConnection
            conexion = cache[clave] = clase(partes.netloc, timeout=5)
        try:
            conexion.request('POST' if cuerpo is not None else 'GET', ruta, body=cuerpo, headers=encabezados)
            respuesta = conexion.getresponse()
            datos = respuesta.read()
            break
        except (http.client.HTTPException, OSError):
            conexion.close()
            cache.pop(clave, None)
            if intento == 1:
                raise urllib.error.URLError('sin conexión')
    if respuesta.status >= 400:
        raise urllib.error.HTTPError(url, respuesta.status, respuesta.reason, respuesta.headers, None)
    return respuesta.status, datos, respuesta.headers


class Enviador(threading.Thread):
    """Manda los resultados al servidor en otro hilo, para que subir una imagen no frene el análisis.

    Los puntos (livianos) se mandan siempre; la imagen con el esqueleto (pesada, solo la usa la página web) a lo más
    2 veces por segundo. Si el servidor no alcanza, se descarta lo viejo y se manda lo último."""

    def __init__(self, base, token):
        super().__init__(daemon=True)
        self.base, self.token = base, token
        self.puntos: dict | None = None
        self.imagen: tuple[bytes, dict] | None = None
        self._despertar = threading.Event()
        self._ultima_imagen = 0.0
        self.fallo: str | None = None

    def mandar(self, puntos, imagen_fn, cabeceras):
        self.puntos = puntos
        if time.monotonic() - self._ultima_imagen >= 0.5:
            self._ultima_imagen = time.monotonic()
            self.imagen = (imagen_fn(), cabeceras)
        self._despertar.set()

    def run(self):
        while True:
            self._despertar.wait()
            self._despertar.clear()
            puntos, imagen = self.puntos, self.imagen
            self.puntos = self.imagen = None
            try:
                if puntos is not None:
                    pedir(f'{self.base}/api/camara-en-vivo/puntos', self.token, json.dumps(puntos).encode())
                if imagen is not None:
                    pedir(f'{self.base}/api/camara-en-vivo/analisis', self.token, imagen[0], imagen[1], 'image/jpeg')
                self.fallo = None
            except urllib.error.HTTPError as error:
                self.fallo = f'HTTP {error.code}'
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                self.fallo = 'sin conexión'


def analizar_video(args, modelo):
    captura = cv2.VideoCapture(args.video)
    if not captura.isOpened():
        sys.exit(f'No se pudo abrir {args.video}')
    fps = captura.get(cv2.CAP_PROP_FPS) or 30
    ancho, alto = int(captura.get(cv2.CAP_PROP_FRAME_WIDTH)), int(captura.get(cv2.CAP_PROP_FRAME_HEIGHT))
    escritor = cv2.VideoWriter(args.salida, cv2.VideoWriter_fourcc(*'mp4v'), fps, (ancho, alto)) if args.salida else None
    seguidor, informe, medidor, n, personas = SeguidorPersonas(), Informe(), MedidorMovimiento(), 0, []
    while True:
        ok, cuadro = captura.read()
        if not ok:
            break
        t = n / fps
        medidor.agregar(t, cuadro)
        seguidor.actualizar(t, modelo.esqueletos(cuadro, t * 1000), ancho, alto)
        medir_movimiento(medidor, seguidor, t)
        personas = seguidor.visibles
        informe.avisar(t, personas)
        dibujar(cuadro, personas)
        if escritor:
            escritor.write(cuadro)
        if args.ventana:
            cv2.imshow('SistemPersonal', cuadro)
            if cv2.waitKey(max(1, int(1000 / fps))) == 27:
                break
        n += 1
    print(f'{n} cuadros ({n / fps:.1f} s). Estado final: {peor_estado(personas)}')
    if escritor:
        escritor.release()
        print(f'Video con el esqueleto: {args.salida}')


def analizar_webcam(args, modelo):
    captura = cv2.VideoCapture(args.webcam)
    if not captura.isOpened():
        sys.exit('No se pudo abrir la cámara')
    seguidor, informe, medidor, inicio = SeguidorPersonas(), Informe(), MedidorMovimiento(), time.monotonic()
    while True:
        ok, cuadro = captura.read()
        if not ok:
            break
        alto, ancho = cuadro.shape[:2]
        t = time.monotonic() - inicio
        medidor.agregar(t, cuadro)
        seguidor.actualizar(t, modelo.esqueletos(cuadro, t * 1000), ancho, alto)
        medir_movimiento(medidor, seguidor, t)
        personas = seguidor.visibles
        informe.avisar(t, personas)
        cv2.imshow('SistemPersonal (Esc para salir)', dibujar(cuadro, personas))
        if cv2.waitKey(1) == 27:
            break


class Descargador(threading.Thread):
    """Pide cuadros al servidor sin parar y guarda solo el último: así la red (que en la nube tarda) no frena el análisis."""

    def __init__(self, base, token):
        super().__init__(daemon=True)
        self.base, self.token, self.ultimo, self.estado, self.fallo, self.hora = base, token, None, 204, None, 0.0
        self.candado = threading.Lock()

    def run(self):
        while True:
            try:
                estado, datos, cabeceras = pedir(f'{self.base}/api/camara-en-vivo?original=1', self.token)
                with self.candado:
                    self.estado = estado
                    self.ultimo = (datos, cabeceras) if estado != 204 else None
                    self.hora = time.monotonic()
                self.fallo = None
                if estado == 204:
                    time.sleep(0.3)
            except urllib.error.HTTPError as error:
                self.fallo = error.code
                time.sleep(1)
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                self.fallo = 'sin conexión'
                time.sleep(1)

    def tomar(self):
        """(hora de llegada, (cuadro, cabeceras)) o None."""
        with self.candado:
            return (self.hora, self.ultimo) if self.ultimo is not None else None


def analizar_servidor(args, modelo):
    base = args.servidor.rstrip('/')
    _, cuerpo, _ = pedir(f'{base}/api/login', cuerpo=json.dumps({'correo': args.correo, 'clave': args.clave}).encode())
    token = json.loads(cuerpo)['token']
    print('Conectado. Esperando cuadros de la cámara del celular...')
    enviador = Enviador(base, token)
    enviador.start()
    # Tres pedidos a la vez: con la nube cada uno tarda medio segundo, y de uno en uno solo llegarían 2 cuadros por segundo.
    descargadores = [Descargador(base, token) for _ in range(3)]
    for k, d in enumerate(descargadores):
        d.start()
        time.sleep(0.15 * k)
    descargador = descargadores[0]
    seguidor, informe, medidor = SeguidorPersonas(), Informe(), MedidorMovimiento()
    inicio, sin_senal, ultimo_hash, cuadros, reporte = time.monotonic(), True, None, 0, time.monotonic()
    hora_previa, ultimo_depurado = 0.0, 0.0
    while True:
        try:
            if any(d.fallo in (401, 403) for d in descargadores):
                sys.exit('El servidor rechazó la sesión. Revisa el correo y la contraseña del cliente.')
            llegados = [x for x in (d.tomar() for d in descargadores) if x is not None]
            nuevo = max(llegados, key=lambda x: x[0]) if llegados else None
            if nuevo is None:
                estado = 204
            elif nuevo[0] <= hora_previa:  # nada más reciente que lo ya analizado (los pedidos pueden llegar desordenados)
                time.sleep(0.02)
                continue
            else:
                hora_previa = nuevo[0]
                estado, (datos, cabeceras) = 200, nuevo[1]
            if estado == 204:
                if not sin_senal:
                    print('Sin señal del celular')
                    seguidor.reiniciar()
                    informe = Informe()
                sin_senal = True
                time.sleep(0.1)
                continue
            sin_senal = False
            huella = hash(datos)
            if huella == ultimo_hash:  # todavía no llegó un cuadro nuevo: no se repite el trabajo
                time.sleep(0.02)
                continue
            ultimo_hash = huella
            cuadro = cv2.imdecode(np.frombuffer(datos, np.uint8), cv2.IMREAD_COLOR)
            # El celular manda el cuadro como sale del sensor, con la indicación de cómo girarlo.
            cuadro = enderezar(cuadro, int(cabeceras.get('X-Rotacion', 0)), cabeceras.get('X-Espejo') == '1')
            alto, ancho = cuadro.shape[:2]
            t = time.monotonic() - inicio
            medidor.agregar(t, cuadro)
            seguidor.actualizar(t, modelo.esqueletos(cuadro, t * 1000), ancho, alto)
            medir_movimiento(medidor, seguidor, t)
            personas = seguidor.visibles
            informe.avisar(t, personas)
            if DEPURAR and t - ultimo_depurado >= 0.4:
                ultimo_depurado = t
                for p in personas:
                    m = p.resultado.medidas if p.resultado else None
                    if m:
                        print(f'  [{t:6.1f}] P{p.id} inclinación {m.inclinacion:.0f}° cadera_y {m.cadera_y:.2f} tronco {m.tronco:.0f}px {p.resultado.estado}')
            postura, estado_global, cantidad = resumen(personas)
            enviador.mandar(
                datos_puntos(personas, ancho, alto),
                lambda: cv2.imencode('.jpg', dibujar(cuadro.copy(), personas), [cv2.IMWRITE_JPEG_QUALITY, 70])[1].tobytes(),
                {'X-Postura': postura, 'X-Estado': estado_global, 'X-Personas': str(cantidad)})
            cuadros += 1
            if time.monotonic() - reporte >= 10:
                print(f'[{t:6.1f} s] analizando {cuadros / (time.monotonic() - reporte):.1f} cuadros por segundo'
                      + (f' · servidor: {enviador.fallo}' if enviador.fallo else ''))
                cuadros, reporte = 0, time.monotonic()
        except urllib.error.HTTPError as error:
            if error.code in (401, 403):
                sys.exit('El servidor rechazó la sesión. Revisa el correo y la contraseña del cliente.')
            print(f'Servidor respondió {error.code}; reintentando...')
            time.sleep(1)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            print('No se pudo hablar con el servidor; reintentando...')
            time.sleep(1)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    origen = p.add_mutually_exclusive_group(required=True)
    origen.add_argument('--video', help='archivo de video para analizar')
    origen.add_argument('--webcam', type=int, metavar='N', help='número de la cámara de esta computadora')
    origen.add_argument('--servidor', help='dirección del servidor, por ejemplo http://localhost:3000')
    p.add_argument('--salida', help='con --video: guarda un video con el esqueleto dibujado')
    p.add_argument('--ventana', action='store_true', help='con --video: muestra la ventana mientras analiza')
    p.add_argument('--correo', help='con --servidor: correo de la cuenta del cliente')
    p.add_argument('--clave', help='con --servidor: contraseña del cliente')
    p.add_argument('--modelo', choices=sorted(MODELOS), default='full',
                   help='lite (el más rápido), full (por defecto) o heavy (el más preciso y el más lento)')
    p.add_argument('--personas', type=int, default=3, help='máximo de personas a seguir a la vez (por defecto 3)')
    p.add_argument('--mosaico', choices=['auto', 'si', 'no'], default='auto',
                   help='mirar el cuadro también por recortes para ver personas lejanas (auto: solo en cuadros muy alargados)')
    p.add_argument('--sin-mejora', action='store_true', help='no realzar imágenes oscuras ni agrandar las chicas')
    args = p.parse_args()
    if args.servidor and not (args.correo and args.clave):
        p.error('--servidor necesita --correo y --clave')
    sys.stdout.reconfigure(line_buffering=True)  # que los avisos salgan al instante aunque se redirija la salida
    modelo = ModeloPose(args.modelo, args.personas, mejorar=not args.sin_mejora, mosaico=args.mosaico)
    try:
        if args.video:
            analizar_video(args, modelo)
        elif args.webcam is not None:
            analizar_webcam(args, modelo)
        else:
            analizar_servidor(args, modelo)
    except KeyboardInterrupt:
        pass
    finally:
        modelo.cerrar()


if __name__ == '__main__':
    main()
