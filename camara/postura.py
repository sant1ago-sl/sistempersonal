"""Postura y caídas a partir de un esqueleto (puntos del cuerpo). No usa imágenes ni librerías externas.

La entrada es el esqueleto que entrega cualquier modelo de pose (aquí MediaPipe): nariz, hombros, caderas,
rodillas y tobillos, con coordenadas normalizadas (x, y entre 0 y 1; y crece hacia abajo).

Las medidas del cuerpo:
  - ángulo del tronco: el de la línea cadera-hombros con el suelo. 90° es recto. Una persona joven y sana está
    cerca de 90°; una persona mayor suele estar en 75° a 85° por la joroba (cifosis). Por dentro se usa la
    inclinación respecto a la vertical (0° = recto), que es 90° menos ese ángulo.
  - inclinación habitual ("base"): lo que mide CADA persona cuando está de pie o sentada. Se aprende sola con la
    mediana de los últimos 30 s. Así un adulto mayor encorvado no se confunde con alguien que se está cayendo,
    porque todo se mide contra su propia postura y no contra una recta ideal.
  - cabeza adelantada: cuánto sale la nariz hacia delante de los hombros, en troncos. Con la base, marca "encorvado".
  - cadera relativa: cuánto bajó la cadera, en "troncos" (no depende de qué tan lejos está la persona).
  - pierna / muslo: separación vertical cadera-tobillo y cadera-rodilla, también en troncos.

Una CAÍDA es un cambio brusco, no una postura: el tronco se tiende al menos 40° en menos de 1.5 s (hasta pasar de
45° y de 30° sobre su base), la cadera baja al menos 0.6 troncos y después la persona sigue tendida, o deja de
verse, durante 2 s. Acostarse despacio, sentarse rápido o agacharse a atarse un zapato no cumplen esas condiciones.

Varias personas: `SeguidorPersonas` le da un número a cada persona del cuadro, la sigue de un cuadro al siguiente
y lleva un detector independiente por persona. Si una cae, avisa cuál.

Los umbrales salen de los cuatro videos de prueba (UR Fall Detection) y de esqueletos sintéticos. Son de demostración:
no están validados con personas mayores reales ni sirven para decisiones médicas.
"""
from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass, field
from statistics import median

VISIBILIDAD_MIN = 0.5       # un punto con menos confianza que esto se ignora
TRONCO_MIN_PX = 8           # un tronco más corto es ruido o una persona demasiado lejana

# Postura
INCLINADO_DESDE = 35        # grados respecto a la vertical, para alguien sin joroba (se suma su base)
INCLINADO_TOPE = 50         # por mucho que se encorve, "inclinado" nunca pasa de aquí (acostado empieza en 55)
ACOSTADO_DESDE = 55
SENTADO_PIERNA_MAX = 1.05   # cadera-tobillo en troncos. En los videos: de pie 1.3 a 1.45, sentado 0.7 a 0.8
SENTADO_MUSLO_MAX = 0.6     # sin tobillos a la vista, cadera-rodilla en troncos. De pie 0.74, sentado 0.45
SUAVIZADO_S = 0.7           # la postura mostrada es la más frecuente de este lapso, para que no parpadee

# Postura habitual de cada persona (joroba)
BASE_VENTANA_S = 30         # la inclinación habitual es la mediana de este lapso
BASE_MIN_MUESTRAS = 15      # con menos datos se asume una persona recta (base 0)
BASE_MAX = 30               # más encorvado que esto ya no es una joroba normal: no se compensa más
ENCORVADO_DESDE = 8         # grados de base (tronco a 82° del suelo o menos) para decir "encorvado"
CABEZA_ADELANTADA = 0.45    # nariz adelantada, en troncos, de forma sostenida

