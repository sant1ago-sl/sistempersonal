// Convierte un cuadro de video de la cámara del celular (YUV) en una imagen JPEG derecha, lista para enviar al sistema.
// Se hace en otro hilo (compute) para no trabar la pantalla.
import 'dart:async';
import 'dart:isolate';
import 'dart:typed_data';
import 'package:image/image.dart' as img;

/// Lo que se le pasa al otro hilo: solo números y bytes.
class CuadroYuv {
  const CuadroYuv({
    required this.ancho,
    required this.alto,
    required this.y,
    required this.u,
    required this.v,
    required this.filaY,
    required this.filaUv,
    required this.pasoUv,
    required this.rotacion,
    this.espejo = false,
    this.anchoSalida = 400,
    this.calidad = 72,
  });

  final int ancho; // del cuadro tal como sale del sensor (casi siempre apaisado)
  final int alto;
  final Uint8List y, u, v;
  final int filaY; // bytes por fila del plano Y
  final int filaUv; // bytes por fila de los planos U y V
  final int pasoUv; // bytes entre dos valores seguidos de U (o V): 2 si vienen entrelazados
  final bool espejo; // como un espejo, igual que la vista previa de la cámara selfie
  final int rotacion; // grados, en sentido de las agujas del reloj, para dejar la imagen derecha: 0, 90, 180 o 270
  final int anchoSalida; // ancho de la imagen que se envía (el alto sale de la forma del cuadro)
  final int calidad;
}

int _acotar(int v) => v < 0 ? 0 : (v > 255 ? 255 : v);

/// Grados que hay que girar el cuadro del sensor para verlo derecho.
/// [sensor]: orientación del sensor (90 en la trasera, 270 en la selfie); [celular]: giro del celular (0 = vertical).
int rotacionNecesaria({required int sensor, required int celular, required bool frontal}) =>
    frontal ? (sensor + celular) % 360 : (sensor - celular + 360) % 360;

/// YUV420 -> JPEG derecho y reducido. Devuelve los bytes del archivo.
Uint8List yuvAJpeg(CuadroYuv c) {
  final girado = c.rotacion == 90 || c.rotacion == 270;
  final ancho0 = girado ? c.alto : c.ancho; // medidas del cuadro ya derecho
  final alto0 = girado ? c.ancho : c.alto;
  final ancho = c.anchoSalida < ancho0 ? c.anchoSalida : ancho0;
  final alto = (alto0 * ancho / ancho0).round();
  final rgb = Uint8List(ancho * alto * 3);
  var k = 0;
  for (var j = 0; j < alto; j++) {
    for (var i = 0; i < ancho; i++) {
      // Punto del cuadro derecho (fx, fy) en [0, 1) y su punto en el cuadro del sensor.
      final fx = (c.espejo ? ancho - 1 - i : i) / ancho, fy = j / alto;
      final double sx, sy;
      switch (c.rotacion) {
        case 90:
          sx = fy;
          sy = 1 - fx;
        case 180:
          sx = 1 - fx;
          sy = 1 - fy;
        case 270:
          sx = 1 - fy;
          sy = fx;
        default:
          sx = fx;
          sy = fy;
      }
      final x = (sx * c.ancho).toInt().clamp(0, c.ancho - 1);
      final yy = (sy * c.alto).toInt().clamp(0, c.alto - 1);
      final luma = c.y[yy * c.filaY + x];
      final indiceUv = (yy >> 1) * c.filaUv + (x >> 1) * c.pasoUv;
      final cb = c.u[indiceUv] - 128;
      final cr = c.v[indiceUv] - 128;
      rgb[k++] = _acotar(luma + ((1436 * cr) >> 10));
      rgb[k++] = _acotar(luma - ((352 * cb + 731 * cr) >> 10));
      rgb[k++] = _acotar(luma + ((1815 * cb) >> 10));
    }
  }
  final imagen = img.Image.fromBytes(width: ancho, height: alto, bytes: rgb.buffer, numChannels: 3);
  return Uint8List.fromList(img.encodeJpg(imagen, quality: c.calidad));
}

/// Un hilo que se queda esperando cuadros para convertirlos. Crear un hilo nuevo por cada cuadro cuesta más que
/// convertirlo; así el envío llega a más cuadros por segundo.
class ConvertidorJpeg {
  ConvertidorJpeg._(this._isolate, this._envio, this._respuestas);

  final Isolate _isolate;
  final SendPort _envio;
  final ReceivePort _respuestas;
  Completer<Uint8List>? _pendiente;

  static Future<ConvertidorJpeg> iniciar() async {
    final recibe = ReceivePort();
    final isolate = await Isolate.spawn(_trabajar, recibe.sendPort);
    final puertos = StreamIterator<dynamic>(recibe);
    await puertos.moveNext();
    final envio = puertos.current as SendPort;
    final c = ConvertidorJpeg._(isolate, envio, recibe);
    // El resto de los mensajes son los JPEG ya hechos (o un error).
    unawaited(() async {
      while (await puertos.moveNext()) {
        final dato = puertos.current;
        final espera = c._pendiente;
        c._pendiente = null;
        if (espera == null) continue;
        if (dato is Uint8List) {
          espera.complete(dato);
        } else {
          espera.completeError(StateError('No se pudo convertir el cuadro'));
        }
      }
    }());
    return c;
  }

  /// Convierte un cuadro. Solo uno a la vez: quien llama debe esperar el resultado antes de pedir otro.
  Future<Uint8List> convertir(CuadroYuv cuadro) {
    final espera = Completer<Uint8List>();
    _pendiente = espera;
    _envio.send(cuadro);
    return espera.future;
  }

  void cerrar() {
    _isolate.kill(priority: Isolate.immediate);
    _respuestas.close();
  }
}

void _trabajar(SendPort haciaFuera) {
  final recibe = ReceivePort();
  haciaFuera.send(recibe.sendPort);
  recibe.listen((dynamic mensaje) {
    try {
      haciaFuera.send(yuvAJpeg(mensaje as CuadroYuv));
    } catch (_) {
      haciaFuera.send('error');
    }
  });
}

