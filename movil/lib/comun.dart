// Colores del logo, formatos y piezas compartidas.
import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

const azul = Color(0xFF10324F);
const teal = Color(0xFF0B7D72);
const fondo = Color(0xFFF4F7F8);
const tenue = Color(0xFF64748B);
const rojo = Color(0xFFE11D48);
const ambar = Color(0xFFB45309);
const gris = Color(0xFF94A3B8);

typedef Mapa = Map<String, dynamic>;

List<Mapa> lista(Object? v) => ((v as List?) ?? const []).cast<Mapa>();

String num_(num? v, [int decimales = 1]) => v == null ? '--' : v.toStringAsFixed(decimales);

/// Soles con dos decimales y coma de miles a partir de céntimos.
String soles(num centimos) {
  final texto = (centimos.abs() / 100).toStringAsFixed(2);
  final partes = texto.split('.');
  final entero = partes[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  final monto = 'S/ $entero.${partes[1]}';
  return centimos < 0 ? '($monto)' : monto;
}

String _dos(int n) => n.toString().padLeft(2, '0');

String hora(int? ms) {
  if (ms == null) return 'nunca';
  final f = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${_dos(f.hour)}:${_dos(f.minute)}:${_dos(f.second)}';
}

String fechaHora(int ms) {
  final f = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${_dos(f.day)}/${_dos(f.month)}/${f.year} ${hora(ms)}';
}

String fechaCorta(String iso) => iso.split('-').reversed.join('/');

bool fueraDeRango(num? valor, Object? regla) {
  if (valor == null || regla is! Map) return false;
  final min = regla['umbral_min'] as num?;
  final max = regla['umbral_max'] as num?;
  return (max != null && valor > max) || (min != null && valor < min);
}

/// Último valor de un sensor; nulo si el equipo no está enviando.
num? ultimo(Mapa estacion, Mapa sensor) {
  final serie = lista(sensor['serie']);
  return estacion['conectada'] == true && serie.isNotEmpty ? serie.last['valor'] as num : null;
}

Color colorNivel(num? valor, Mapa sensor) => fueraDeRango(valor, sensor['regla'])
    ? rojo
    : fueraDeRango(valor, sensor['preventiva'])
        ? ambar
        : azul;

(String, Color) estadoEstacion(Mapa e) {
  if (e['apagado'] == true) return ('Apagado', gris);
  if (e['conectada'] != true) return ('Sin señal', gris);
  return switch (e['nivel']) {
    'critica' => ('Alerta crítica', rojo),
    'advertencia' => ('Advertencia', ambar),
    _ => ('Conectado', teal),
  };
}

class Etiqueta extends StatelessWidget {
  const Etiqueta(this.texto, this.color, {super.key});
  final String texto;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
        child: Text(texto, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700)),
      );
}

class Tarjeta extends StatelessWidget {
  const Tarjeta({super.key, required this.child, this.onTap});
  final Widget child;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.all(14), child: child)),
      );
}

/// Línea de tendencia con los umbrales en discontinuo.
class Tendencia extends StatelessWidget {
  const Tendencia(this.valores, {super.key, this.regla, this.preventiva, this.alto = 56});
  final List<double> valores;
  final Object? regla;
  final Object? preventiva;
  final double alto;
  @override
  Widget build(BuildContext context) => SizedBox(
        height: alto,
        width: double.infinity,
        child: CustomPaint(painter: _Pintor(valores, regla, preventiva)),
      );
}

class _Pintor extends CustomPainter {
  _Pintor(this.valores, this.regla, this.preventiva);
  final List<double> valores;
  final Object? regla;
  final Object? preventiva;

  List<double> _limites(Object? r) =>
      r is Map ? [r['umbral_min'], r['umbral_max']].whereType<num>().map((v) => v.toDouble()).toList() : [];

  @override
  void paint(Canvas canvas, Size size) {
    if (valores.isEmpty) return;
    final todos = [...valores, ..._limites(regla), ..._limites(preventiva)];
    var min = todos.reduce(math.min);
    var max = todos.reduce(math.max);
    final margen = max == min ? 1.0 : (max - min) * 0.12;
    min -= margen;
    max += margen;
    double y(double v) => size.height - (v - min) / (max - min) * size.height;

    for (final (limites, color) in [(_limites(preventiva), const Color(0xFFF59E0B)), (_limites(regla), rojo)]) {
      final trazo = Paint()
        ..color = color.withValues(alpha: 0.7)
        ..strokeWidth = 1;
      for (final l in limites) {
        for (double x = 0; x < size.width; x += 8) {
          canvas.drawLine(Offset(x, y(l)), Offset(x + 4, y(l)), trazo);
        }
      }
    }

    // Con un solo dato no hay línea que trazar: se marca el punto.
    if (valores.length == 1) {
      canvas.drawCircle(Offset(size.width - 6, y(valores.first)), 4, Paint()..color = teal);
      return;
    }
    final paso = size.width / (valores.length - 1);
    final camino = Path()..moveTo(0, y(valores.first));
    for (var i = 1; i < valores.length; i++) {
      camino.lineTo(i * paso, y(valores[i]));
    }
    canvas.drawPath(
        camino,
        Paint()
          ..color = teal
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2);
  }

  @override
  bool shouldRepaint(_Pintor anterior) => true;
}