# Caída
TENDIDO_CAIDA = 60          # PROTOTIPO: quien queda con el tronco a 60° o más (90° = acostado) cuenta como caída, sin importar si fue brusco
TENDIDO_S = 1.0             # ... si se mantiene así este tiempo (después sigue la confirmación normal de CONFIRMAR_S)
VENTANA_S = 1.5             # tiempo en el que debe ocurrir el cambio brusco
GIRO_MIN = 40               # grados que el tronco debe tenderse dentro de la ventana
CAIDA_CADERA_MIN = 0.45     # troncos que debe bajar la cadera dentro de la ventana
CAIDA_INCLINACION_MIN = 42  # el tronco debe quedar al menos así de tendido (a pocos cuadros por segundo no llega a 55)
CAIDA_SOBRE_BASE = 30       # ... y al menos esto por encima de su postura habitual
CAIDA_INCLINACION_TOPE = 60
CONFIRMAR_S = 2.0           # tiempo tendida (o sin verse) para confirmar la caída
CANCELAR_S = 0.6            # tiempo erguida, sin interrupciones, para descartar la posible caída
RECUPERAR_S = 1.0           # tiempo erguida para dar por terminada la caída

# Varias personas
DISTANCIA_TOPE = 0.6        # con pocos cuadros por segundo la persona se mueve más entre cuadro y cuadro: el radio crece con el tiempo sin verla, hasta esto
DISTANCIA_MAX = 0.25        # cuánto se puede mover una persona entre cuadros (fracción del cuadro) para seguir siendo la misma
DUPLICADO_DIST = 0.06       # dos esqueletos más cerca que esto son la misma persona detectada dos veces
OLVIDAR_S = 2.5             # una persona que deja de verse se olvida después de esto...
OLVIDAR_CAIDA_S = 120       # ...salvo que esté en una posible caída o caída: esa se mantiene
SUAVIZADO_PUNTOS = 0.6      # peso del cuadro nuevo al suavizar los puntos (1 = sin suavizar)
ESTATICA_S = 15             # una "persona" que no se mueve en la imagen durante tanto tiempo es un póster, una silla o una sombra
TORSO_CONFIANZA_MIN = 0.6   # un esqueleto cuyo torso (hombros y caderas) tiene menos confianza se descarta (sillas, abrigos)
PARCIAL_CONFIANZA_MIN = 0.7 # con solo la parte de arriba hace falta más seguridad: hombros y nariz
PARCIAL_ANCHO_MIN = 0.04    # los hombros deben medir al menos esto del ancho del cuadro
HOMBROS_SOBRE_CUELLO = (0.8, 5.0)  # ancho de hombros entre distancia nariz-hombros: en una persona real, de 1.5 a 3.5
CONFIRMAR_PERSONA = 3       # cuadros en que debe verse a alguien nuevo antes de contarlo como persona

NOMBRES = ('nariz', 'hombro_i', 'hombro_d', 'cadera_i', 'cadera_d', 'rodilla_i', 'rodilla_d', 'tobillo_i', 'tobillo_d')
# 'parcial': se ve a la persona (cara y hombros) pero no sus caderas, por ejemplo con un selfie en la mano.
# Con eso se puede contar y dibujar, pero no juzgar si cayó.
POSTURAS = ('de_pie', 'sentado', 'acostado', 'inclinado', 'erguido', 'parcial', 'sin_persona')
ESTADOS = ('normal', 'verificando', 'caida')


@dataclass(frozen=True)
class Punto:
    x: float
    y: float
    visibilidad: float = 1.0


Esqueleto = dict[str, Punto]


@dataclass(frozen=True)
class Medidas:
    inclinacion: float       # grados respecto a la vertical, 0 = erguido, 90 = tendido
    tronco: float            # largo hombros-caderas en píxeles
    cadera_y: float          # altura de la cadera en píxeles (crece hacia abajo)
    muslo: float | None      # (rodilla - cadera) / tronco, vertical
    pierna: float | None     # (tobillo - cadera) / tronco, vertical
    cabeza: float | None = None  # nariz adelantada respecto a los hombros, en troncos (siempre positiva)

    @property
    def angulo(self) -> float:
        """Ángulo del tronco con el suelo: 90° recto, 80° con joroba, cerca de 0° tendido."""
        return 90 - self.inclinacion


@dataclass(frozen=True)
class Resultado:
    postura: str
    estado: str              # normal, verificando (posible caída) o caida (confirmada)
    evento: str | None       # 'caida' al confirmarse, 'recuperado' al volver a estar erguida, o None
    medidas: Medidas | None
    base: float = 0.0        # su inclinación habitual, en grados
    encorvado: bool = False


