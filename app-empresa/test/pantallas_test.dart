// Pantallas de la app con respuestas reales del servidor (test/fixtures), sin red.
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sistempersonal_empresa/admin.dart';
import 'package:sistempersonal_empresa/api.dart';
import 'package:sistempersonal_empresa/instalador.dart';

Map<String, dynamic> fixture(String nombre) =>
    jsonDecode(File('test/fixtures/$nombre.json').readAsStringSync()) as Map<String, dynamic>;

/// Servidor falso: responde a cada GET con `respuestas` y anota los POST recibidos.
MockClient servidor(Map<String, Map<String, dynamic>> respuestas, List<String> posts) => MockClient((peticion) async {
      final ruta = peticion.url.path.replaceFirst('/api/', '');
      if (peticion.method == 'POST') posts.add(ruta);
      final cuerpo = respuestas[peticion.method == 'GET' ? ruta : 'POST'] ?? <String, dynamic>{};
      return http.Response.bytes(utf8.encode(jsonEncode(cuerpo)), 200, headers: {'content-type': 'application/json; charset=utf-8'});
    });

void pantallaGrande(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 3000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

/// Libera el temporizador de la pantalla antes de terminar la prueba.
Future<void> cerrar(WidgetTester tester) => tester.pumpWidget(const SizedBox());

FilledButton boton(WidgetTester tester, String texto) =>
    tester.widget<FilledButton>(find.ancestor(of: find.text(texto), matching: find.byWidgetPredicate((w) => w is FilledButton)));

Widget instalador(Api api) => MaterialApp(home: PanelInstalador(api: api, nombre: 'tito', salir: () async {}));

void main() {
  final api = Api('http://prueba', token: 't');

  testWidgets('instalador: lista sus órdenes por estado', (tester) async {
    pantallaGrande(tester);
    await http.runWithClient(() async {
      await tester.pumpWidget(instalador(api));
      await tester.pump();
      for (final texto in ['En curso', 'Por hacer', 'Completadas', 'Diego Paz', 'Elena Soto', 'Carla Ruiz']) {
        expect(find.text(texto), findsOneWidget, reason: texto);
      }
      expect(find.textContaining('equipos listos 2 de 5'), findsOneWidget);
      await cerrar(tester);
    }, () => servidor({'instalador/ordenes': fixture('ordenes_instalador')}, []));
  });

  testWidgets('instalador: en una orden en curso activa equipos y no completa hasta que todos envíen datos', (tester) async {
    pantallaGrande(tester);
    final posts = <String>[];
    await http.runWithClient(() async {
      await tester.pumpWidget(instalador(api));
      await tester.pump();
      await tester.tap(find.text('Diego Paz'));
      await tester.pumpAndSettle();
      expect(find.text('Equipos del kit'), findsOneWidget);
      expect(find.text('Activar'), findsNWidgets(3)); // 5 equipos, 2 ya activados
      expect(find.text('en línea'), findsNWidgets(2));
      expect(boton(tester, 'Completar instalación').onPressed, isNull);
      await tester.tap(find.text('Activar').first);
      await tester.pump();
      expect(posts.single, matches(RegExp(r'^instalador/ordenes/\d+/equipos/\d+/activar$')));
      await tester.tap(find.text('Activar todos los equipos'));
      await tester.pump();
      expect(posts.last, matches(RegExp(r'^instalador/ordenes/\d+/activar-todos$')));
      await cerrar(tester);
    }, () => servidor({'instalador/ordenes': fixture('ordenes_instalador')}, posts));
  });

  testWidgets('instalador: una orden pendiente se toma antes de activar nada', (tester) async {
    pantallaGrande(tester);
    final posts = <String>[];
    await http.runWithClient(() async {
      await tester.pumpWidget(instalador(api));
      await tester.pump();
      await tester.tap(find.text('Elena Soto'));
      await tester.pumpAndSettle();
      expect(find.text('Activar'), findsNothing);
      expect(find.text('Toma la orden para activar los equipos.'), findsOneWidget);
      await tester.tap(find.text('Tomar esta instalación'));
      await tester.pump();
      expect(posts.single, matches(RegExp(r'^instalador/ordenes/\d+/tomar$')));
      await cerrar(tester);
    }, () => servidor({'instalador/ordenes': fixture('ordenes_instalador')}, posts));
  });

  testWidgets('instalador: con todos los equipos en línea se puede completar', (tester) async {
    pantallaGrande(tester);
    final datos = fixture('ordenes_instalador');
    final diego = (datos['ordenes'] as List).cast<Map<String, dynamic>>().firstWhere((o) => o['cliente'] == 'Diego Paz');
    for (final e in (diego['equipos'] as List).cast<Map<String, dynamic>>()) {
      e['estado'] = 'en línea';
    }
    diego['listos'] = 5;
    final posts = <String>[];
    await http.runWithClient(() async {
      await tester.pumpWidget(instalador(api));
      await tester.pump();
      await tester.tap(find.text('Diego Paz'));
      await tester.pumpAndSettle();
      expect(boton(tester, 'Completar instalación').onPressed, isNotNull);
      await tester.tap(find.text('Completar instalación'));
      await tester.pumpAndSettle();
      expect(posts.single, matches(RegExp(r'^instalador/ordenes/\d+/completar$')));
      expect(find.text('Mis instalaciones'), findsOneWidget); // vuelve a la lista
      await cerrar(tester);
    }, () => servidor({'instalador/ordenes': datos}, posts));
  });

  testWidgets('instalador: si el servidor rechaza la sesión, sale', (tester) async {
    var salio = false;
    await http.runWithClient(() async {
      await tester.pumpWidget(MaterialApp(home: PanelInstalador(api: api, nombre: 'tito', salir: () async => salio = true)));
      await tester.pump();
      expect(salio, isTrue);
      await cerrar(tester);
    }, () => MockClient((_) async => http.Response.bytes(utf8.encode('{"error":"Inicia sesión"}'), 401)));
  });

  testWidgets('administrador: resumen, instalaciones, clientes y caja, sin nada del paciente', (tester) async {
    pantallaGrande(tester);
    await http.runWithClient(() async {
      await tester.pumpWidget(MaterialApp(home: PanelAdmin(api: api, salir: () async {})));
      await tester.pump();
      expect(find.text('Saldo de caja'), findsOneWidget);
      expect(find.text('Instalaciones por hacer'), findsOneWidget);

      await tester.tap(find.text('Instalaciones').last);
      await tester.pumpAndSettle();
      for (final nombre in ['Carla Ruiz', 'Diego Paz', 'Elena Soto']) {
        expect(find.text(nombre), findsOneWidget, reason: nombre);
      }
      expect(find.text('Nuevo cliente'), findsOneWidget);
      expect(find.byType(DropdownButtonFormField<int>), findsOneWidget); // solo la orden pendiente se asigna

      await tester.tap(find.text('Clientes').last);
      await tester.pumpAndSettle();
      expect(find.text('Carla Ruiz'), findsOneWidget);
      expect(find.text('activa'), findsOneWidget);
      expect(find.text('instalación pendiente'), findsNWidgets(2));

      await tester.tap(find.text('Caja').last);
      await tester.pumpAndSettle();
      expect(find.textContaining('Venta de kit'), findsWidgets);

      for (final prohibido in ['Cámara', 'Alerta', 'Frecuencia', 'Paciente']) {
        expect(find.textContaining(prohibido), findsNothing, reason: prohibido);
      }
      await cerrar(tester);
    }, () => servidor({'admin/tablero': fixture('tablero')}, []));
  });
}
