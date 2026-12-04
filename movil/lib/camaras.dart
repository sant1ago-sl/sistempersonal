// Cámaras de seguridad de la familia. Dos cámaras con videos de prueba (una persona que cae) y la cámara del
// celular en vivo. No hay detección real sobre los videos: acompañan a un dato 1 (caída) o 0 del simulador.
import 'dart:async';
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_pose_detection/google_mlkit_pose_detection.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';
import 'api.dart';
import 'caida.dart';
import 'comun.dart';
import 'video.dart';

String _dos(int n) => n.toString().padLeft(2, '0');

String _marcaDeTiempo(DateTime f) =>
    '${_dos(f.day)}/${_dos(f.month)}/${f.year}  ${_dos(f.hour)}:${_dos(f.minute)}:${_dos(f.second)}';

bool _caidaDetectada(Mapa e) {
  if (e['conectada'] != true) return false;
  final sensores = lista(e['sensores']);
  final serie = sensores.isEmpty ? const <Mapa>[] : lista(sensores.first['serie']);
  final dato = serie.isEmpty ? null : serie.last['valor'];
  return e['escenario'] == 'caida' || dato == 1 || e['nivel'] == 'critica';
}

/// Marco de cámara de seguridad: fondo negro, nombre, punto REC que parpadea y fecha y hora.
class MarcoSeguridad extends StatefulWidget {
  const MarcoSeguridad({
    super.key,
    required this.nombre,
    required this.fuente,
    required this.hijo,
    this.caida = false,
    this.mensaje,
    this.relacion = 4 / 3,
  });
  final String nombre;
  final String fuente;
  final Widget hijo;
  final bool caida;
  /// Texto grande en el centro (por ejemplo, "SIN SEÑAL"); oculta la imagen.
  final String? mensaje;
  /// Ancho entre alto del marco. Las cámaras del celular son verticales: así se ve el cuerpo entero.
  final double relacion;

  @override
  State<MarcoSeguridad> createState() => _MarcoSeguridadState();
}

class _MarcoSeguridadState extends State<MarcoSeguridad> {
  Timer? reloj;
  DateTime ahora = DateTime.now();

  @override
  void initState() {
    super.initState();
    reloj = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => ahora = DateTime.now());
    });
  }

  @override
  void dispose() {
    reloj?.cancel();
    super.dispose();
  }

  Widget _rotulo(String texto, {Color fondo = const Color(0xB3050B12), double tam = 11}) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(4)),
        child: Text(texto,
            style: TextStyle(color: Colors.white, fontSize: tam, fontWeight: FontWeight.w700, letterSpacing: 0.6, fontFamily: 'monospace')),
      );

  @override
  Widget build(BuildContext context) => AspectRatio(
        aspectRatio: widget.relacion,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: Stack(fit: StackFit.expand, children: [
            const ColoredBox(color: Color(0xFF050B12)),
            if (widget.mensaje == null) widget.hijo,
            if (widget.mensaje != null)
              Center(child: Text(widget.mensaje!, style: const TextStyle(color: gris, fontWeight: FontWeight.w800, letterSpacing: 1))),
            // Viñeta suave, como el lente de una cámara de seguridad.
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(radius: 1.1, colors: [Color(0x00000000), Color(0x66000000)]),
              ),
            ),
            if (widget.caida) Container(decoration: BoxDecoration(border: Border.all(color: rojo, width: 4))),
            Positioned(left: 8, top: 8, child: _rotulo(widget.nombre)),
            Positioned(
              right: 8,
              top: 8,
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                AnimatedOpacity(
                  opacity: ahora.second.isEven ? 1 : 0.15,
                  duration: const Duration(milliseconds: 200),
                  child: const Icon(Icons.fiber_manual_record, color: rojo, size: 16),
                ),
                const SizedBox(width: 2),
                _rotulo('REC'),
              ]),
            ),
            Positioned(left: 8, bottom: 8, child: _rotulo(_marcaDeTiempo(ahora))),
            Positioned(right: 8, bottom: 8, child: _rotulo(widget.fuente, fondo: widget.caida ? rojo : const Color(0xB3050B12))),
            if (widget.caida)
              const Positioned(
                left: 0,
                right: 0,
                top: 40,
                child: Center(child: _Alerta('CAÍDA DETECTADA')),
              ),
          ]),
        ),
      );
}

class _Alerta extends StatelessWidget {
  const _Alerta(this.texto);
  final String texto;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 5),
        decoration: BoxDecoration(color: rojo, borderRadius: BorderRadius.circular(6)),
        child: Text(texto, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
      );
}

/// Video de prueba en bucle y sin sonido. Si no se puede reproducir, muestra "SIN SEÑAL".
class VideoBucle extends StatefulWidget {
  const VideoBucle({super.key, required this.url});
  final String url;
  @override
  State<VideoBucle> createState() => _VideoBucleState();
}

class _VideoBucleState extends State<VideoBucle> {
  VideoPlayerController? controlador;
  bool fallo = false;

  @override
  void initState() {
    super.initState();
    _iniciar();
  }

  @override
  void didUpdateWidget(VideoBucle anterior) {
    super.didUpdateWidget(anterior);
    if (anterior.url != widget.url) _iniciar();
  }

