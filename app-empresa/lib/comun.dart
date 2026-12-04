// Colores del logo y piezas compartidas.
import 'package:material_ui/material_ui.dart';

const azul = Color(0xFF10324F);
const teal = Color(0xFF0B7D72);
const fondo = Color(0xFFF4F7F8);
const tenue = Color(0xFF64748B);
const rojo = Color(0xFFE11D48);
const ambar = Color(0xFFB45309);

typedef Mapa = Map<String, dynamic>;

List<Mapa> lista(Object? v) => ((v as List?) ?? const []).cast<Mapa>();

/// Soles con dos decimales y coma de miles a partir de céntimos; los negativos van entre paréntesis.
String soles(num centimos) {
  final partes = (centimos.abs() / 100).toStringAsFixed(2).split('.');
  final entero = partes[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  final monto = 'S/ $entero.${partes[1]}';
  return centimos < 0 ? '($monto)' : monto;
}

String fechaCorta(String iso) => iso.split('-').reversed.join('/');

/// Color de un estado de orden, equipo o suscripción.
Color colorEstado(String estado) => switch (estado) {
      'completada' || 'en línea' || 'activa' => teal,
      'en curso' || 'por activar' || 'pendiente' || 'por vencer' || 'instalación pendiente' => ambar,
      'sin señal' || 'con atraso' || 'vencida' => rojo,
      _ => tenue,
    };

class Etiqueta extends StatelessWidget {
  const Etiqueta(this.texto, {super.key, this.color});
  final String texto;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final tono = color ?? colorEstado(texto);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: tono.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(texto, style: TextStyle(color: tono, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}

class Tarjeta extends StatelessWidget {
  const Tarjeta({super.key, required this.child, this.onTap});
  final Widget child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: Padding(padding: const EdgeInsets.all(16), child: child),
        ),
      );
}

/// Muestra el error de una operación sin interrumpir la pantalla.
void aviso(BuildContext context, String texto, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(texto), backgroundColor: error ? rojo : azul));
}

/// Cuadro con campos de texto; devuelve lo escrito al confirmar, o nulo si se cancela.
Future<Map<String, String>?> pedirDatos(
  BuildContext context, {
  required String titulo,
  required List<(String, String, TextInputType)> campos,
  required String boton,
}) {
  return showDialog<Map<String, String>>(
    context: context,
    builder: (_) => _Formulario(titulo: titulo, campos: campos, boton: boton),
  );
}

class _Formulario extends StatefulWidget {
  const _Formulario({required this.titulo, required this.campos, required this.boton});
  final String titulo;
  final List<(String, String, TextInputType)> campos;
  final String boton;
  @override
  State<_Formulario> createState() => _FormularioState();
}

class _FormularioState extends State<_Formulario> {
  late final controles = {for (final c in widget.campos) c.$1: TextEditingController()};

  @override
  void dispose() {
    for (final c in controles.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(widget.titulo),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (final c in widget.campos)
              TextField(controller: controles[c.$1], keyboardType: c.$3, decoration: InputDecoration(labelText: c.$2)),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar')),
          FilledButton(
            onPressed: () => Navigator.pop(context, {for (final e in controles.entries) e.key: e.value.text.trim()}),
            child: Text(widget.boton),
          ),
        ],
      );
}
