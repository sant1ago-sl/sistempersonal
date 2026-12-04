import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sistempersonal_empresa/comun.dart';
import 'package:sistempersonal_empresa/main.dart';

void main() {
  test('soles: dos decimales, coma de miles y negativos entre paréntesis', () {
    expect(soles(58750), 'S/ 587.50');
    expect(soles(123456789), 'S/ 1,234,567.89');
    expect(soles(-15050), '(S/ 150.50)');
  });

  testWidgets('sin sesión muestra el ingreso de la empresa', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(App(await SharedPreferences.getInstance()));
    expect(find.text('Ingresar'), findsOneWidget);
    expect(find.textContaining('administradores e instaladores'), findsOneWidget);
  });

  testWidgets('una sesión de instalador guardada abre su panel', (tester) async {
    SharedPreferences.setMockInitialValues({'token': 'x', 'rol': 'instalador', 'nombre': 'tito@x.pe', 'servidor': 'http://localhost:1'});
    await tester.pumpWidget(App(await SharedPreferences.getInstance()));
    expect(find.text('Mis instalaciones'), findsOneWidget);
    await tester.pumpAndSettle(const Duration(seconds: 7)); // sin servidor: avisa que no hay conexión
  });
}