  Future<void> _iniciar() async {
    final nuevo = VideoPlayerController.networkUrl(Uri.parse(widget.url));
    try {
      await nuevo.initialize();
      await nuevo.setLooping(true);
      await nuevo.setVolume(0);
      await nuevo.play();
    } catch (_) {
      await nuevo.dispose();
      if (mounted) setState(() => fallo = true);
      return;
    }
    if (!mounted) {
      await nuevo.dispose();
      return;
    }
    final viejo = controlador;
    setState(() {
      controlador = nuevo;
      fallo = false;
    });
    await viejo?.dispose();
  }

  @override
  void dispose() {
    controlador?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = controlador;
    if (fallo) return const Center(child: Text('SIN SEÑAL', style: TextStyle(color: gris, fontWeight: FontWeight.w800)));
    if (c == null) return const Center(child: CircularProgressIndicator(color: gris, strokeWidth: 2));
    return FittedBox(
      fit: BoxFit.cover,
      clipBehavior: Clip.hardEdge,
      child: SizedBox(width: c.value.size.width, height: c.value.size.height, child: VideoPlayer(c)),
    );
  }
}

/// Cámara del paciente con videos de prueba. Al cambiar el escenario cambia el video.
class VisorCamaraVideo extends StatelessWidget {
  const VisorCamaraVideo({super.key, required this.api, required this.estacion});
  final Api api;
  final Mapa estacion;

  @override
  Widget build(BuildContext context) {
    final nombre = '${estacion['nombre']}';
    final numero = nombre.startsWith('Cámara 2') ? 2 : 1;
    final caida = _caidaDetectada(estacion);
    final apagado = estacion['apagado'] == true;
    final conectada = estacion['conectada'] == true;
    final base = api.base.replaceFirst(RegExp(r'/+$'), '');
    return MarcoSeguridad(
      nombre: 'CAM ${numero.toString().padLeft(2, '0')} · ${nombre.split(' · ').last.toUpperCase()}',
      fuente: caida ? 'CAÍDA DETECTADA' : 'GRABACIÓN DE PRUEBA',
      caida: caida && conectada,
      mensaje: apagado ? 'EQUIPO APAGADO' : (conectada ? null : 'SIN SEÑAL'),
      hijo: VideoBucle(url: '$base/videos/cam$numero-${caida ? 'caida' : 'normal'}.mp4'),
    );
  }
}

const _posturas = {
  'de_pie': 'de pie',
  'sentado': 'sentado',
  'acostado': 'acostado',
  'inclinado': 'inclinado',
  'erguido': 'erguido',
  'parcial': 'solo se ve la parte de arriba: aléjate o apoya el celular para ver el cuerpo entero',
  'sin_persona': 'no se ve a nadie',
};

/// Lo que transmite la cámara del celular (la página /transmitir), con el esqueleto si el análisis está activo.
class VisorEnVivo extends StatefulWidget {
  const VisorEnVivo({super.key, required this.api});
  final Api api;
  @override
  State<VisorEnVivo> createState() => _VisorEnVivoState();
}

class _VisorEnVivoState extends State<VisorEnVivo> {
  Timer? reloj;
  Uint8List? cuadro;
  DateTime ultimo = DateTime.fromMillisecondsSinceEpoch(0);
  String? postura;
  String? estado;
  int personas = 1;
  int rotacion = 0; // el cuadro sin analizar llega tal como sale del sensor
  bool espejo = false;
  bool pidiendo = false;

  @override
  void initState() {
    super.initState();
    reloj = Timer.periodic(const Duration(milliseconds: 300), (_) => _pedir());
  }

  @override
  void dispose() {
    reloj?.cancel();
    super.dispose();
  }

  Future<void> _pedir() async {
    if (pidiendo) return;
    pidiendo = true;
    try {
      final r = await widget.api.imagen('camara-en-vivo');
      if (!mounted) return;
      setState(() {
        if (r != null) {
          cuadro = r.bytes;
          ultimo = DateTime.now();
          final analizada = r.cabeceras['x-analisis'] == 'si';
          postura = analizada ? r.cabeceras['x-postura'] : null;
          estado = analizada ? r.cabeceras['x-estado'] : null;
          personas = int.tryParse(r.cabeceras['x-personas'] ?? '') ?? 1;
          rotacion = int.tryParse(r.cabeceras['x-rotacion'] ?? '') ?? 0;
          espejo = r.cabeceras['x-espejo'] == '1';
        } else if (DateTime.now().difference(ultimo).inSeconds > 3) {
          cuadro = null;
        }
      });
    } on ErrorApi {
      // Un cuadro perdido no importa: llega el siguiente.
    } finally {
      pidiendo = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final viva = cuadro != null && DateTime.now().difference(ultimo).inSeconds <= 3;
    final caida = viva && estado == 'caida';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      MarcoSeguridad(
        nombre: 'CELULAR',
        fuente: viva ? (postura != null ? 'EN VIVO · ESQUELETO' : 'EN VIVO') : 'SIN SEÑAL',
        caida: caida,
        mensaje: viva ? null : 'SIN SEÑAL',
        hijo: cuadro == null
            ? const SizedBox.shrink()
            : Transform.flip(
                flipX: espejo,
                child: RotatedBox(quarterTurns: rotacion ~/ 90, child: Image.memory(cuadro!, fit: BoxFit.contain, gaplessPlayback: true)),
              ),
      ),
      Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Text(
          viva
              ? (postura != null
                  ? '$personas persona${personas == 1 ? '' : 's'} en cuadro · ${_posturas[postura] ?? postura}${caida ? ' · CAÍDA' : ''}'
                  : 'Sin análisis de postura (se activa con camara/analizar.py).')
              : 'Nadie está transmitiendo. Abre /transmitir en un celular, o usa la cámara de este celular.',
          style: const TextStyle(color: tenue, fontSize: 12),
        ),
      ),
    ]);
  }
}

