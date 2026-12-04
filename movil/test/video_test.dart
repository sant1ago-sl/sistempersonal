import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sistempersonal_app/video.dart';

/// Cuadro de sensor de 64x32 (apaisado), oscuro, con un bloque claro de 8x8 en la esquina de arriba a la izquierda.
CuadroYuv cuadro(int rotacion, {bool espejo = false}) {
  const ancho = 64, alto = 32;
  final y = Uint8List(ancho * alto)..fillRange(0, ancho * alto, 16);
  for (var f = 0; f < 8; f++) {
    for (var c = 0; c < 8; c++) {
      y[f * ancho + c] = 235;
    }
  }
  final uv = Uint8List((ancho ~/ 2) * (alto ~/ 2) * 2)..fillRange(0, (ancho ~/ 2) * (alto ~/ 2) * 2, 128); // gris: sin color
  return CuadroYuv(ancho: ancho, alto: alto, y: y, u: uv, v: uv, filaY: ancho, filaUv: ancho, pasoUv: 2, rotacion: rotacion, espejo: espejo);
}

int brillo(img.Image im, int x, int y) => im.getPixel(x, y).r.toInt();

void main() {
  test('rotación del cuadro según el sensor y cómo está girado el celular', () {
    expect(rotacionNecesaria(sensor: 90, celular: 0, frontal: false), 90); // trasera, vertical
    expect(rotacionNecesaria(sensor: 270, celular: 0, frontal: true), 270); // selfie, vertical
    expect(rotacionNecesaria(sensor: 90, celular: 90, frontal: false), 0); // trasera, apaisado
    expect(rotacionNecesaria(sensor: 270, celular: 90, frontal: true), 0); // selfie, apaisado
  });

  test('sin girar: mismo tamaño y el bloque claro queda arriba a la izquierda', () {
    final im = img.decodeJpg(yuvAJpeg(cuadro(0)))!;
    expect([im.width, im.height], [64, 32]);
    expect(brillo(im, 3, 3), greaterThan(180));
    expect(brillo(im, 60, 28), lessThan(60));
  });

  test('girado 90°: queda vertical y el bloque claro pasa arriba a la derecha', () {
    final im = img.decodeJpg(yuvAJpeg(cuadro(90)))!;
    expect([im.width, im.height], [32, 64]);
    expect(brillo(im, 28, 3), greaterThan(180));
    expect(brillo(im, 3, 3), lessThan(60));
  });

  test('girado 270°: el bloque claro pasa abajo a la izquierda', () {
    final im = img.decodeJpg(yuvAJpeg(cuadro(270)))!;
    expect([im.width, im.height], [32, 64]);
    expect(brillo(im, 3, 60), greaterThan(180));
    expect(brillo(im, 28, 3), lessThan(60));
  });

  test('girado 180°: el bloque claro pasa abajo a la derecha', () {
    final im = img.decodeJpg(yuvAJpeg(cuadro(180)))!;
    expect(brillo(im, 60, 28), greaterThan(180));
    expect(brillo(im, 3, 3), lessThan(60));
  });

  test('en espejo (selfie): el bloque claro pasa de la izquierda a la derecha', () {
    final im = img.decodeJpg(yuvAJpeg(cuadro(0, espejo: true)))!;
    expect(brillo(im, 60, 3), greaterThan(180));
    expect(brillo(im, 3, 3), lessThan(60));
  });

  test('el hilo permanente convierte varios cuadros seguidos', () async {
    final hilo = await ConvertidorJpeg.iniciar();
    for (var i = 0; i < 3; i++) {
      final im = img.decodeJpg(await hilo.convertir(cuadro(90)))!;
      expect([im.width, im.height], [32, 64]);
    }
    hilo.cerrar();
  });

  test('se reduce al ancho pedido sin deformar', () {
    final grande = CuadroYuv(
      ancho: 1280, alto: 720, y: Uint8List(1280 * 720), u: Uint8List(640 * 360 * 2), v: Uint8List(640 * 360 * 2),
      filaY: 1280, filaUv: 1280, pasoUv: 2, rotacion: 90,
    );
    final im = img.decodeJpg(yuvAJpeg(grande))!;
    expect(im.width, 400);
    expect(im.height, (1280 * 400 / 720).round()); // 711: la misma forma que el cuadro girado (720x1280)
  });
}
