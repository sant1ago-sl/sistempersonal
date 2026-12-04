"""Prueba de enderezar() con una imagen de verdad. Necesita OpenCV: se corre con el Python del entorno de la cámara.
  %USERPROFILE%\develop\camara-venv\Scripts\python.exe -m unittest test_imagen
"""
import unittest

import numpy as np

from esqueleto import enderezar


def imagen():
    """4 de ancho por 2 de alto; el píxel de arriba a la izquierda es blanco y los demás negros."""
    im = np.zeros((2, 4, 3), np.uint8)
    im[0, 0] = 255
    return im


def blanco(im):
    ys, xs = np.where(im[:, :, 0] == 255)
    return (int(ys[0]), int(xs[0]))  # fila, columna


class EnderezarTest(unittest.TestCase):
    def test_sin_girar(self):
        self.assertEqual(enderezar(imagen()).shape[:2], (2, 4))
        self.assertEqual(blanco(enderezar(imagen())), (0, 0))

    def test_90_grados_deja_el_cuadro_vertical_y_lleva_la_esquina_arriba_a_la_derecha(self):
        im = enderezar(imagen(), 90)
        self.assertEqual(im.shape[:2], (4, 2))
        self.assertEqual(blanco(im), (0, 1))

    def test_180_y_270(self):
        self.assertEqual(blanco(enderezar(imagen(), 180)), (1, 3))
        im = enderezar(imagen(), 270)
        self.assertEqual(im.shape[:2], (4, 2))
        self.assertEqual(blanco(im), (3, 0))

    def test_espejo_se_aplica_despues_del_giro(self):
        self.assertEqual(blanco(enderezar(imagen(), 0, espejo=True)), (0, 3))
        self.assertEqual(blanco(enderezar(imagen(), 90, espejo=True)), (0, 0))


if __name__ == "__main__":
    unittest.main()