/// Un esqueleto que mandó el análisis: puntos del cuerpo en coordenadas de 0 a 1 del cuadro enviado.
class _PersonaPuntos {
  _PersonaPuntos(this.id, this.estado, this.postura, this.angulo, this.encorvado, this.puntos);
  final int id;
  final String estado;
  final String postura;
  final int? angulo;
  final bool encorvado;
  final Map<String, Offset> puntos;
}

class _DatosPuntos {
  _DatosPuntos(this.estado, this.personas);
  final String estado;
  final List<_PersonaPuntos> personas;
}

const _huesos = [
  ('hombro_i', 'hombro_d'), ('cadera_i', 'cadera_d'), ('hombro_i', 'cadera_i'), ('hombro_d', 'cadera_d'),
  ('cadera_i', 'rodilla_i'), ('rodilla_i', 'tobillo_i'), ('cadera_d', 'rodilla_d'), ('rodilla_d', 'tobillo_d'),
  ('hombro_i', 'codo_i'), ('codo_i', 'muneca_i'), ('hombro_d', 'codo_d'), ('codo_d', 'muneca_d'),
  ('oreja_i', 'ojo_i'), ('ojo_i', 'nariz'), ('nariz', 'ojo_d'), ('ojo_d', 'oreja_d'),
];

/// Dibuja el esqueleto sobre el video. Los puntos se acercan poco a poco a lo último que dijo el análisis, 60 veces
/// por segundo: así el movimiento se ve continuo aunque el análisis llegue unas pocas veces por segundo.
class _EsqueletosEnVivo extends StatefulWidget {
  const _EsqueletosEnVivo({required this.datos});
  final ValueListenable<_DatosPuntos?> datos;
  @override
  State<_EsqueletosEnVivo> createState() => _EsqueletosEnVivoState();
}

class _EsqueletosEnVivoState extends State<_EsqueletosEnVivo> with SingleTickerProviderStateMixin {
  late final Ticker reloj = createTicker(_paso)..start();
  final Map<int, Map<String, Offset>> mostrados = {};
  List<_PersonaPuntos> objetivo = const [];
  int cuadro = 0;

  @override
  void initState() {
    super.initState();
    widget.datos.addListener(_nuevoAnalisis);
  }

  @override
  void dispose() {
    widget.datos.removeListener(_nuevoAnalisis);
    reloj.dispose();
    super.dispose();
  }

  void _nuevoAnalisis() => objetivo = widget.datos.value?.personas ?? const [];

  void _paso(Duration _) {
    mostrados.removeWhere((id, _) => !objetivo.any((p) => p.id == id));
    for (final p in objetivo) {
      final actual = mostrados.putIfAbsent(p.id, () => {...p.puntos});
      actual.removeWhere((nombre, _) => !p.puntos.containsKey(nombre));
      p.puntos.forEach((nombre, meta) {
        final punto = actual[nombre];
        actual[nombre] = punto == null ? meta : Offset.lerp(punto, meta, 0.35)!;
      });
    }
    setState(() => cuadro++);
  }

  @override
  Widget build(BuildContext context) => CustomPaint(painter: _PintorEsqueletos(objetivo, mostrados, cuadro), size: Size.infinite);
}

class _PintorEsqueletos extends CustomPainter {
  _PintorEsqueletos(this.personas, this.mostrados, this.cuadro);
  final List<_PersonaPuntos> personas;
  final Map<int, Map<String, Offset>> mostrados;
  final int cuadro;

