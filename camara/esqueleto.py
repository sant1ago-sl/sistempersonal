"""Saca el esqueleto de TODAS las personas de una imagen con MediaPipe y lo dibuja. Es la única parte que usa un modelo."""
from pathlib import Path

import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions, vision

from postura import Persona, Punto, peor_estado, sin_duplicados

MODELOS = {
    'lite': 'pose_landmarker_lite.task',      # el más rápido; falla más con personas lejanas o de lado
    'full': 'pose_landmarker_full.task',      # equilibrado (el de siempre)
    'heavy': 'pose_landmarker_heavy.task',    # el más preciso; usa más computadora
}
URL_MODELO = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_{}/float16/latest/pose_landmarker_{}.task'
CARPETA = Path(__file__).parent / 'modelos'
# Número de cada punto en el modelo de MediaPipe.
INDICES = {
    'nariz': 0, 'ojo_i': 2, 'ojo_d': 5, 'oreja_i': 7, 'oreja_d': 8,
    'hombro_i': 11, 'hombro_d': 12, 'codo_i': 13, 'codo_d': 14, 'muneca_i': 15, 'muneca_d': 16,
    'cadera_i': 23, 'cadera_d': 24, 'rodilla_i': 25, 'rodilla_d': 26, 'tobillo_i': 27, 'tobillo_d': 28,
}
HUESOS = [
    ('hombro_i', 'hombro_d'), ('cadera_i', 'cadera_d'), ('hombro_i', 'cadera_i'), ('hombro_d', 'cadera_d'),
    ('cadera_i', 'rodilla_i'), ('rodilla_i', 'tobillo_i'), ('cadera_d', 'rodilla_d'), ('rodilla_d', 'tobillo_d'),
    ('hombro_i', 'codo_i'), ('codo_i', 'muneca_i'), ('hombro_d', 'codo_d'), ('codo_d', 'muneca_d'),  # brazos
    ('oreja_i', 'ojo_i'), ('ojo_i', 'nariz'), ('nariz', 'ojo_d'), ('ojo_d', 'oreja_d'),                 # cara
]
COLORES = {'normal': (80, 200, 60), 'verificando': (0, 165, 255), 'caida': (50, 50, 230)}  # BGR
TEXTO = {
    'de_pie': 'DE PIE', 'sentado': 'SENTADO', 'acostado': 'ACOSTADO', 'inclinado': 'INCLINADO',
    'erguido': 'ERGUIDO', 'parcial': 'SOLO PARTE SUPERIOR', 'sin_persona': 'NO SE VE',
}


def enderezar(cuadro_bgr, rotacion=0, espejo=False):
    """Deja derecho un cuadro que el celular mandó tal como sale del sensor: lo gira en el sentido de las agujas del reloj
    (0, 90, 180 o 270 grados) y, si hace falta, lo voltea como un espejo."""
    giros = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}
    if rotacion in giros:
        cuadro_bgr = cv2.rotate(cuadro_bgr, giros[rotacion])
    return cv2.flip(cuadro_bgr, 1) if espejo else cuadro_bgr


def mejorar_imagen(cuadro_bgr, ancho_min=640):
    """Prepara la imagen para el modelo: agranda las chicas y, si hay poca luz o poco contraste, la realza.

    Las coordenadas del esqueleto son relativas (0 a 1), así que el cambio de tamaño no afecta los resultados.
    """
    alto, ancho = cuadro_bgr.shape[:2]
    if ancho < ancho_min:
        escala = ancho_min / ancho
        cuadro_bgr = cv2.resize(cuadro_bgr, None, fx=escala, fy=escala, interpolation=cv2.INTER_CUBIC)
    lab = cv2.cvtColor(cuadro_bgr, cv2.COLOR_BGR2LAB)
    luz, a, b = cv2.split(lab)
    brillo = luz.mean()
    # Realza lo oscuro o de poco contraste, pero no lo casi negro: ahí solo se amplificaría el ruido y aparecerían fantasmas.
    if brillo >= 30 and (brillo < 110 or luz.std() < 45):
        luz = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(luz)
        cuadro_bgr = cv2.cvtColor(cv2.merge((luz, a, b)), cv2.COLOR_LAB2BGR)
    return cuadro_bgr


