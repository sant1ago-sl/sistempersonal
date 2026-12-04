import 'package:flutter_test/flutter_test.dart';
import 'package:sistempersonal_app/caida.dart';

// Cuerpo con el tronco a [grados] de la vertical: hombros arriba, caderas a 100 px de distancia.
Map<String, PuntoCuerpo> cuerpo(double grados) {
  final rad = grados * 3.141592653589793 / 180;
  final dx = 100 * _sen(rad), dy = 100 * _cos(rad);
  PuntoCuerpo p(double x, double y) => PuntoCuerpo(x, y, 0.9);
  return {
    'hombro_i': p(200, 100), 'hombro_d': p(240, 100),
    'cadera_i': p(200 + dx, 100 + dy), 'cadera_d': p(240 + dx, 100 + dy),
  };
}

double _sen(double r) => r - r * r * r / 6 + r * r * r * r * r / 120 - r * r * r * r * r * r * r / 5040;
double _cos(double r) => 1 - r * r / 2 + r * r * r * r / 24 - r * r * r * r * r * r / 720;

ResultadoCaida correr(DetectorCaida d, double desde, double hasta, Map<String, PuntoCuerpo>? p, {double paso = 0.1}) {
  late ResultadoCaida r;
  for (var t = desde; t <= hasta + 1e-9; t += paso) {
    r = d.actualizar(t, p);
  }
  return r;
}

void main() {
  test('de pie no es caída', () {
    final d = DetectorCaida();
    final r = correr(d, 0, 10, cuerpo(5));
    expect(r.estado, 'normal');
    expect(r.postura, 'de_pie');
  });

  test('quedar acostado: primero verifica y luego confirma la caída', () {
    final d = DetectorCaida();
    correr(d, 0, 3, cuerpo(5));
    expect(correr(d, 3.1, 4.5, cuerpo(80)).estado, 'verificando');
    final r = correr(d, 4.6, 6, cuerpo(80));
    expect(r.estado, 'caida');
    expect(r.postura, 'acostado');
  });

  test('un tropiezo corto (menos de 1 s tendido) no avisa', () {
    final d = DetectorCaida();
    correr(d, 0, 3, cuerpo(5));
    correr(d, 3.1, 3.7, cuerpo(80));
    expect(correr(d, 3.8, 8, cuerpo(5)).estado, 'normal');
  });

  test('al ponerse de pie se acaba la caída', () {
    final d = DetectorCaida();
    correr(d, 0, 2, cuerpo(5));
    expect(correr(d, 2.1, 6, cuerpo(85)).estado, 'caida');
    expect(correr(d, 6.1, 8, cuerpo(5)).estado, 'normal');
  });

  test('si la persona cae y deja de verse, la caída se confirma igual', () {
    final d = DetectorCaida();
    correr(d, 0, 2, cuerpo(5));
    correr(d, 2.1, 3.3, cuerpo(80));
    expect(correr(d, 3.4, 5, null).estado, 'caida');
  });

  test('sin nadie en el cuadro no hay caída', () {
    final d = DetectorCaida();
    final r = correr(d, 0, 10, null);
    expect(r.estado, 'normal');
    expect(r.postura, 'sin_persona');
  });

  test('con poca confianza en los puntos no se mide', () {
    final d = DetectorCaida();
    final flojo = {for (final e in cuerpo(85).entries) e.key: PuntoCuerpo(e.value.x, e.value.y, 0.2)};
    expect(correr(d, 0, 6, flojo).estado, 'normal');
  });

  test('funciona a 2 cuadros por segundo', () {
    final d = DetectorCaida();
    correr(d, 0, 3, cuerpo(5), paso: 0.5);
    expect(correr(d, 3.5, 7, cuerpo(80), paso: 0.5).estado, 'caida');
  });
}