  @override
  void paint(Canvas canvas, Size t) {
    for (final p in personas) {
      final puntos = mostrados[p.id];
      if (puntos == null || puntos.isEmpty) continue;
      final color = switch (p.estado) { 'caida' => rojo, 'verificando' => ambar, _ => const Color(0xFF50C83C) };
      Offset px(String n) => Offset(puntos[n]!.dx * t.width, puntos[n]!.dy * t.height);
      final linea = Paint()
        ..color = color
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round;
      for (final (a, b) in _huesos) {
        if (puntos.containsKey(a) && puntos.containsKey(b)) canvas.drawLine(px(a), px(b), linea);
      }
      for (final n in puntos.keys) {
        canvas.drawCircle(px(n), 6, Paint()..color = Colors.white);
        canvas.drawCircle(px(n), 6, Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 2.5);
      }
      final ancla = puntos.containsKey('nariz') ? px('nariz') : px(puntos.keys.first);
      final estado = p.estado == 'caida' ? 'CAÍDA' : (p.estado == 'verificando' ? 'POSIBLE CAÍDA' : (_posturas[p.postura] ?? p.postura).toUpperCase());
      final texto = 'P${p.id} $estado${p.angulo != null ? ' ${p.angulo}°' : ''}${p.encorvado && p.estado == 'normal' ? ' · ENCORVADO' : ''}';
      final tp = TextPainter(
        text: TextSpan(text: texto, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700, fontFamily: 'monospace')),
        textDirection: TextDirection.ltr,
      )..layout();
      final x = (ancla.dx - tp.width / 2).clamp(4.0, (t.width - tp.width - 4).clamp(4.0, double.infinity));
      final y = (ancla.dy - 34).clamp(40.0, t.height - 24);
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x - 4, y - 2, tp.width + 8, tp.height + 4), const Radius.circular(4)), Paint()..color = color);
      tp.paint(canvas, Offset(x, y));
    }
  }

  @override
  bool shouldRepaint(_PintorEsqueletos viejo) => true;
}

/// Una cámara a pantalla completa: se gira a horizontal, se acerca con dos dedos y se sale con la X.
class PantallaCompleta extends StatefulWidget {
  const PantallaCompleta({super.key, required this.contenido, this.horizontal = true});
  final WidgetBuilder contenido;
  final bool horizontal;
  @override
  State<PantallaCompleta> createState() => _PantallaCompletaState();
}

class _PantallaCompletaState extends State<PantallaCompleta> {
  late bool horizontal = widget.horizontal;

  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    _orientar();
  }

  void _orientar() => SystemChrome.setPreferredOrientations(
      horizontal ? [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight] : [DeviceOrientation.portraitUp]);

  @override
  void dispose() {
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        body: Stack(children: [
          Center(child: InteractiveViewer(minScale: 1, maxScale: 4, child: widget.contenido(context))),
          SafeArea(
            child: Align(
              alignment: Alignment.topLeft,
              child: IconButton(
                tooltip: 'Cerrar',
                style: IconButton.styleFrom(backgroundColor: const Color(0x99000000)),
                icon: const Icon(Icons.close, color: Colors.white),
                onPressed: () => Navigator.pop(context),
              ),
            ),
          ),
          SafeArea(
            child: Align(
              alignment: Alignment.bottomRight,
              child: IconButton(
                tooltip: 'Girar',
                style: IconButton.styleFrom(backgroundColor: const Color(0x99000000)),
                icon: const Icon(Icons.screen_rotation, color: Colors.white),
                onPressed: () {
                  setState(() => horizontal = !horizontal);
                  _orientar();
                },
              ),
            ),
          ),
        ]),
      );
}

void _agrandar(BuildContext context, WidgetBuilder contenido, {bool horizontal = true}) => Navigator.push(
    context, MaterialPageRoute<void>(builder: (_) => PantallaCompleta(contenido: contenido, horizontal: horizontal)));

/// La cámara de este mismo celular, mostrada como si fuera una cámara de seguridad. Se puede cambiar a la
/// cámara selfie y, si se quiere, enviar al sistema para que el programa de Python analice el esqueleto.
class CamaraLocal extends StatefulWidget {
  const CamaraLocal({super.key, required this.api});
  final Api api;
  @override
  State<CamaraLocal> createState() => _CamaraLocalState();
}

