import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sistempersonal_app/api.dart';
import 'package:sistempersonal_app/camaras.dart';
import 'package:sistempersonal_app/comun.dart';

Mapa camara(int id, String nombre, {String escenario = 'normal', bool conectada = true, bool apagado = false}) => {
      'id': id, 'tipo': 'camara', 'nombre': nombre, 'serie': 'SP-1', 'escenario': escenario,
      'conectada': conectada, 'apagado': apagado, 'nivel': escenario == 'caida' ? 'critica' : 'normal',
      'sensores': [
        {'serie': [{'valor': escenario == 'caida' ? 1 : 0}]}
      ],
    };

void main() {
  final api = Api('http://prueba', token: 't');
  // Sin transmisión del celular y sin reproductor de video (no existe en las pruebas): la pantalla no debe fallar.
  MockClient sinSenal() => MockClient((_) async => http.Response('', 204));

  testWidgets('cámaras: se ven con marco de seguridad y avisan la caída', (tester) async {
    tester.view.physicalSize = const Size(800, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final estaciones = ValueNotifier<List<Mapa>>([
      camara(1, 'Cámara 1 · Entrada', escenario: 'caida'),
      camara(2, 'Cámara 2 · Silla'),
      {'id': 9, 'tipo': 'simulador', 'nombre': 'Simulador médico'},
    ]);
    await http.runWithClient(() async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PaginaCamaras(api: api, estaciones: estaciones, simular: (_, _) {})),
      ));
      await tester.pump();
      expect(find.text('CAM 01 · ENTRADA'), findsOneWidget);
      expect(find.text('CAM 02 · SILLA'), findsOneWidget);
      expect(find.text('REC'), findsNWidgets(3)); // dos cámaras y la del celular
      expect(find.text('CAÍDA DETECTADA'), findsWidgets);
      expect(find.text('Caída detectada'), findsOneWidget); // etiqueta de la cámara 1
      expect(find.text('En línea'), findsOneWidget); // cámara 2
      expect(find.text('Usar este celular'), findsOneWidget);
      expect(find.textContaining('Simulador'), findsNothing); // solo cámaras
      await tester.pumpWidget(const SizedBox());
    }, sinSenal);
  });

  testWidgets('cámaras: cualquier cámara se puede agrandar a pantalla completa y se cierra', (tester) async {
    tester.view.physicalSize = const Size(800, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final estaciones = ValueNotifier<List<Mapa>>([camara(1, 'Cámara 1 · Entrada'), camara(2, 'Cámara 2 · Silla')]);
    await http.runWithClient(() async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PaginaCamaras(api: api, estaciones: estaciones, simular: (_, _) {})),
      ));
      await tester.pump();
      // Dos cámaras de prueba y la transmisión del celular: tres botones de agrandar.
      expect(find.byTooltip('Agrandar'), findsNWidgets(3));
      await tester.tap(find.byTooltip('Agrandar').first);
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 1));
      expect(find.byType(PantallaCompleta), findsOneWidget);
      expect(find.byTooltip('Girar'), findsOneWidget);
      await tester.tap(find.byTooltip('Cerrar'));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 1));
      expect(find.byType(PantallaCompleta), findsNothing);
      // La transmisión del celular también se agranda.
      await tester.tap(find.byTooltip('Agrandar').last);
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 1));
      expect(find.byType(PantallaCompleta), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }, sinSenal);
  });

  testWidgets('cámaras: entrar a una cámara normal dispara su caída, y una apagada no se abre', (tester) async {
    tester.view.physicalSize = const Size(800, 3000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final pedidos = <String>[];
    final estaciones = ValueNotifier<List<Mapa>>([
      camara(1, 'Cámara 1 · Entrada'),
      camara(2, 'Cámara 2 · Silla', apagado: true),
    ]);
    await http.runWithClient(() async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PaginaCamaras(api: api, estaciones: estaciones, simular: (id, e) => pedidos.add('$id:$e'))),
      ));
      await tester.pump();
      expect(find.text('EQUIPO APAGADO'), findsOneWidget);
      await tester.tap(find.text('CAM 02 · SILLA'));
      await tester.pump(const Duration(milliseconds: 600));
      expect(pedidos, isEmpty); // la apagada no abre nada

      await tester.tap(find.text('CAM 01 · ENTRADA'));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 1)); // termina la transición
      expect(pedidos, ['1:caida']);
      expect(find.text('Simular caída'), findsOneWidget);
      expect(find.text('Paciente de pie'), findsOneWidget);
      await tester.tap(find.text('Paciente de pie'));
      expect(pedidos.last, '1:normal');
      await tester.pumpWidget(const SizedBox());
    }, sinSenal);
  });
}