def _centro(esqueleto: Esqueleto, nombres: tuple[str, ...], ancho: float, alto: float):
    puntos = [esqueleto[n] for n in nombres if n in esqueleto and esqueleto[n].visibilidad >= VISIBILIDAD_MIN]
    if not puntos:
        return None
    return (sum(p.x for p in puntos) / len(puntos) * ancho, sum(p.y for p in puntos) / len(puntos) * alto)


def medir(esqueleto: Esqueleto | None, ancho: float, alto: float) -> Medidas | None:
    """Devuelve las medidas del cuerpo, o None si no se ve lo mínimo (un hombro y una cadera)."""
    if not esqueleto:
        return None
    hombros = _centro(esqueleto, ('hombro_i', 'hombro_d'), ancho, alto)
    caderas = _centro(esqueleto, ('cadera_i', 'cadera_d'), ancho, alto)
    if hombros is None or caderas is None:
        return None
    dx, dy = hombros[0] - caderas[0], hombros[1] - caderas[1]
    tronco = math.hypot(dx, dy)
    if tronco < TRONCO_MIN_PX:
        return None
    rodillas = _centro(esqueleto, ('rodilla_i', 'rodilla_d'), ancho, alto)
    tobillos = _centro(esqueleto, ('tobillo_i', 'tobillo_d'), ancho, alto)
    nariz = _centro(esqueleto, ('nariz',), ancho, alto)
    return Medidas(
        inclinacion=math.degrees(math.atan2(abs(dx), abs(dy))),
        tronco=tronco,
        cadera_y=caderas[1],
        muslo=(rodillas[1] - caderas[1]) / tronco if rodillas else None,
        pierna=(tobillos[1] - caderas[1]) / tronco if tobillos else None,
        cabeza=abs(nariz[0] - hombros[0]) / tronco if nariz else None,
    )


def umbral_inclinado(base: float = 0.0) -> float:
    """Desde cuántos grados de inclinación se considera "inclinado": 35° más su joroba, sin pasar de 50°."""
    return min(INCLINADO_DESDE + base, INCLINADO_TOPE)


def clasificar(m: Medidas | None, base: float = 0.0) -> str:
    """Postura de un solo cuadro: de_pie, sentado, acostado, inclinado, erguido (piernas fuera de cuadro) o sin_persona.

    `base` es la inclinación habitual de esa persona: con joroba se tolera más antes de decir "inclinado".
    """
    if m is None:
        return 'sin_persona'
    if m.inclinacion >= ACOSTADO_DESDE:
        return 'acostado'
    if m.inclinacion >= umbral_inclinado(base):
        return 'inclinado'
    if m.pierna is not None:
        return 'sentado' if m.pierna < SENTADO_PIERNA_MAX else 'de_pie'
    if m.muslo is not None:
        return 'sentado' if m.muslo < SENTADO_MUSLO_MAX else 'de_pie'
    return 'erguido'