class _CamaraLocalState extends State<CamaraLocal> {
  CameraController? controlador;
  List<CameraDescription> camaras = const [];
  bool frontal = false;
  bool transmitiendo = false;
  bool enviando = false;
  String error = '';
  String analisis = '';
  String errorEnvio = '';
  final puntos = ValueNotifier<_DatosPuntos?>(null); // lo último que dijo el análisis (livianos: unos cientos de bytes)
  Timer? envio;
  int enviados = 0;
  bool conFlujo = false; // se analiza el video directo (rápido) y no fotos sueltas (lentas)
  // El esqueleto y la caída se calculan AQUÍ, en el celular (ML Kit), sin mandar el video a ninguna parte: por eso es fluido.
  // Al servidor solo van los puntos y el estado (unos cientos de bytes) y una foto cada 2 segundos para que la web la muestre.
  PoseDetector? detector;
  final caida = DetectorCaida();
  bool analizando = false;
  bool enviandoPuntos = false;
  bool enviandoFoto = false;
  DateTime ultimoPuntos = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime ultimaFoto = DateTime.fromMillisecondsSinceEpoch(0);
  String ultimoEstado = 'normal';
  Stopwatch reloj = Stopwatch();
  static const intervaloFoto = Duration(seconds: 2);
  static const _canal = MethodChannel('sistempersonal/camara');
  DateTime ultimoCuadro = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    _abrir();
  }

  Future<void> _abrir() async {
    try {
      if (camaras.isEmpty) camaras = await availableCameras();
      if (camaras.isEmpty) throw CameraException('sin_camara', 'Este celular no tiene cámara disponible.');
      final lado = frontal ? CameraLensDirection.front : CameraLensDirection.back;
      final elegida = camaras.firstWhere((c) => c.lensDirection == lado, orElse: () => camaras.first);
      // 480p: el modelo del esqueleto va rápido y, como la imagen casi no se manda, no hace falta más. NV21 es el formato que lee ML Kit.
      final nuevo = CameraController(elegida, ResolutionPreset.medium, enableAudio: false, imageFormatGroup: ImageFormatGroup.nv21);
      await nuevo.initialize();
      if (!mounted) {
        await nuevo.dispose();
        return;
      }
      setState(() {
        controlador = nuevo;
        error = '';
      });
    } on CameraException catch (e) {
      if (mounted) {
        setState(() => error = e.code.contains('ermission') || e.code.contains('Denied')
            ? 'Sin permiso para usar la cámara. Actívalo en los ajustes de la app.'
            : 'No se pudo abrir la cámara.');
      }
    } catch (_) {
      if (mounted) setState(() => error = 'No se pudo abrir la cámara.');
    }
  }

  Future<void> _cambiar() async {
    final seguia = transmitiendo;
    if (seguia) await _alternarEnvio(); // se apaga el envío; se vuelve a encender con la cámara nueva
    final viejo = controlador;
    setState(() {
      frontal = !frontal;
      controlador = null;
    });
    await viejo?.dispose();
    await _abrir();
    if (seguia && mounted) await _alternarEnvio();
  }

  Future<void> _detenerFlujo() async {
    final c = controlador;
    if (conFlujo && c != null && c.value.isStreamingImages) {
      try {
        await c.stopImageStream();
      } catch (_) {
        // Si ya estaba detenido, no pasa nada.
      }
    }
    conFlujo = false;
  }

  Future<void> _alternarEnvio() async {
    if (transmitiendo) {
      envio?.cancel();
      await _detenerFlujo();
      if (!mounted) return;
      setState(() {
        transmitiendo = false;
        analisis = '';
      });
      puntos.value = null;
      return;
    }
    setState(() {
      transmitiendo = true;
      enviados = 0;
      errorEnvio = '';
    });
    detector ??= PoseDetector(options: PoseDetectorOptions(mode: PoseDetectionMode.stream));
    caida.reiniciar();
    ultimoEstado = 'normal';
    reloj = Stopwatch()..start();
    final c = controlador;
    try {
      if (c == null) throw CameraException('sin_camara', 'Sin cámara');
      await c.startImageStream(_alLlegarCuadro); // video directo: varios cuadros por segundo
      conFlujo = true;
    } catch (_) {
      // Algunos celulares no dejan leer el video directo: se envían fotos sueltas (más lento).
      conFlujo = false;
      envio = Timer.periodic(const Duration(milliseconds: 400), (_) => _enviarCuadro());
    }
  }

  /// Llega cada cuadro del video de la cámara (unos 15 por segundo). Se analiza uno a la vez: los que llegan mientras
  /// el modelo está ocupado se saltan, así nunca se acumula retraso.
  void _alLlegarCuadro(CameraImage imagen) {
    final c = controlador;
    if (c == null || imagen.planes.isEmpty) return;
    final grados = switch (c.value.deviceOrientation) {
      DeviceOrientation.landscapeLeft => 90,
      DeviceOrientation.portraitDown => 180,
      DeviceOrientation.landscapeRight => 270,
      _ => 0,
    };
    final rotacion = rotacionNecesaria(sensor: c.description.sensorOrientation, celular: grados, frontal: frontal);
    final bytes = imagen.planes.first.bytes;
    if (!analizando) {
      analizando = true;
      _analizar(imagen.width, imagen.height, bytes, rotacion).whenComplete(() => analizando = false);
    }
    if (!enviandoFoto && DateTime.now().difference(ultimaFoto) >= intervaloFoto) {
      ultimaFoto = DateTime.now();
      enviandoFoto = true;
      _enviarFoto(imagen.width, imagen.height, bytes, rotacion).whenComplete(() => enviandoFoto = false);
    }
  }

  static const _nombresPuntos = {
    PoseLandmarkType.nose: 'nariz',
    PoseLandmarkType.leftEye: 'ojo_i', PoseLandmarkType.rightEye: 'ojo_d',
    PoseLandmarkType.leftEar: 'oreja_i', PoseLandmarkType.rightEar: 'oreja_d',
    PoseLandmarkType.leftShoulder: 'hombro_i', PoseLandmarkType.rightShoulder: 'hombro_d',
    PoseLandmarkType.leftElbow: 'codo_i', PoseLandmarkType.rightElbow: 'codo_d',
    PoseLandmarkType.leftWrist: 'muneca_i', PoseLandmarkType.rightWrist: 'muneca_d',
    PoseLandmarkType.leftHip: 'cadera_i', PoseLandmarkType.rightHip: 'cadera_d',
    PoseLandmarkType.leftKnee: 'rodilla_i', PoseLandmarkType.rightKnee: 'rodilla_d',
    PoseLandmarkType.leftAnkle: 'tobillo_i', PoseLandmarkType.rightAnkle: 'tobillo_d',
  };

  Future<void> _analizar(int ancho, int alto, Uint8List bytes, int rotacion) async {
    final d = detector;
    final giro = InputImageRotationValue.fromRawValue(rotacion);
    if (d == null || giro == null || !transmitiendo) return;
    try {
      final entrada = InputImage.fromBytes(
        bytes: bytes,
        metadata: InputImageMetadata(size: Size(ancho.toDouble(), alto.toDouble()), rotation: giro, format: InputImageFormat.nv21, bytesPerRow: ancho),
      );
      final poses = await d.processImage(entrada);
      if (!mounted || !transmitiendo) return;
      // ML Kit devuelve los puntos en píxeles de la imagen ya derecha.
      final vertical = rotacion == 90 || rotacion == 270;
      final anchoR = (vertical ? alto : ancho).toDouble(), altoR = (vertical ? ancho : alto).toDouble();
      final enPixeles = <String, PuntoCuerpo>{};
      final normalizados = <String, Offset>{};
      if (poses.isNotEmpty) {
        for (final e in poses.first.landmarks.entries) {
          final nombre = _nombresPuntos[e.key];
          if (nombre == null || e.value.likelihood < 0.3) continue;
          enPixeles[nombre] = PuntoCuerpo(e.value.x, e.value.y, e.value.likelihood);
          final x = (e.value.x / anchoR).clamp(-0.4, 1.4).toDouble();
          normalizados[nombre] = Offset(frontal ? 1 - x : x, (e.value.y / altoR).clamp(-0.4, 1.4).toDouble());
        }
      }
      final r = caida.actualizar(reloj.elapsedMilliseconds / 1000, poses.isEmpty ? null : enPixeles);
      final hay = normalizados.isNotEmpty;
      final datos = _DatosPuntos(r.estado, hay ? [_PersonaPuntos(1, r.estado, r.postura, r.angulo, false, normalizados)] : const []);
      puntos.value = datos;
      final texto = !hay
          ? '0 personas en cuadro · no se ve a nadie'
          : '1 persona en cuadro · ${_posturas[r.postura] ?? r.postura}${r.estado == 'caida' ? ' · CAÍDA' : ''}';
      if (texto != analisis) setState(() => analisis = texto);
      _mandarPuntos(datos, anchoR.round(), altoR.round(), forzar: r.estado != ultimoEstado);
      ultimoEstado = r.estado;
    } catch (_) {
      // Un cuadro que no se pudo analizar no importa: llega el siguiente.
    }
  }

  /// Manda al servidor el resultado (unos cientos de bytes), cuatro veces por segundo y al instante si cambia el estado.
  void _mandarPuntos(_DatosPuntos d, int ancho, int alto, {required bool forzar}) {
    if (enviandoPuntos && !forzar) return;
    if (!forzar && DateTime.now().difference(ultimoPuntos).inMilliseconds < 250) return;
    ultimoPuntos = DateTime.now();
    enviandoPuntos = true;
    final cuerpo = {
      'ancho': ancho, 'alto': alto, 'estado': d.estado,
      'personas': [
        for (final p in d.personas)
          {
            'id': p.id, 'estado': p.estado, 'postura': p.postura, 'encorvado': false, 'angulo': p.angulo,
            'puntos': {for (final e in p.puntos.entries) e.key: [double.parse(e.value.dx.toStringAsFixed(3)), double.parse(e.value.dy.toStringAsFixed(3))]},
          },
      ],
    };
    _postPuntos(cuerpo).whenComplete(() => enviandoPuntos = false);
  }

  Future<void> _postPuntos(Map<String, Object?> cuerpo) async {
    try {
      await widget.api.pedir('camara-en-vivo/puntos', cuerpo);
      enviados++;
      if (errorEnvio.isNotEmpty && mounted) setState(() => errorEnvio = '');
    } catch (e) {
      final texto = e is ErrorApi ? '${e.mensaje}. Reintentando…' : 'No se pudo enviar. Reintentando…';
      if (mounted && texto != errorEnvio) setState(() => errorEnvio = texto);
    }
  }

  /// Una foto cada 2 segundos, para que la familia la vea en la web. Sale tal como la da el sensor, con la indicación de
  /// cómo girarla.
  Future<void> _enviarFoto(int ancho, int alto, Uint8List bytes, int rotacion) async {
    try {
      final jpeg = await _canal.invokeMethod<Uint8List>('jpegNv21', {'ancho': ancho, 'alto': alto, 'bytes': bytes, 'calidad': 60});
      if (jpeg == null) return;
      await widget.api.enviarImagen('camara-en-vivo', jpeg, cabeceras: {'X-Rotacion': '$rotacion', 'X-Espejo': frontal ? '1' : '0'});
    } catch (_) {
      // Una foto perdida no importa: sale la siguiente.
    }
  }

  Future<void> _capturarYEnviar(CameraController c) async {
    final foto = await c.takePicture();
    final bytes = await foto.readAsBytes();
    if (bytes.length < 1900000) {
      await widget.api.enviarImagen('camara-en-vivo', bytes);
      enviados++;
    }
  }

  Future<void> _enviarCuadro() async {
    final c = controlador;
    if (enviando || c == null || !c.value.isInitialized || c.value.isTakingPicture) return;
    enviando = true;
    var aviso = '';
    try {
      // Con límite de tiempo: si la cámara o la conexión se cuelgan, el envío no se queda atascado para siempre.
      await _capturarYEnviar(c).timeout(const Duration(seconds: 6));
    } on TimeoutException {
      aviso = 'La cámara o la conexión tardan demasiado. Reintentando…';
    } on ErrorApi catch (e) {
      aviso = '${e.mensaje}. Reintentando…';
    } catch (_) {
      // Un cuadro perdido no importa: sale el siguiente.
    } finally {
      enviando = false;
    }
    if (mounted && aviso != errorEnvio) setState(() => errorEnvio = aviso);
  }

  @override
  void dispose() {
    envio?.cancel();
    detector?.close();
    final c = controlador;
    if (c != null) {
      // Primero se detiene el video directo y después se cierra la cámara.
      (conFlujo && c.value.isStreamingImages ? c.stopImageStream() : Future<void>.value())
          .catchError((_) {})
          .whenComplete(c.dispose);
    }
    super.dispose();
  }

  /// Ancho entre alto de lo que ve la cámara, según cómo esté girado el celular.
  double _relacion(CameraController? c) {
    if (c == null || !c.value.isInitialized) return 3 / 4;
    final horizontal = c.value.deviceOrientation == DeviceOrientation.landscapeLeft ||
        c.value.deviceOrientation == DeviceOrientation.landscapeRight;
    return horizontal ? c.value.aspectRatio : 1 / c.value.aspectRatio;
  }

  Widget _vista() {
    final c = controlador;
    final relacion = _relacion(c);
    Widget imagen = const SizedBox.shrink();
    if (c != null && c.value.isInitialized) {
      // El video es el de la cámara, a su velocidad normal. El esqueleto se dibuja encima.
      imagen = Stack(fit: StackFit.expand, children: [
        FittedBox(
          fit: BoxFit.cover,
          clipBehavior: Clip.hardEdge,
          child: SizedBox(width: 100 * relacion, height: 100, child: CameraPreview(c)),
        ),
        if (transmitiendo) _EsqueletosEnVivo(datos: puntos),
      ]);
    }
    return ValueListenableBuilder<_DatosPuntos?>(
      valueListenable: puntos,
      builder: (_, datos, _) => MarcoSeguridad(
        nombre: frontal ? 'SELFIE' : 'CELULAR',
        fuente: datos != null ? 'ESQUELETO · EN VIVO' : (transmitiendo ? 'TRANSMITIENDO' : 'EN VIVO · ESTE CELULAR'),
        caida: datos?.estado == 'caida',
        relacion: relacion.clamp(0.5, 1.8),
        mensaje: error.isNotEmpty ? error : (c == null ? 'ABRIENDO CÁMARA…' : null),
        hijo: imagen,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _vista(),
        if (transmitiendo)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(errorEnvio.isNotEmpty ? errorEnvio : (analisis.isEmpty ? 'Enviando al sistema…' : analisis),
                style: TextStyle(color: errorEnvio.isNotEmpty ? ambar : tenue, fontSize: 12)),
          ),
        Wrap(spacing: 4, children: [
          TextButton.icon(
            onPressed: controlador == null ? null : _cambiar,
            icon: const Icon(Icons.cameraswitch, size: 18),
            label: Text(frontal ? 'Cámara trasera' : 'Cámara selfie'),
          ),
          TextButton.icon(
            onPressed: controlador == null ? null : _alternarEnvio,
            icon: Icon(transmitiendo ? Icons.stop_circle_outlined : Icons.cast, size: 18),
            label: Text(transmitiendo ? 'Dejar de enviar' : 'Enviar al sistema'),
          ),
          TextButton.icon(
            onPressed: controlador == null ? null : () => _agrandar(context, (_) => _vista(), horizontal: _relacion(controlador) > 1),
            icon: const Icon(Icons.fullscreen, size: 20),
            label: const Text('Agrandar'),
          ),
        ]),
      ]);
}

