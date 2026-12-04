import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sistempersonal_app/alarma.dart';
import 'package:sistempersonal_app/comun.dart';
import 'package:sistempersonal_app/main.dart';

void main() {
  test('montos en soles y umbrales', () {
    expect(soles(3750), 'S/ 37.50');
    expect(soles(123456789), 'S/ 1,234,567.89');
    expect(soles(-15050), '(S/ 150.50)');
    expect(fueraDeRango(130, {'umbral_min': 50, 'umbral_max': 120}), isTrue);
    expect(fueraDeRango(80, {'umbral_min': 50, 'umbral_max': 120}), isFalse);
    expect(fueraDeRango(null, {'umbral_max': 1}), isFalse);
  });

  testWidgets('sin sesión muestra el ingreso', (t) async {
    SharedPreferences.setMockInitialValues({});
    await t.pumpWidget(App(await SharedPreferences.getInstance()));
    expect(find.text('Ingresar'), findsOneWidget);
  });

  testWidgets('la alarma crítica se muestra y responde a sus botones', (t) async {
    var atendidas = 0, quitadas = 0;
    await t.pumpWidget(MaterialApp(
      home: Scaffold(
        body: FranjaAlarma(
          estaciones: const [
            {'tipo': 'simulador', 'nombre': 'Simulador médico', 'serie': 'SP-1', 'escenario': 'infarto'}
          ],
          alertas: const [
            {
              'id': 1, 'estado': 'abierta', 'severidad': 'critica', 'atendida_en': null, 'sensor': 'frecuencia',
              'estacion': 'Simulador médico', 'serie': 'SP-1', 'mensaje': 'Frecuencia fuera de rango'
            }
          ],
          atender: () => atendidas++,
          quitar: () => quitadas++,
        ),
      ),
    ));
    expect(find.textContaining('ALARMA CRÍTICA · Infarto'), findsOneWidget);
    await t.tap(find.text('Atender alarma'));
    await t.tap(find.text('Quitar alarma'));
    expect([atendidas, quitadas], [1, 1]);
  });
}