class DetectorCaidas:
    """Recibe un esqueleto por cuadro, con su hora en segundos, y avisa cuando hay una caída. Uno por persona."""

    def __init__(self):
        self.reiniciar()

    @property
    def sospecha(self) -> float:
        """Hora en que empezó la posible caída."""
        return self._sospecha

    def reiniciar(self):
        self.estado = 'normal'
        self.base = 0.0
        self.encorvado = False
        self._historial: deque[tuple[float, Medidas]] = deque()
        self._posturas: deque[tuple[float, str]] = deque()
        self._habitual: deque[tuple[float, float, float | None, str]] = deque()
        self._mostrada = 'sin_persona'
        self._sospecha = 0.0
        self._erguida_desde: float | None = None
        self._erguida_verificando: float | None = None
        self._tendido_desde: float | None = None

    def actualizar(self, t: float, esqueleto: Esqueleto | None, ancho: float, alto: float, confirmable: bool = True) -> Resultado:
        medidas = medir(esqueleto, ancho, alto)
        bruta = 'parcial' if medidas is None and solo_parte_superior(esqueleto) else clasificar(medidas, self.base)
        erguida = bruta in ('de_pie', 'sentado', 'erguido')
        evento = None

        if medidas:
            self._historial.append((t, medidas))
        while self._historial and t - self._historial[0][0] > VENTANA_S:
            self._historial.popleft()
        self._posturas.append((t, bruta))
        while t - self._posturas[0][0] > SUAVIZADO_S:
            self._posturas.popleft()
        if self.estado == 'normal' and medidas and erguida:
            self._aprender_postura_habitual(t, medidas, bruta)

        if self.estado == 'normal':
            # Prototipo: acostado = caída. Se vigila también el cambio brusco, que avisa un poco antes.
            if medidas and medidas.inclinacion >= TENDIDO_CAIDA:
                self._tendido_desde = t if self._tendido_desde is None else self._tendido_desde
            else:
                self._tendido_desde = None
            tendido = self._tendido_desde is not None and t - self._tendido_desde >= TENDIDO_S
            if medidas and (tendido or self._cambio_brusco(medidas)):
                self.estado, self._sospecha, self._erguida_verificando = 'verificando', self._tendido_desde if tendido else t, None
        elif self.estado == 'verificando':
            # Un cuadro suelto de pie no basta: el modelo a veces "ve" un cuerpo fantasma donde estaba la persona.
            if medidas and medidas.inclinacion < umbral_inclinado(self.base):
                desde = self._erguida_verificando = self._erguida_verificando if self._erguida_verificando is not None else t
                if t - desde >= CANCELAR_S:
                    self.estado = 'normal'      # se levantó enseguida: falsa alarma
                    self._historial.clear()
                    self._erguida_verificando = None
            else:
                self._erguida_verificando = None
            if self.estado == 'verificando' and t - self._sospecha >= CONFIRMAR_S:
                if confirmable:
                    self.estado, evento = 'caida', 'caida'
                    self._erguida_desde = None
                elif t - self._sospecha >= CONFIRMAR_S + 3:
                    # Pasó el tiempo y en la imagen nada se movió: era un objeto que el modelo vio un instante "caerse".
                    self.estado = 'normal'
                    self._historial.clear()
        else:  # caida
            if erguida:
                self._erguida_desde = t if self._erguida_desde is None else self._erguida_desde
                if t - self._erguida_desde >= RECUPERAR_S:
                    self.estado, evento = 'normal', 'recuperado'
                    self._historial.clear()
            else:
                self._erguida_desde = None
        return Resultado(self._suavizar(), self.estado, evento, medidas, self.base, self.encorvado)

    def _aprender_postura_habitual(self, t: float, m: Medidas, postura: str):
        """Mediana de su inclinación cuando está erguida: su postura de siempre, con o sin joroba.

        La base (para tolerar la joroba al detectar caídas) usa de pie y sentada. "Encorvado" solo se decide con la
        persona de pie: sentada e inclinada hacia delante es normal.
        """
        self._habitual.append((t, m.inclinacion, m.cabeza, postura))
        while self._habitual and t - self._habitual[0][0] > BASE_VENTANA_S:
            self._habitual.popleft()
        if len(self._habitual) < BASE_MIN_MUESTRAS:
            return
        self.base = min(median(i for _, i, _, _ in self._habitual), BASE_MAX)
        de_pie = [(i, c) for _, i, c, p in self._habitual if p in ('de_pie', 'erguido')]
        if len(de_pie) < BASE_MIN_MUESTRAS:
            return
        cabezas = [c for _, c in de_pie if c is not None]
        adelantada = bool(cabezas) and median(cabezas) >= CABEZA_ADELANTADA
        self.encorvado = median(i for i, _ in de_pie) >= ENCORVADO_DESDE or adelantada

    def _suavizar(self) -> str:
        cuenta: dict[str, int] = {}
        for _, p in self._posturas:
            cuenta[p] = cuenta.get(p, 0) + 1
        mejor = max(cuenta, key=cuenta.get)
        if cuenta[mejor] > cuenta.get(self._mostrada, 0):  # solo cambia si otra postura gana claramente
            self._mostrada = mejor
        return self._mostrada

    def _cambio_brusco(self, ahora: Medidas) -> bool:
        minimo = max(CAIDA_INCLINACION_MIN, min(self.base + CAIDA_SOBRE_BASE, CAIDA_INCLINACION_TOPE))
        if ahora.inclinacion < minimo:
            return False
        previas = [m for _, m in self._historial]
        giro = ahora.inclinacion - min(m.inclinacion for m in previas)
        bajada = (ahora.cadera_y - min(m.cadera_y for m in previas)) / max(m.tronco for m in previas)
        return giro >= GIRO_MIN and bajada >= CAIDA_CADERA_MIN