class PaginaCamaras extends StatefulWidget {
  const PaginaCamaras({super.key, required this.api, required this.estaciones, required this.simular});
  final Api api;
  final ValueNotifier<List<Mapa>> estaciones;
  final void Function(int estacion, String escenario) simular;
  @override
  State<PaginaCamaras> createState() => _PaginaCamarasState();
}

class _PaginaCamarasState extends State<PaginaCamaras> {
  bool usarEsteCelular = false;

  void _abrir(Mapa camara) {
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => PantallaCamara(api: widget.api, id: camara['id'] as int, estaciones: widget.estaciones, simular: widget.simular),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Mapa>>(
        valueListenable: widget.estaciones,
        builder: (context, todas, _) {
          final camaras = todas.where((e) => e['tipo'] == 'camara').toList();
          return ListView(padding: const EdgeInsets.all(12), children: [
            const Text('Cámaras de seguridad', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: azul)),
            const Text(
              'Toca una cámara para entrar: reproduce una caída de prueba y salta la alarma. Los videos son grabaciones de prueba, no hay detección real sobre ellos.',
              style: TextStyle(color: tenue, fontSize: 12),
            ),
            const SizedBox(height: 10),
            if (camaras.isEmpty) const Tarjeta(child: Text('Aún no tiene cámaras en su kit.')),
            for (final c in camaras)
              Tarjeta(
                onTap: c['apagado'] == true ? null : () => _abrir(c),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  VisorCamaraVideo(api: widget.api, estacion: c),
                  const SizedBox(height: 8),
                  Row(children: [
                    Expanded(child: Text('${c['nombre']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                    if (c['apagado'] == true)
                      const Etiqueta('Apagada', gris)
                    else if (_caidaDetectada(c))
                      const Etiqueta('Caída detectada', rojo)
                    else if (c['conectada'] == true)
                      const Etiqueta('En línea', teal)
                    else
                      const Etiqueta('Sin señal', ambar),
                    IconButton(
                      tooltip: 'Agrandar',
                      icon: const Icon(Icons.fullscreen),
                      onPressed: c['apagado'] == true ? null : () => _agrandar(context, (_) => _CamaraGrande(api: widget.api, estaciones: widget.estaciones, id: c['id'] as int)),
                    ),
                  ]),
                ]),
              ),
            Tarjeta(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                usarEsteCelular ? CamaraLocal(api: widget.api) : VisorEnVivo(api: widget.api),
                const SizedBox(height: 8),
                Row(children: [
                  const Expanded(child: Text('Cámara del celular', style: TextStyle(fontWeight: FontWeight.w700))),
                  if (!usarEsteCelular)
                    IconButton(
                      tooltip: 'Agrandar',
                      icon: const Icon(Icons.fullscreen),
                      onPressed: () => _agrandar(context, (_) => VisorEnVivo(api: widget.api)),
                    ),
                  TextButton.icon(
                    onPressed: () => setState(() => usarEsteCelular = !usarEsteCelular),
                    icon: Icon(usarEsteCelular ? Icons.cast_connected : Icons.phone_android, size: 18),
                    label: Text(usarEsteCelular ? 'Ver transmisión' : 'Usar este celular'),
                  ),
                ]),
              ]),
            ),
          ]);
        },
      );
}