def _recortes(ancho, alto):
    """Recortes cuadrados (x0, y0, x1, y1) que cubren un cuadro alargado, con 30 % de superposición.

    Cada recorte agranda a las personas lejanas. Sirve para cuadros anchos (16:9) y altos (fotos verticales del celular).
    """
    lado = min(ancho, alto)
    paso = max(int(lado * 0.7), 1)
    largo = max(ancho, alto)
    inicios = list(range(0, max(largo - lado, 0) + 1, paso))
    if inicios[-1] != max(largo - lado, 0):
        inicios.append(max(largo - lado, 0))
    if ancho >= alto:
        return [(i, 0, i + lado, lado) for i in inicios]
    return [(0, i, lado, i + lado) for i in inicios]


UMBRAL_LENTO_MS = 150  # más separados que esto, los cuadros ya no sirven para seguir a la persona con el modo video


class ModeloPose:
    """Detecta a todas las personas del cuadro.

    mosaico: 'auto' (en cuadros anchos, como 16:9, además del cuadro entero se mira por recortes: así se ven mejor las
    personas lejanas o varias a la vez), 'si' o 'no'. Con mosaico el modelo trabaja cuadro por cuadro (sin seguimiento
    interno); el seguimiento de personas lo hace postura.SeguidorPersonas.
    """

    def __init__(self, modelo='full', personas=4, confianza=0.5, mejorar=True, mosaico='auto'):
        archivo = CARPETA / MODELOS[modelo]
        if not archivo.exists():
            raise FileNotFoundError(f'Falta el modelo {archivo.name}. Ejecuta instalar.ps1 (o descárgalo de {URL_MODELO.format(modelo, modelo)}).')

        def crear(modo):
            return vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=str(archivo)),
                running_mode=modo,
                num_poses=personas,
                # 0.5: más bajo veía personas en pósteres y sillas.
                min_pose_detection_confidence=confianza,
                min_pose_presence_confidence=confianza,
                min_tracking_confidence=confianza,
            ))

        self._crear = crear
        self._video = crear(vision.RunningMode.VIDEO)
        self._imagen = None  # se crea la primera vez que hace falta el mosaico
        self._mejorar = mejorar
        self._mosaico = mosaico
        self._ultimo_ms = -1
        self._vacio = False

    @staticmethod
    def _convertir(resultado, recorte=None, total=None):
        """Pasa los puntos de un recorte (x0, y0, x1, y1) a coordenadas del cuadro completo (total = (ancho, alto))."""
        x0, y0, x1, y1 = recorte or (0, 0, 1, 1)
        ancho, alto = total or (1, 1)
        salida = []
        for puntos in resultado.pose_landmarks:
            salida.append({
                n: Punto((puntos[i].x * (x1 - x0) + x0) / ancho, (puntos[i].y * (y1 - y0) + y0) / alto, puntos[i].visibility)
                for n, i in INDICES.items()
            })
        return salida

    @staticmethod
    def _imagen_mp(bgr):
        return mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))

    def esqueletos(self, cuadro_bgr, milisegundos):
        """Esqueleto de cada persona que se ve en el cuadro (lista vacía si no hay nadie)."""
        imagen_bgr = mejorar_imagen(cuadro_bgr) if self._mejorar else cuadro_bgr
        alto, ancho = imagen_bgr.shape[:2]
        alargado = max(ancho, alto) / min(ancho, alto) >= 2.0  # solo cuadros muy alargados (no las fotos de celular ni el 16:9)
        if self._mosaico == 'no' or (self._mosaico == 'auto' and not alargado):
            anterior = self._ultimo_ms
            self._ultimo_ms = max(int(milisegundos), self._ultimo_ms + 1)  # el modelo exige tiempos crecientes
            # El modo video sigue a la persona de un cuadro al siguiente. Con pocos cuadros por segundo (mucho movimiento
            # entre uno y otro, como en una caída) o tras no ver a nadie, ese seguimiento se pierde y no se recupera:
            # entonces se busca a la persona desde cero en cada cuadro.
            if self._vacio or (anterior >= 0 and self._ultimo_ms - anterior > UMBRAL_LENTO_MS):
                if self._imagen is None:
                    self._imagen = self._crear(vision.RunningMode.IMAGE)
                encontrados = self._convertir(self._imagen.detect(self._imagen_mp(imagen_bgr)))
            else:
                encontrados = self._convertir(self._video.detect_for_video(self._imagen_mp(imagen_bgr), self._ultimo_ms))
            self._vacio = not encontrados
            return encontrados

        if self._imagen is None:
            self._imagen = self._crear(vision.RunningMode.IMAGE)
        encontrados = self._convertir(self._imagen.detect(self._imagen_mp(imagen_bgr)))
        for x0, y0, x1, y1 in _recortes(ancho, alto):
            recorte = imagen_bgr[y0:y1, x0:x1]
            encontrados += self._convertir(self._imagen.detect(self._imagen_mp(recorte)), (x0, y0, x1, y1), (ancho, alto))
        return sin_duplicados(encontrados, distancia=0.05)

    def cerrar(self):
        self._video.close()
        if self._imagen is not None:
            self._imagen.close()