# ---------- varias personas ----------
def _centro_normalizado(esqueleto: Esqueleto):
    """Centro del cuerpo (hombros y caderas) en coordenadas normalizadas, o None si no hay torso visible."""
    puntos = [esqueleto[n] for n in ('hombro_i', 'hombro_d', 'cadera_i', 'cadera_d')
              if n in esqueleto and esqueleto[n].visibilidad >= VISIBILIDAD_MIN]
    if not puntos:
        return None
    return (sum(p.x for p in puntos) / len(puntos), sum(p.y for p in puntos) / len(puntos))


def cuerpo_creible(e: Esqueleto, ancho: float = 1.0, alto: float = 1.0) -> bool:
    """El cuerpo completo no debe tener proporciones imposibles: hombros o caderas exageradamente anchos respecto al
    tronco, o muslos ridículamente cortos o largos. Es un filtro suave (una persona de lado o tendida tiene los hombros
    casi pegados); el filtro principal contra objetos es que no se mueven."""
    def punto(n):
        p = e.get(n)
        return None if p is None or p.visibilidad < VISIBILIDAD_MIN else (p.x * ancho, p.y * alto)
    hi, hd, ci, cd = punto('hombro_i'), punto('hombro_d'), punto('cadera_i'), punto('cadera_d')
    if hi is None or hd is None or ci is None or cd is None:
        return True  # sin las cuatro esquinas del torso no se puede juzgar: lo decide la regla de la parte superior
    hombros, caderas = math.dist(hi, hd), math.dist(ci, cd)
    centro_h, centro_c = ((hi[0] + hd[0]) / 2, (hi[1] + hd[1]) / 2), ((ci[0] + cd[0]) / 2, (ci[1] + cd[1]) / 2)
    tronco = math.dist(centro_h, centro_c)
    if tronco < 1e-6:
        return False
    # De frente los hombros miden unos 0.8 del tronco; de lado o tendida, casi nada (0.02 a 0.3 en los videos).
    # Por eso solo se descarta lo exageradamente ancho.
    if hombros / tronco > 2.4:
        return False
    if caderas > hombros * 1.8 + 0.02 * ancho:  # caderas mucho más anchas que los hombros: no es un cuerpo
        return False
    rodillas = [punto(n) for n in ('rodilla_i', 'rodilla_d')]
    for cadera, rodilla in ((ci, rodillas[0]), (cd, rodillas[1])):
        if rodilla is not None and not (0.08 <= math.dist(cadera, rodilla) / tronco <= 2.2):
            return False
    return True


def parte_superior_creible(e: Esqueleto, ancho: float = 1.0, alto: float = 1.0) -> bool:
    """Una persona de la que solo se ve la parte de arriba debe tener proporciones humanas: hombros bien separados,
    la nariz entre ellos y a una distancia razonable. Descarta manchas, sombras y objetos que el modelo confunde."""
    def punto(n):
        p = e.get(n)
        return None if p is None or p.visibilidad < PARCIAL_CONFIANZA_MIN else (p.x * ancho, p.y * alto)
    hi, hd, nariz = punto('hombro_i'), punto('hombro_d'), punto('nariz')
    if hi is None or hd is None or nariz is None:
        return False
    w = math.dist(hi, hd)
    if w < PARCIAL_ANCHO_MIN * ancho:
        return False
    medio = ((hi[0] + hd[0]) / 2, (hi[1] + hd[1]) / 2)
    d = math.dist(nariz, medio)
    if d <= 0 or not (HOMBROS_SOBRE_CUELLO[0] <= w / d <= HOMBROS_SOBRE_CUELLO[1]):
        return False
    ux, uy = (hd[0] - hi[0]) / w, (hd[1] - hi[1]) / w  # a lo largo de la línea de los hombros
    lateral = ((nariz[0] - medio[0]) * ux + (nariz[1] - medio[1]) * uy) / (w / 2)
    return abs(lateral) <= 1.0  # la nariz queda entre los dos hombros