/// Una cámara en grande. Al entrar reproduce su caso de caída, igual que en la web.
class PantallaCamara extends StatefulWidget {
  const PantallaCamara({super.key, required this.api, required this.id, required this.estaciones, required this.simular});
  final Api api;
  final int id;
  final ValueNotifier<List<Mapa>> estaciones;
  final void Function(int estacion, String escenario) simular;
  @override
  State<PantallaCamara> createState() => _PantallaCamaraState();
}

class _PantallaCamaraState extends State<PantallaCamara> {
  @override
  void initState() {
    super.initState();
    final e = widget.estaciones.value.where((x) => x['id'] == widget.id).firstOrNull;
    if (e != null && e['conectada'] == true && e['escenario'] != 'caida') widget.simular(widget.id, 'caida');
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Mapa>>(
        valueListenable: widget.estaciones,
        builder: (context, todas, _) {
          final e = todas.where((x) => x['id'] == widget.id).firstOrNull;
          if (e == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
          final caida = _caidaDetectada(e);
          return Scaffold(
            appBar: AppBar(
              backgroundColor: azul,
              foregroundColor: Colors.white,
              title: Text('${e['nombre']}'),
              actions: [
                IconButton(
                  tooltip: 'Agrandar',
                  icon: const Icon(Icons.fullscreen),
                  onPressed: () => _agrandar(context, (_) => _CamaraGrande(api: widget.api, estaciones: widget.estaciones, id: widget.id)),
                ),
              ],
            ),
            body: ListView(padding: const EdgeInsets.all(12), children: [
              VisorCamaraVideo(api: widget.api, estacion: e),
              const SizedBox(height: 12),
              Row(children: [
                Etiqueta(caida ? 'Caída detectada' : 'Todo normal', caida ? rojo : teal),
                const SizedBox(width: 8),
                Text('Kit ${e['serie']}', style: const TextStyle(color: tenue)),
              ]),
              const SizedBox(height: 12),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: rojo),
                onPressed: e['apagado'] == true ? null : () => widget.simular(widget.id, 'caida'),
                icon: const Icon(Icons.personal_injury),
                label: const Text('Simular caída'),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: e['apagado'] == true ? null : () => widget.simular(widget.id, 'normal'),
                icon: const Icon(Icons.accessibility_new),
                label: const Text('Paciente de pie'),
              ),
              const SizedBox(height: 12),
              const Text(
                'Video de prueba (UR Fall Detection Dataset, uso no comercial). La alarma de la familia salta igual que con una cámara real.',
                style: TextStyle(color: tenue, fontSize: 12),
              ),
            ]),
          );
        },
      );
}

/// Una cámara de prueba en grande, que sigue cambiando de video si cambia su escenario.
class _CamaraGrande extends StatelessWidget {
  const _CamaraGrande({required this.api, required this.estaciones, required this.id});
  final Api api;
  final ValueNotifier<List<Mapa>> estaciones;
  final int id;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Mapa>>(
        valueListenable: estaciones,
        builder: (context, todas, _) {
          final e = todas.where((x) => x['id'] == id).firstOrNull;
          return e == null ? const SizedBox.shrink() : VisorCamaraVideo(api: api, estacion: e);
        },
      );
}
