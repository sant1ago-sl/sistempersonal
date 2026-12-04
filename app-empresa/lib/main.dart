// SistemPersonal Empresa: app para administradores e instaladores. Las familias usan la otra app.
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'admin.dart';
import 'api.dart';
import 'comun.dart';
import 'instalador.dart';

const _servidorPorDefecto = 'http://localhost:3000';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(App(await SharedPreferences.getInstance()));
}

class App extends StatefulWidget {
  const App(this.preferencias, {super.key});
  final SharedPreferences preferencias;
  @override
  State<App> createState() => _AppState();
}

class _AppState extends State<App> {
  Api? api;
  String rol = '';
  String nombre = '';

  @override
  void initState() {
    super.initState();
    final token = widget.preferencias.getString('token');
    if (token != null) {
      api = Api(widget.preferencias.getString('servidor') ?? _servidorPorDefecto, token: token);
      rol = widget.preferencias.getString('rol') ?? '';
      nombre = widget.preferencias.getString('nombre') ?? '';
    }
  }

  Future<void> _entrar(Api nueva, String rolNuevo, String nombreNuevo) async {
    await widget.preferencias.setString('token', nueva.token!);
    await widget.preferencias.setString('servidor', nueva.base);
    await widget.preferencias.setString('rol', rolNuevo);
    await widget.preferencias.setString('nombre', nombreNuevo);
    setState(() {
      api = nueva;
      rol = rolNuevo;
      nombre = nombreNuevo;
    });
  }

  Future<void> _salir() async {
    final actual = api;
    await widget.preferencias.remove('token');
    if (mounted) setState(() => api = null);
    // Cierra la sesión también en el servidor; si no hay conexión, igual se sale.
    await actual?.pedir('logout', {}).catchError((_) => <String, dynamic>{});
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'SistemPersonal Empresa',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: teal, primary: teal),
          scaffoldBackgroundColor: fondo,
          cardTheme: const CardThemeData(color: Colors.white, elevation: 0.5),
        ),
        home: api == null
            ? Ingreso(servidor: widget.preferencias.getString('servidor') ?? _servidorPorDefecto, entrar: _entrar)
            : rol == 'admin'
                ? PanelAdmin(key: ValueKey(api!.token), api: api!, salir: _salir)
                : PanelInstalador(key: ValueKey(api!.token), api: api!, nombre: nombre, salir: _salir),
      );
}

class Ingreso extends StatefulWidget {
  const Ingreso({super.key, required this.servidor, required this.entrar});
  final String servidor;
  final Future<void> Function(Api, String, String) entrar;
  @override
  State<Ingreso> createState() => _IngresoState();
}

class _IngresoState extends State<Ingreso> {
  late final servidor = TextEditingController(text: widget.servidor);
  final correo = TextEditingController();
  final clave = TextEditingController();
  String error = '';
  bool enviando = false;

  @override
  void dispose() {
    servidor.dispose();
    correo.dispose();
    clave.dispose();
    super.dispose();
  }

  Future<void> _enviar() async {
    setState(() {
      error = '';
      enviando = true;
    });
    try {
      final api = Api(servidor.text.trim());
      final r = await api.pedir('login', {'correo': correo.text, 'clave': clave.text});
      api.token = r['token'] as String;
      final rol = r['rol'] as String;
      if (rol != 'admin' && rol != 'instalador') {
        await api.pedir('logout', {});
        throw ErrorApi('Esta app es para el personal de la empresa. Las familias usan la app SistemPersonal.');
      }
      await widget.entrar(api, rol, correo.text.trim());
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    } finally {
      if (mounted) setState(() => enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: ListView(shrinkWrap: true, padding: const EdgeInsets.all(24), children: [
              Image.asset('assets/logo.png', height: 96),
              const Text.rich(
                TextSpan(children: [
                  TextSpan(text: 'Sistem', style: TextStyle(color: azul)),
                  TextSpan(text: 'Personal', style: TextStyle(color: teal)),
                ]),
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800),
              ),
              const Text('Empresa · administradores e instaladores', textAlign: TextAlign.center, style: TextStyle(color: tenue)),
              const SizedBox(height: 24),
              TextField(
                  controller: correo,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Correo')),
              TextField(controller: clave, obscureText: true, decoration: const InputDecoration(labelText: 'Contraseña')),
              TextField(
                  controller: servidor,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(labelText: 'Dirección del servidor')),
              const SizedBox(height: 18),
              FilledButton(onPressed: enviando ? null : _enviar, child: Text(enviando ? 'Ingresando…' : 'Ingresar')),
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(error, textAlign: TextAlign.center, style: const TextStyle(color: rojo)),
              ),
            ]),
          ),
        ),
      );
}