def solo_parte_superior(esqueleto: Esqueleto | None) -> bool:
    """Se ven los dos hombros pero no las caderas (selfie en la mano, persona cortada por el borde o tapada)."""
    if not esqueleto:
        return False
    def claro(n):
        return n in esqueleto and esqueleto[n].visibilidad >= VISIBILIDAD_MIN
    return claro('hombro_i') and claro('hombro_d') and not (claro('cadera_i') or claro('cadera_d'))


def _confianza_torso(esqueleto: Esqueleto) -> float:
    """Qué tan seguro está el modelo de que hay una persona: con el cuerpo completo cuenta el torso entero;
    si solo se ve la parte de arriba, el menor de los dos hombros."""
    hombros = [esqueleto[n].visibilidad for n in ('hombro_i', 'hombro_d') if n in esqueleto]
    caderas = [esqueleto[n].visibilidad for n in ('cadera_i', 'cadera_d') if n in esqueleto]
    if not hombros:
        return 0.0
    if caderas and sum(caderas) / len(caderas) >= VISIBILIDAD_MIN:
        return (sum(hombros) + sum(caderas)) / (len(hombros) + len(caderas))
    return min(hombros) if len(hombros) == 2 else 0.0


def _confianza(esqueleto: Esqueleto) -> float:
    return sum(p.visibilidad for p in esqueleto.values()) / max(len(esqueleto), 1)


def _suavizar_puntos(anterior: Esqueleto | None, nuevo: Esqueleto) -> Esqueleto:
    """Mezcla el esqueleto nuevo con el anterior para quitar el temblor de los puntos."""
    if anterior is None:
        return nuevo
    a = SUAVIZADO_PUNTOS
    salida = {}
    for nombre, p in nuevo.items():
        q = anterior.get(nombre)
        if q is not None and q.visibilidad >= VISIBILIDAD_MIN and p.visibilidad >= VISIBILIDAD_MIN:
            salida[nombre] = Punto(a * p.x + (1 - a) * q.x, a * p.y + (1 - a) * q.y, p.visibilidad)
        else:
            salida[nombre] = p
    return salida


def sin_duplicados(esqueletos: list[Esqueleto], distancia: float = DUPLICADO_DIST, ancho: float = 1.0, alto: float = 1.0) -> list[Esqueleto]:
    """Quita los esqueletos repetidos de una misma persona (el modelo, o dos recortes, la ven dos veces).

    De cada grupo se queda con el más confiable. Ignora los que no tienen torso visible.
    """
    validos = [e for e in esqueletos
               if _centro_normalizado(e) is not None and _confianza_torso(e) >= TORSO_CONFIANZA_MIN
               and (parte_superior_creible(e, ancho, alto) if solo_parte_superior(e) else cuerpo_creible(e, ancho, alto))]
    elegidos: list[Esqueleto] = []
    for e in sorted(validos, key=_confianza, reverse=True):
        c = _centro_normalizado(e)
        if all(math.dist(c, _centro_normalizado(o)) >= distancia for o in elegidos):
            elegidos.append(e)
    return elegidos


@dataclass
class Persona:
    id: int
    detector: DetectorCaidas = field(default_factory=DetectorCaidas)
    centro: tuple[float, float] | None = None
    visto: float = 0.0
    esqueleto: Esqueleto | None = None
    resultado: Resultado | None = None
    detectada: bool = False   # se vio en el último cuadro
    vistas: int = 0           # en cuántos cuadros se ha visto; con pocos, todavía puede ser un fantasma
    primera_vez: float = 0.0
    ultimo_movimiento: float | None = None  # última vez que la imagen cambió dentro de su cuerpo; None = no se mide
    mide_movimiento: bool = False

    def estatica(self, t: float) -> bool:
        """Sin ningún movimiento en la imagen desde hace ESTATICA_S: no es una persona viva (o duerme quieta)."""
        if not self.mide_movimiento:
            return False  # sin datos de imagen (pruebas con esqueletos sueltos): se supone que se mueve
        desde = self.ultimo_movimiento if self.ultimo_movimiento is not None else self.primera_vez
        return t - desde > ESTATICA_S


