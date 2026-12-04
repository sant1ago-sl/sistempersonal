// Detección de caídas en el propio celular, a partir de los puntos del cuerpo que da ML Kit.
//
// PROTOTIPO, a propósito muy simple: solo mira cuánto se inclina el tronco (de los hombros a las caderas) respecto a la
// vertical. De pie es cerca de 0°, acostado cerca de 90°. Quien queda con el tronco a 60° o más durante un rato cuenta como
// caída. No intenta distinguir si se acostó a propósito, ni mide ángulos finos de joroba o de agacharse.
import 'dart:math' as math;

/// Un punto del cuerpo en píxeles de la imagen ya derecha, con la confianza (0 a 1) que da el modelo.
class PuntoCuerpo {
  const PuntoCuerpo(this.x, this.y, this.confianza);
  final double x;
  final double y;
  final double confianza;
}

class ResultadoCaida {
  const ResultadoCaida({required this.postura, required this.estado, required this.angulo});

  /// 'de_pie', 'inclinado', 'acostado', 'parcial' (solo se ve la parte de arriba) o 'sin_persona'.
  final String postura;

  /// 'normal', 'verificando' (parece caída, esperando confirmarla) o 'caida'.
  final String estado;

  /// Inclinación del tronco con la vertical, en grados (0 = de pie, 90 = acostado). Nulo si no se mide.
  final int? angulo;
}

class DetectorCaida {
  DetectorCaida({
    this.tendidoDesde = 60,
    this.inclinadoDesde = 35,
    this.sospechaS = 1.0,
    this.confirmarS = 2.0,
    this.levantarS = 0.8,
    this.perdidoS = 2.5,
    this.confianzaMin = 0.5,
  });

  final double tendidoDesde; // grados del tronco con la vertical a partir de los que se considera tendido
  final double inclinadoDesde;
  final double sospechaS; // tiempo tendido para empezar a verificar
  final double confirmarS; // tiempo tendido (desde que empezó) para confirmar la caída
  final double levantarS; // tiempo de pie para volver a normal
  final double perdidoS; // tiempo sin ver a la persona antes de olvidar una sospecha
  final double confianzaMin;

  String _estado = 'normal';
  double? _tendidoDesde;
  double? _erguidoDesde;
  double _vistoUltima = -1e9;

  String get estado => _estado;

  void reiniciar() {
    _estado = 'normal';
    _tendidoDesde = null;
    _erguidoDesde = null;
    _vistoUltima = -1e9;
  }

  /// [t]: segundos. [puntos]: puntos del cuerpo por nombre ('hombro_i', 'hombro_d', 'cadera_i', 'cadera_d'), o nulo si el
  /// modelo no vio a nadie.
  ResultadoCaida actualizar(double t, Map<String, PuntoCuerpo>? puntos) {
    PuntoCuerpo? bueno(String n) {
      final p = puntos?[n];
      return p != null && p.confianza >= confianzaMin ? p : null;
    }

    final hi = bueno('hombro_i'), hd = bueno('hombro_d'), ci = bueno('cadera_i'), cd = bueno('cadera_d');
    final hombros = _medio(hi, hd);
    final caderas = _medio(ci, cd);

    if (hombros == null || caderas == null) {
      // No se mide el tronco: se ve solo la parte de arriba, o nadie.
      final postura = hombros != null ? 'parcial' : 'sin_persona';
      if (t - _vistoUltima > perdidoS && _estado != 'caida') {
        _estado = 'normal';
        _tendidoDesde = null;
      }
      // Una persona que cae y sale del cuadro, o queda tapada, sigue contando el tiempo de la sospecha.
      if (_estado == 'verificando' && _tendidoDesde != null && t - _tendidoDesde! >= confirmarS) _estado = 'caida';
      return ResultadoCaida(postura: postura, estado: _estado, angulo: null);
    }

    _vistoUltima = t;
    final dx = (hombros.$1 - caderas.$1).abs();
    final dy = (hombros.$2 - caderas.$2).abs();
    final angulo = math.atan2(dx, dy) * 180 / math.pi; // 0° = tronco vertical, 90° = horizontal
    final tendido = angulo >= tendidoDesde;

    if (tendido) {
      _erguidoDesde = null;
      _tendidoDesde ??= t;
      final tiempo = t - _tendidoDesde!;
      if (_estado == 'normal' && tiempo >= sospechaS) _estado = 'verificando';
      if (_estado == 'verificando' && tiempo >= confirmarS) _estado = 'caida';
    } else {
      _tendidoDesde = null;
      _erguidoDesde ??= t;
      if (_estado != 'normal' && t - _erguidoDesde! >= levantarS) _estado = 'normal';
    }

    final postura = tendido ? 'acostado' : (angulo >= inclinadoDesde ? 'inclinado' : 'de_pie');
    return ResultadoCaida(postura: postura, estado: _estado, angulo: angulo.round());
  }

  (double, double)? _medio(PuntoCuerpo? a, PuntoCuerpo? b) {
    if (a != null && b != null) return ((a.x + b.x) / 2, (a.y + b.y) / 2);
    final uno = a ?? b; // con un solo lado a la vista (de perfil) también se puede medir
    return uno == null ? null : (uno.x, uno.y);
  }
}
