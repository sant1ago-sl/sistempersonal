"""Pruebas de la lógica de postura y caídas con esqueletos sintéticos (sin cámara ni modelos).
Ejecutar:  python -m unittest test_postura -v
"""
import math
import unittest

from postura import DetectorCaidas, Punto, SeguidorPersonas, clasificar, cuerpo_creible, medir, peor_estado, umbral_inclinado

ANCHO, ALTO = 640, 480
FPS = 30
TRONCO, MUSLO, PIERNA = 100, 85, 85  # largos en píxeles


def cuerpo(angulo=0.0, cadera=(320.0, 264.0), sentado=False, piernas=True, visibilidad=1.0):
    """Esqueleto de una persona de 'angulo' grados respecto a la vertical (0 = erguida, 90 = tendida)."""
    r = math.radians(angulo)
    arriba, abajo = (math.sin(r), -math.cos(r)), (-math.sin(r), math.cos(r))
    cx, cy = cadera
    hombro = (cx + TRONCO * arriba[0], cy + TRONCO * arriba[1])
    if sentado:
        rodilla = (cx + MUSLO, cy)
        tobillo = (rodilla[0], rodilla[1] + PIERNA)
    else:
        rodilla = (cx + MUSLO * abajo[0], cy + MUSLO * abajo[1])
        tobillo = (cx + (MUSLO + PIERNA) * abajo[0], cy + (MUSLO + PIERNA) * abajo[1])
    lado = (math.cos(r), math.sin(r))  # perpendicular al tronco: de ahí salen los dos hombros
    puntos = {
        'nariz': (hombro[0] + 40 * arriba[0], hombro[1] + 40 * arriba[1]),
        'hombro_i': (hombro[0] - 30 * lado[0], hombro[1] - 30 * lado[1]),
        'hombro_d': (hombro[0] + 30 * lado[0], hombro[1] + 30 * lado[1]),
        'cadera_i': (cadera[0] - 20 * lado[0], cadera[1] - 20 * lado[1]),
        'cadera_d': (cadera[0] + 20 * lado[0], cadera[1] + 20 * lado[1]),
    }
    if piernas:
        puntos.update(rodilla_i=rodilla, rodilla_d=rodilla, tobillo_i=tobillo, tobillo_d=tobillo)
    return {n: Punto(x / ANCHO, y / ALTO, visibilidad) for n, (x, y) in puntos.items()}