class SeguidorPersonas:
    """Sigue a varias personas a la vez y lleva un detector de caídas por cada una."""

    def __init__(self):
        self._personas: dict[int, Persona] = {}
        self._siguiente = 1

    @property
    def personas(self) -> list[Persona]:
        """Las personas confirmadas (vistas en varios cuadros), por número."""
        confirmadas = [p for p in self._personas.values() if p.vistas >= CONFIRMAR_PERSONA]
        return sorted(confirmadas, key=lambda p: p.id)

    @property
    def visibles(self) -> list[Persona]:
        """Las personas que se ven y se mueven. Se excluyen las que nunca se han movido (pósteres, sillas, sombras),
        salvo las que están en una posible caída o caída: esas siempre se muestran."""
        return [p for p in self.personas if p.detector.estado != 'normal' or not p.estatica(p.visto)]

    def registrar_movimiento(self, persona_id: int, t: float, se_mueve: bool):
        persona = self._personas.get(persona_id)
        if persona is None:
            return
        persona.mide_movimiento = True
        if se_mueve:
            persona.ultimo_movimiento = t

    def reiniciar(self):
        self._personas.clear()

    def actualizar(self, t: float, esqueletos: list[Esqueleto], ancho: float, alto: float) -> list[Persona]:
        detecciones = sin_duplicados(esqueletos, ancho=ancho, alto=alto)
        asignadas = self._emparejar(detecciones, t)
        usadas = set(asignadas.values())
        for i in range(len(detecciones)):
            if i not in usadas:  # persona nueva
                persona = Persona(id=self._siguiente, primera_vez=t)
                self._siguiente += 1
                self._personas[persona.id] = persona
                asignadas[persona.id] = i

        for persona in list(self._personas.values()):
            i = asignadas.get(persona.id)
            persona.detectada = i is not None
            if i is not None:
                persona.vistas += 1
                persona.esqueleto = _suavizar_puntos(persona.esqueleto, detecciones[i])
                persona.centro = _centro_normalizado(persona.esqueleto)
                persona.visto = t
            # Una caída de verdad mueve la imagen: si la imagen no se movió durante la posible caída, es un objeto
            # (un póster o una silla que el modelo ve "caerse" por un parpadeo) y no se confirma.
            confirmable = True
            if persona.mide_movimiento and persona.detector.estado == 'verificando':
                confirmable = persona.ultimo_movimiento is not None and persona.ultimo_movimiento >= persona.detector.sospecha - 1.0
            persona.resultado = persona.detector.actualizar(
                t, persona.esqueleto if persona.detectada else None, ancho, alto, confirmable=confirmable)
            limite = OLVIDAR_CAIDA_S if persona.detector.estado != 'normal' else OLVIDAR_S
            if persona.vistas < CONFIRMAR_PERSONA:
                limite = 0.5  # un fantasma que no se repite se descarta pronto
            if not persona.detectada and t - persona.visto > limite:
                del self._personas[persona.id]
        return self.personas

    def _emparejar(self, detecciones: list[Esqueleto], t: float = 0.0) -> dict[int, int]:
        """Une cada persona conocida con la detección más cercana a donde estaba (de menor a mayor distancia)."""
        pares = []
        for persona in self._personas.values():
            if persona.centro is None:
                continue
            # Un cuadro cada 0.2 s o menos: radio normal. Si pasó más tiempo (cuadros lentos o la perdió un instante), crece.
            radio = min(DISTANCIA_TOPE, DISTANCIA_MAX * max(1.0, (t - persona.visto) / 0.2))
            for i, esq in enumerate(detecciones):
                d = math.dist(persona.centro, _centro_normalizado(esq))
                if d <= radio:
                    pares.append((d, persona.id, i))
        asignadas: dict[int, int] = {}
        usadas: set[int] = set()
        for _, pid, i in sorted(pares):
            if pid not in asignadas and i not in usadas:
                asignadas[pid] = i
                usadas.add(i)
        return asignadas


def peor_estado(personas: list[Persona]) -> str:
    """El estado más grave entre todas las personas: caida > verificando > normal."""
    estados = {p.resultado.estado for p in personas if p.resultado}
    return 'caida' if 'caida' in estados else 'verificando' if 'verificando' in estados else 'normal'