def _rotulo(cuadro, texto, origen, color, escala=0.5):
    (w, h), _ = cv2.getTextSize(texto, cv2.FONT_HERSHEY_SIMPLEX, escala, 1)
    x, y = origen
    cv2.rectangle(cuadro, (x - 2, y - h - 4), (x + w + 2, y + 3), color, -1)
    cv2.putText(cuadro, texto, (x, y), cv2.FONT_HERSHEY_SIMPLEX, escala, (255, 255, 255), 1, cv2.LINE_AA)


def dibujar(cuadro, personas: list[Persona]):
    """Dibuja el esqueleto de cada persona con su número, su postura y el ángulo del tronco. Devuelve el cuadro."""
    alto, ancho = cuadro.shape[:2]
    global_ = peor_estado(personas)
    for persona in personas:
        r = persona.resultado
        if r is None or not persona.detectada or not persona.esqueleto:
            continue
        color = COLORES[r.estado]
        px = {n: (int(p.x * ancho), int(p.y * alto)) for n, p in persona.esqueleto.items() if p.visibilidad >= 0.5}
        for a, b in HUESOS:
            if a in px and b in px:
                cv2.line(cuadro, px[a], px[b], color, 3, cv2.LINE_AA)
        for punto in px.values():
            cv2.circle(cuadro, punto, 5, (255, 255, 255), -1, cv2.LINE_AA)
            cv2.circle(cuadro, punto, 5, color, 2, cv2.LINE_AA)
        cabeza = px.get('nariz') or px.get('hombro_i') or px.get('hombro_d') or next(iter(px.values()), None)
        if cabeza:
            estado = 'CAIDA' if r.estado == 'caida' else 'POSIBLE CAIDA' if r.estado == 'verificando' else TEXTO[r.postura]
            etiqueta = f'P{persona.id} {estado}'
            if r.medidas:
                etiqueta += f' {r.medidas.angulo:.0f}°'.replace('°', ' grados')
            if r.encorvado and r.estado == 'normal':
                etiqueta += ' ENCORVADO'
            _rotulo(cuadro, etiqueta, (max(4, min(cabeza[0] - 40, ancho - 260)), max(40, cabeza[1] - 14)), color)

    visibles = sum(1 for p in personas if p.detectada)
    if global_ == 'caida':
        cayeron = ', '.join(f'P{p.id}' for p in personas if p.resultado and p.resultado.estado == 'caida')
        texto, color = f'CAIDA DETECTADA ({cayeron})', COLORES['caida']
    elif global_ == 'verificando':
        texto, color = 'POSIBLE CAIDA...', COLORES['verificando']
    else:
        texto, color = (f'{visibles} PERSONA{"S" if visibles != 1 else ""} EN CUADRO' if visibles else 'NADIE EN CUADRO'), (40, 40, 40)
    cv2.rectangle(cuadro, (0, 0), (ancho, 34), color, -1)
    cv2.putText(cuadro, texto, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv2.LINE_AA)
    return cuadro