def suave(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


class Escena:
    """Arma una película cuadro a cuadro: cada tramo es una función del tiempo del tramo."""

    def __init__(self):
        self.cuadros = []

    def tramo(self, segundos, esqueleto):
        for i in range(round(segundos * FPS)):
            t = i / FPS
            self.cuadros.append(esqueleto(t) if callable(esqueleto) else esqueleto)
        return self

    def correr(self):
        detector, salida = DetectorCaidas(), []
        for i, esq in enumerate(self.cuadros):
            salida.append((i / FPS, detector.actualizar(i / FPS, esq, ANCHO, ALTO)))
        return salida


def caida(duracion=0.6, y_final=420.0, angulo_final=85.0):
    return lambda t: cuerpo(angulo_final * suave(t / duracion), (320, 264 + (y_final - 264) * suave(t / duracion)))


TENDIDA = cuerpo(85, (320, 420))
DE_PIE = cuerpo()


def eventos(salida):
    return [(round(t, 2), r.evento) for t, r in salida if r.evento]


def estados(salida):
    return {r.estado for _, r in salida}


class PosturaTest(unittest.TestCase):
    def postura(self, esqueleto):
        return clasificar(medir(esqueleto, ANCHO, ALTO))

    def test_posturas_basicas(self):
        self.assertEqual(self.postura(DE_PIE), 'de_pie')
        self.assertEqual(self.postura(cuerpo(sentado=True)), 'sentado')
        self.assertEqual(self.postura(TENDIDA), 'acostado')
        self.assertEqual(self.postura(cuerpo(45)), 'inclinado')

    def test_sin_piernas_a_la_vista(self):
        self.assertEqual(self.postura(cuerpo(piernas=False)), 'erguido')

    def test_sin_tobillos_usa_el_muslo(self):
        parcial = cuerpo()
        for n in ('tobillo_i', 'tobillo_d'):
            del parcial[n]
        self.assertEqual(self.postura(parcial), 'de_pie')
        sentado = cuerpo(sentado=True)
        for n in ('tobillo_i', 'tobillo_d'):
            del sentado[n]
        self.assertEqual(self.postura(sentado), 'sentado')

    def test_no_depende_de_la_distancia_a_la_camara(self):
        # La misma postura se ve igual si la persona está lejos (más chica en la imagen).
        lejos = {n: Punto(320 / ANCHO + (p.x - 320 / ANCHO) * 0.4, 264 / ALTO + (p.y - 264 / ALTO) * 0.4)
                 for n, p in cuerpo(sentado=True).items()}
        self.assertEqual(self.postura(lejos), 'sentado')

    def test_sin_persona_o_puntos_dudosos(self):
        self.assertEqual(self.postura(None), 'sin_persona')
        self.assertEqual(self.postura({}), 'sin_persona')
        self.assertEqual(self.postura(cuerpo(visibilidad=0.2)), 'sin_persona')


class SuavizadoTest(unittest.TestCase):
    def test_un_cuadro_suelto_no_hace_parpadear_la_postura(self):
        # Al caminar, la pierna se dobla un instante y parecería "sentado": no debe cambiar la postura mostrada.
        detector, mostradas = DetectorCaidas(), []
        for i in range(90):
            esq = cuerpo(sentado=True) if i in (30, 55) else DE_PIE
            mostradas.append(detector.actualizar(i / FPS, esq, ANCHO, ALTO).postura)
        self.assertEqual(set(mostradas[5:]), {'de_pie'})

    def test_un_cambio_real_si_se_muestra(self):
        detector, mostradas = DetectorCaidas(), []
        for i in range(120):
            esq = DE_PIE if i < 60 else cuerpo(sentado=True)
            mostradas.append(detector.actualizar(i / FPS, esq, ANCHO, ALTO).postura)
        self.assertEqual(mostradas[50], 'de_pie')
        self.assertEqual(mostradas[-1], 'sentado')


class CaidasTest(unittest.TestCase):
    def test_caida_brusca_se_confirma_una_sola_vez(self):
        salida = Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(5, TENDIDA).correr()
        avisos = eventos(salida)
        self.assertEqual([e for _, e in avisos], ['caida'])
        # Se confirma unos 2 s después de empezar a caer, no antes.
        self.assertGreaterEqual(avisos[0][0], 2.0 + 2.0)
        self.assertLessEqual(avisos[0][0], 2.0 + 0.6 + 2.5)
        self.assertEqual(salida[-1][1].estado, 'caida')

    def test_caida_donde_el_modelo_pierde_a_la_persona(self):
        # Pasa en los videos reales: ya tendida en el suelo, el modelo deja de verla.
        salida = Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(0.3, TENDIDA).tramo(5, None).correr()
        self.assertEqual([e for _, e in eventos(salida)], ['caida'])

    def test_un_cuerpo_fantasma_de_pie_un_instante_no_cancela_la_caida(self):
        # Pasa en un video real: tras caer, el modelo "ve" un momento a alguien de pie donde estaba la persona.
        salida = (Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(0.4, None).tramo(0.4, DE_PIE).tramo(5, None).correr())
        self.assertEqual([e for _, e in eventos(salida)], ['caida'])

    def test_caida_con_pocos_cuadros_por_segundo(self):
        # La cámara del celular puede dar solo 5 o 6 cuadros por segundo: la caída se debe detectar igual.
        completa = Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(5, TENDIDA)
        for paso in (3, 5, 6):
            escena = Escena()
            escena.cuadros = completa.cuadros[::paso]
            detector, avisos = DetectorCaidas(), []
            for i, esq in enumerate(escena.cuadros):
                if detector.actualizar(i * paso / FPS, esq, ANCHO, ALTO).evento:
                    avisos.append(i)
            self.assertEqual(len(avisos), 1, f'1 de cada {paso} cuadros')

    def test_caida_con_1_o_2_cuadros_por_segundo(self):
        # Con la cámara del celular (una foto cada medio segundo o cada segundo) también se detecta.
        completa = Escena().tramo(4, DE_PIE).tramo(0.6, caida()).tramo(8, TENDIDA)
        for paso in (15, 30):
            detector, avisos = DetectorCaidas(), []
            for i, esq in enumerate(completa.cuadros[::paso]):
                if detector.actualizar(i * paso / FPS, esq, ANCHO, ALTO).evento:
                    avisos.append(i)
            self.assertEqual(len(avisos), 1, f'1 de cada {paso} cuadros')

    def test_acostarse_despacio_cuenta_como_caida(self):
        # PROTOTIPO: quien queda acostado cuenta como caída, aunque se acueste despacio.
        salida = Escena().tramo(2, DE_PIE).tramo(5, caida(duracion=5)).tramo(5, TENDIDA).correr()
        self.assertIn('caida', estados(salida))

    def test_sentarse_rapido_no_es_caida(self):
        def sentarse(t):
            k = suave(t / 0.5)
            return cuerpo(0, (320, 264 + 70 * k), sentado=k > 0.5)
        salida = Escena().tramo(2, DE_PIE).tramo(0.5, sentarse).tramo(4, cuerpo(0, (320, 334), sentado=True)).correr()
        self.assertEqual(estados(salida), {'normal'})

    def test_agacharse_mucho_y_quieto_tambien_avisa(self):
        # PROTOTIPO: agacharse del todo y quedarse quieto más de 3 s (tronco a 80°) también avisa; es una limitación conocida.
        # El tronco se inclina mucho y rápido, pero la cadera no baja.
        def agacharse(t):
            return cuerpo(80 * suave(t / 0.6))
        salida = Escena().tramo(2, DE_PIE).tramo(0.6, agacharse).tramo(3, cuerpo(80)).tramo(0.6, lambda t: cuerpo(80 * (1 - suave(t / 0.6)))).correr()
        self.assertIn('caida', estados(salida))

    def test_se_levanta_enseguida_es_falsa_alarma(self):
        def levantarse(t):
            k = suave(t / 0.5)
            return cuerpo(85 * (1 - k), (320, 420 - 156 * k))
        salida = Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(0.6, TENDIDA).tramo(0.5, levantarse).tramo(3, DE_PIE).correr()
        self.assertEqual(eventos(salida), [])
        self.assertIn('verificando', estados(salida))

    def test_caida_y_recuperacion(self):
        def levantarse(t):
            k = suave(t / 1.0)
            return cuerpo(85 * (1 - k), (320, 420 - 156 * k))
        salida = Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(5, TENDIDA).tramo(1.0, levantarse).tramo(3, DE_PIE).correr()
        self.assertEqual([e for _, e in eventos(salida)], ['caida', 'recuperado'])
        self.assertEqual(salida[-1][1].estado, 'normal')

    def test_persona_que_sale_de_cuadro_no_es_caida(self):
        salida = Escena().tramo(2, DE_PIE).tramo(5, None).correr()
        self.assertEqual(estados(salida), {'normal'})

    def test_estar_acostado_desde_el_inicio_cuenta_como_caida(self):
        # PROTOTIPO: acostado = caída, sin distinguir si duerme.
        # Alguien que duerme en el sofá: nunca hubo un cambio brusco.
        salida = Escena().tramo(10, TENDIDA).correr()
        self.assertIn('caida', estados(salida))

    def test_otra_caida_despues_de_recuperarse(self):
        def levantarse(t):
            k = suave(t / 1.0)
            return cuerpo(85 * (1 - k), (320, 420 - 156 * k))
        salida = (Escena().tramo(2, DE_PIE).tramo(0.6, caida()).tramo(4, TENDIDA).tramo(1.0, levantarse).tramo(3, DE_PIE)
                  .tramo(0.6, caida()).tramo(4, TENDIDA).correr())
        self.assertEqual([e for _, e in eventos(salida)], ['caida', 'recuperado', 'caida'])


class JorobaTest(unittest.TestCase):
    """Una persona mayor no está a 90° sino a 75° o 80° del suelo: se mide contra SU postura, no contra una recta."""

    def andando(self, inclinacion, segundos=20, cadera=(320, 264)):
        return [cuerpo(inclinacion, cadera)] * round(segundos * FPS)

    def correr(self, cuadros):
        detector, salida = DetectorCaidas(), []
        for i, esq in enumerate(cuadros):
            salida.append((i / FPS, detector.actualizar(i / FPS, esq, ANCHO, ALTO)))
        return detector, salida

    def test_angulo_con_el_suelo(self):
        self.assertAlmostEqual(medir(cuerpo(0), ANCHO, ALTO).angulo, 90, places=3)
        self.assertAlmostEqual(medir(cuerpo(10), ANCHO, ALTO).angulo, 80, places=3)  # una persona mayor
        self.assertAlmostEqual(medir(cuerpo(85), ANCHO, ALTO).angulo, 5, places=3)   # tendida

    def test_aprende_su_postura_habitual_y_dice_encorvado(self):
        detector, salida = self.correr(self.andando(12))
        self.assertAlmostEqual(detector.base, 12, places=1)
        self.assertTrue(salida[-1][1].encorvado)
        self.assertEqual(salida[-1][1].postura, 'de_pie')
        recta, _ = self.correr(self.andando(2))
        self.assertFalse(recta.encorvado)

    def test_la_joroba_no_se_confunde_con_inclinarse(self):
        # Con 40° un adulto recto ya "se inclina"; un adulto encorvado de siempre (base 20°) todavía está de pie.
        self.assertEqual(clasificar(medir(cuerpo(40), ANCHO, ALTO), base=0), 'inclinado')
        self.assertEqual(clasificar(medir(cuerpo(40), ANCHO, ALTO), base=20), 'de_pie')
        self.assertEqual(umbral_inclinado(100), 50)  # por mucha joroba, acostado (55°) nunca se tolera
        self.assertEqual(clasificar(medir(cuerpo(60), ANCHO, ALTO), base=30), 'acostado')

    def test_cabeza_adelantada(self):
        recto = medir(cuerpo(0), ANCHO, ALTO)
        adelantado = cuerpo(0)
        adelantado['nariz'] = Punto(adelantado['nariz'].x + 70 / ANCHO, adelantado['nariz'].y)
        self.assertLess(recto.cabeza, 0.05)
        self.assertGreater(medir(adelantado, ANCHO, ALTO).cabeza, 0.6)
        detector = DetectorCaidas()
        for i in range(20 * FPS):
            r = detector.actualizar(i / FPS, adelantado, ANCHO, ALTO)
        self.assertTrue(r.encorvado)  # aunque el tronco esté recto, la cabeza adelantada se nota

    def test_una_persona_encorvada_que_cae_se_detecta(self):
        base = self.andando(18)
        def caer(t):
            k = suave(t / 0.6)
            return cuerpo(18 + (85 - 18) * k, (320, 264 + 156 * k))
        escena = Escena()
        escena.cuadros = base
        escena.tramo(0.6, caer).tramo(5, TENDIDA)
        salida = escena.correr()
        self.assertEqual([e for _, e in eventos(salida)], ['caida'])

    def test_encorvada_que_camina_o_se_inclina_un_poco_no_da_falsa_alarma(self):
        escena = Escena().tramo(20, cuerpo(18))
        escena.tramo(1.0, lambda t: cuerpo(18 + 22 * suave(t / 1.0)))  # se agacha a recoger algo
        escena.tramo(3, cuerpo(40)).tramo(1.0, lambda t: cuerpo(40 - 22 * suave(t / 1.0))).tramo(5, cuerpo(18))
        self.assertEqual(estados(escena.correr()), {'normal'})

    def test_acostarse_a_dormir_cuenta_como_caida(self):
        # PROTOTIPO: acostado = caída.
        escena = Escena().tramo(20, cuerpo(15)).tramo(6, caida(duracion=6)).tramo(5, TENDIDA)
        self.assertIn('caida', estados(escena.correr()))


def caer_en(x, duracion=0.6):
    """Una persona que cae sin moverse de lado (la función caida() de arriba la deja en x = 320)."""
    return lambda t: cuerpo(85 * suave(t / duracion), (x, 264 + 156 * suave(t / duracion)))


class ParteSuperiorTest(unittest.TestCase):
    """Con un selfie en la mano solo se ve cara y hombros: se cuenta a la persona, pero no se juzga si cayó."""

    def selfie(self, inclinacion=0, x=320):
        e = cuerpo(inclinacion, (x, 264))
        for n in ('cadera_i', 'cadera_d', 'rodilla_i', 'rodilla_d', 'tobillo_i', 'tobillo_d'):
            e[n] = Punto(e[n].x, e[n].y, 0.05)  # el modelo las "inventa" con muy poca confianza
        return e

    def test_se_reconoce_la_parte_superior(self):
        r = DetectorCaidas().actualizar(0, self.selfie(), ANCHO, ALTO)
        self.assertEqual(r.postura, 'parcial')
        self.assertEqual(r.estado, 'normal')

    def test_se_cuenta_como_persona_y_se_sigue(self):
        seguidor = SeguidorPersonas()
        for i in range(30):
            seguidor.actualizar(i / FPS, [self.selfie()], ANCHO, ALTO)
        self.assertEqual([(p.id, p.resultado.postura) for p in seguidor.personas], [(1, 'parcial')])

    def test_no_se_juzga_la_caida_sin_caderas(self):
        escena = [self.selfie(0)] * 60 + [self.selfie(80)] * 90
        detector, avisos = DetectorCaidas(), []
        for i, esq in enumerate(escena):
            if detector.actualizar(i / FPS, esq, ANCHO, ALTO).evento:
                avisos.append(i)
        self.assertEqual(avisos, [])

    def test_una_mancha_sin_proporciones_humanas_se_descarta(self):
        # Hombros claros pero la nariz muy lejos (una sombra grande), muy cerca, o fuera de entre los hombros.
        for nariz in ((320, 40), (320, 160), (520, 170)):
            e = self.selfie()
            hombro_y = (e['hombro_i'].y + e['hombro_d'].y) / 2
            e['nariz'] = Punto(nariz[0] / ANCHO, nariz[1] / ALTO if nariz[1] < hombro_y * ALTO else hombro_y - 0.01)
            seguidor = SeguidorPersonas()
            for i in range(30):
                seguidor.actualizar(i / FPS, [e], ANCHO, ALTO)
            self.assertEqual(seguidor.personas, [], f'nariz en {nariz}')

    def test_hombros_diminutos_se_descartan(self):
        e = self.selfie()
        e['hombro_i'] = Punto(e['hombro_i'].x + 0.04, e['hombro_i'].y)  # casi pegados: no es una persona de frente
        e['hombro_d'] = Punto(e['hombro_d'].x - 0.04, e['hombro_d'].y)
        seguidor = SeguidorPersonas()
        for i in range(30):
            seguidor.actualizar(i / FPS, [e], ANCHO, ALTO)
        self.assertEqual(seguidor.personas, [])

    def test_un_fantasma_sin_hombros_claros_se_descarta(self):
        e = self.selfie()
        e['hombro_i'] = Punto(e['hombro_i'].x, e['hombro_i'].y, 0.3)
        seguidor = SeguidorPersonas()
        for i in range(30):
            seguidor.actualizar(i / FPS, [e], ANCHO, ALTO)
        self.assertEqual(seguidor.personas, [])

    def test_con_el_cuerpo_completo_sigue_igual(self):
        r = DetectorCaidas().actualizar(0, cuerpo(0), ANCHO, ALTO)
        self.assertEqual(r.postura, 'de_pie')


class ObjetosTest(unittest.TestCase):
    """Un póster, una silla o una sombra que el modelo ve como persona no se mueve nunca en la imagen."""

    def correr(self, escena, segundos, se_mueve):
        """escena(t) -> esqueletos; se_mueve(t) -> si la imagen cambió dentro del cuerpo en ese instante."""
        seguidor, eventos_caida, visibles = SeguidorPersonas(), [], []
        for i in range(round(segundos * 10)):  # 10 cuadros por segundo
            t = i / 10
            seguidor.actualizar(t, escena(t), ANCHO, ALTO)
            for p in seguidor.personas:
                seguidor.registrar_movimiento(p.id, t, se_mueve(t))
                if p.resultado.evento == 'caida':
                    eventos_caida.append(round(t, 1))
            visibles.append((t, [p.id for p in seguidor.visibles]))
        return seguidor, eventos_caida, visibles

    def test_lo_que_nunca_se_mueve_deja_de_contarse_como_persona(self):
        _, _, visibles = self.correr(lambda t: [cuerpo(0, (320, 264))], 25, lambda t: False)
        self.assertEqual(visibles[50][1], [1])    # a los 5 s todavía puede ser alguien quieto
        self.assertEqual(visibles[-1][1], [])     # a los 25 s es un objeto

    def test_una_persona_que_se_mueve_sigue_contando(self):
        _, _, visibles = self.correr(lambda t: [cuerpo(0, (320, 264))], 25, lambda t: True)
        self.assertEqual(visibles[-1][1], [1])

    def test_un_objeto_que_parpadea_como_caida_no_da_alarma(self):
        # El modelo ve el póster de pie y, de pronto, "acostado" y se queda así: la imagen no se movió nada.
        def escena(t):
            return [cuerpo(0, (320, 264)) if t < 5 else cuerpo(85, (320, 420))]
        _, caidas, _ = self.correr(escena, 14, lambda t: False)
        self.assertEqual(caidas, [])

    def test_la_misma_caida_con_movimiento_real_si_se_confirma(self):
        def escena(t):
            return [cuerpo(0, (320, 264)) if t < 5 else caer_en(320)(t - 5) if t < 5.6 else cuerpo(85, (320, 420))]
        _, caidas, _ = self.correr(escena, 14, lambda t: 5.0 <= t <= 6.0)  # la imagen cambia mientras cae
        self.assertEqual(len(caidas), 1)

    def test_quien_llevaba_mucho_rato_quieto_y_cae_tambien_se_detecta(self):
        # 30 s sin moverse (ya "estática") y luego una caída real: no debe quedar bloqueada.
        def escena(t):
            return [cuerpo(0, (320, 264)) if t < 30 else caer_en(320)(t - 30) if t < 30.6 else cuerpo(85, (320, 420))]
        _, caidas, visibles = self.correr(escena, 40, lambda t: 30.0 <= t <= 31.0)
        self.assertEqual(len(caidas), 1)
        self.assertEqual(visibles[-1][1], [1])  # y la persona caída se sigue mostrando

    def test_proporciones_imposibles_se_descartan_pero_de_lado_o_tendida_no(self):
        ancho_exagerado = cuerpo(0)
        ancho_exagerado['hombro_i'] = Punto(0.05, ancho_exagerado['hombro_i'].y)
        ancho_exagerado['hombro_d'] = Punto(0.95, ancho_exagerado['hombro_d'].y)
        self.assertFalse(cuerpo_creible(ancho_exagerado, ANCHO, ALTO))
        self.assertTrue(cuerpo_creible(cuerpo(0), ANCHO, ALTO))
        self.assertTrue(cuerpo_creible(cuerpo(85, (320, 420)), ANCHO, ALTO))
        de_lado = cuerpo(0)
        for n in ('hombro_i', 'hombro_d', 'cadera_i', 'cadera_d'):
            de_lado[n] = Punto(320 / ANCHO, de_lado[n].y)  # hombros y caderas pegados, como visto de perfil
        self.assertTrue(cuerpo_creible(de_lado, ANCHO, ALTO))


class VariasPersonasTest(unittest.TestCase):
    """En una casa puede haber dos o tres personas: cada una se sigue sola y la que cae no confunde a las demás."""

    def correr(self, escena, segundos):
        seguidor, historia = SeguidorPersonas(), []
        for i in range(round(segundos * FPS)):
            t = i / FPS
            personas = seguidor.actualizar(t, [e for e in escena(t) if e is not None], ANCHO, ALTO)
            historia.append((t, [(p.id, p.resultado.postura, p.resultado.estado, p.resultado.evento) for p in personas]))
        return seguidor, historia

    def test_cada_persona_tiene_su_numero_y_se_conserva(self):
        escena = lambda t: [cuerpo(0, (120, 264)), cuerpo(sentado=True, cadera=(320, 330)), cuerpo(5, (520, 264))]
        seguidor, historia = self.correr(escena, 6)
        self.assertEqual([p.id for p in seguidor.personas], [1, 2, 3])
        self.assertEqual({tuple(x[0] for x in fila) for _, fila in historia[5:]}, {(1, 2, 3)})  # nunca cambian de número
        ultimas = {i: postura for i, postura, _, _ in historia[-1][1]}
        self.assertEqual(ultimas[2], 'sentado')

    def test_solo_cae_una_y_las_demas_siguen_normales(self):
        def escena(t):
            cae = caer_en(120)(t - 3) if t >= 3 else cuerpo(0, (120, 264))
            if t >= 3.6:
                cae = cuerpo(85, (120, 420))
            return [cae, cuerpo(sentado=True, cadera=(320, 330)), cuerpo(0, (520, 264))]
        seguidor, historia = self.correr(escena, 9)
        avisos = [(i, e) for _, fila in historia for i, _, _, e in fila if e]
        self.assertEqual(avisos, [(1, 'caida')])
        estados_finales = {i: estado for i, _, estado, _ in historia[-1][1]}
        self.assertEqual(estados_finales, {1: 'caida', 2: 'normal', 3: 'normal'})
        self.assertEqual(peor_estado(seguidor.personas), 'caida')

    def test_la_que_cae_y_deja_de_verse_se_mantiene_mientras_las_otras_se_siguen(self):
        # Pasa en un video real: tendida en el suelo el modelo deja de verla. No se debe perder ni mezclar con otra.
        def escena(t):
            otra = cuerpo(0, (520, 264))
            if t < 3:
                return [cuerpo(0, (120, 264)), otra]
            if t < 3.6:
                return [caer_en(120)(t - 3), otra]
            return [None, otra]
        seguidor, historia = self.correr(escena, 12)
        avisos = [(i, e) for _, fila in historia for i, _, _, e in fila if e]
        self.assertEqual(avisos, [(1, 'caida')])
        self.assertEqual({i for i, *_ in historia[-1][1]}, {1, 2})

    def test_una_persona_que_se_va_se_olvida(self):
        escena = lambda t: [cuerpo(0, (120, 264)), cuerpo(0, (520, 264)) if t < 3 else None]
        seguidor, _ = self.correr(escena, 8)
        self.assertEqual([p.id for p in seguidor.personas], [1])

    def test_un_fantasma_de_un_solo_cuadro_no_cuenta_como_persona(self):
        # Una silla o un abrigo que el modelo ve un instante como "persona": no debe aparecer.
        def escena(t):
            return [cuerpo(0, (120, 264)), cuerpo(0, (520, 264)) if abs(t - 2) < 0.02 else None]
        seguidor, historia = self.correr(escena, 5)
        self.assertEqual({tuple(x[0] for x in fila) for _, fila in historia[5:]}, {(1,)})

    def test_un_esqueleto_de_torso_dudoso_se_descarta(self):
        escena = lambda t: [cuerpo(0, (120, 264)), cuerpo(0, (520, 264), visibilidad=0.3)]
        seguidor, _ = self.correr(escena, 3)
        self.assertEqual([p.id for p in seguidor.personas], [1])

    def test_sentada_e_inclinada_hacia_delante_no_es_encorvada(self):
        detector = DetectorCaidas()
        for i in range(20 * FPS):
            r = detector.actualizar(i / FPS, cuerpo(15, (320, 330), sentado=True), ANCHO, ALTO)
        self.assertFalse(r.encorvado)  # solo se decide con la persona de pie

    def test_dos_esqueletos_casi_iguales_son_una_sola_persona(self):
        escena = lambda t: [cuerpo(0, (320, 264)), cuerpo(0, (322, 266))]
        seguidor, _ = self.correr(escena, 2)
        self.assertEqual(len(seguidor.personas), 1)

    def test_personas_que_se_cruzan_no_intercambian_numero(self):
        def escena(t):
            x1, x2 = 150 + 100 * t, 550 - 100 * t   # se acercan y se cruzan a los 2 s
            return [cuerpo(0, (x1, 264)), cuerpo(0, (x2 + 40, 264))]
        seguidor, historia = self.correr(escena, 1.5)
        for _, fila in historia[5:]:
            self.assertEqual(len(fila), 2)
        self.assertEqual({tuple(x[0] for x in fila) for _, fila in historia[5:]}, {(1, 2)})


if __name__ == '__main__':
    unittest.main()
