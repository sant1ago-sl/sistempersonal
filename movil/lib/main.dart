// SistemPersonal: app de la familia. La empresa usa el software web.
import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'alarma.dart';
import 'api.dart';
import 'camaras.dart';
import 'comun.dart';
import 'paginas.dart';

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

  @override
  void initState() {
    super.initState();
    final token = widget.preferencias.getString('token');
    if (token != null) {
      api = Api(widget.preferencias.getString('servidor') ?? _servidorPorDefecto, token: token);
    }
  }

  Future<void> _entrar(Api nueva) async {
    await widget.preferencias.setString('token', nueva.token!);
    await widget.preferencias.setString('servidor', nueva.base);
    setState(() => api = nueva);
  }

  Future<void> _salir() async {
    await widget.preferencias.remove('token');
    if (mounted) setState(() => api = null);
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'SistemPersonal',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: teal, primary: teal),
          scaffoldBackgroundColor: fondo,
          cardTheme: const CardThemeData(color: Colors.white, elevation: 0.5),
        ),
        home: api == null
            ? Ingreso(servidor: widget.preferencias.getString('servidor') ?? _servidorPorDefecto, entrar: _entrar)
            : Principal(key: ValueKey(api!.token), api: api!, salir: _salir),
      );
}

class Ingreso extends StatefulWidget {
  const Ingreso({super.key, required this.servidor, required this.entrar});
  final String servidor;
  final Future<void> Function(Api) entrar;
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
      if (r['rol'] != 'cliente') {
        await api.pedir('logout', {});
        throw ErrorApi('Esta app es para las familias. La empresa usa la versión web.');
      }
      await widget.entrar(api);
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
              const Text('Tecnología que cuida', textAlign: TextAlign.center, style: TextStyle(color: tenue)),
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

class Principal extends StatefulWidget {
  const Principal({super.key, required this.api, required this.salir});
  final Api api;
  final Future<void> Function() salir;
  @override
  State<Principal> createState() => _PrincipalState();
}

class _PrincipalState extends State<Principal> {
  final sirena = Sirena();
  final estacionesVivas = ValueNotifier<List<Mapa>>(const []);
  Timer? reloj;
  Mapa? datos;
  String error = '';
  bool pidiendo = false;
  bool conSonido = true;
  int pagina = 0;

  @override
  void initState() {
    super.initState();
    _actualizar();
    reloj = Timer.periodic(const Duration(seconds: 2), (_) => _actualizar());
  }

  @override
  void dispose() {
    reloj?.cancel();
    sirena.detener();
    estacionesVivas.dispose();
    super.dispose();
  }

  Future<void> _actualizar() async {
    if (pidiendo) return;
    pidiendo = true;
    try {
      final nuevos = await widget.api.pedir('yo');
      if (!mounted) return;
      setState(() {
        datos = nuevos;
        error = '';
      });
      sirena.actualizar(lista(nuevos['alertas']), conSonido: conSonido);
    } on ErrorApi catch (e) {
      if (!mounted) return;
      if (e.estado == 401) {
        await widget.salir();
      } else {
        setState(() => error = e.mensaje);
      }
    } finally {
      pidiendo = false;
    }
  }

  Future<void> _enviar(String ruta, [Mapa cuerpo = const {}]) async {
    try {
      await widget.api.pedir(ruta, cuerpo);
      await _actualizar();
    } on ErrorApi catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.mensaje)));
    }
  }

  void _simular(int estacion, String escenario) => _enviar('estaciones/$estacion/escenario', {'escenario': escenario});

  Future<void> _atenderTodas(List<Mapa> alertas) async {
    for (final a in alertas.where((a) => a['estado'] == 'abierta' && a['atendida_en'] == null)) {
      await _enviar('alertas/${a['id']}/atender');
    }
  }

  Future<void> _cerrarSesion() async {
    try {
      await widget.api.pedir('logout', {});
    } on ErrorApi {
      // Sin servidor igual se cierra la sesión en el teléfono.
    }
    await widget.salir();
  }

  @override
  Widget build(BuildContext context) {
    var estaciones = lista(datos?['estaciones']);
    // Sin conexión no se muestra el último dato como si fuera actual.
    if (error.isNotEmpty) estaciones = [for (final e in estaciones) {...e, 'conectada': false}];
    final alertas = lista(datos?['alertas']);
    final abiertas = alertas.where((a) => a['estado'] == 'abierta').length;
    // La pantalla de una cámara abierta sigue recibiendo los datos nuevos.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) estacionesVivas.value = estaciones;
    });

    return Scaffold(
      appBar: AppBar(
        backgroundColor: azul,
        foregroundColor: Colors.white,
        title: const Text('SistemPersonal'),
        actions: [
          IconButton(
            tooltip: conSonido ? 'Silenciar' : 'Activar sonido',
            icon: Icon(conSonido ? Icons.volume_up : Icons.volume_off),
            onPressed: () {
              setState(() => conSonido = !conSonido);
              sirena.actualizar(alertas, conSonido: conSonido);
            },
          ),
          IconButton(tooltip: 'Salir', icon: const Icon(Icons.logout), onPressed: _cerrarSesion),
        ],
      ),
      body: Column(children: [
        if (error.isNotEmpty)
          Container(
            width: double.infinity,
            color: ambar,
            padding: const EdgeInsets.all(8),
            child: Text('$error. No se están recibiendo datos ni alertas nuevas.',
                style: const TextStyle(color: Colors.white)),
          ),
        FranjaAlarma(
          estaciones: estaciones,
          alertas: alertas,
          atender: () => _atenderTodas(alertas),
          quitar: () {
            sirena.detener();
            _enviar('alarmas/quitar');
          },
        ),
        Expanded(
          child: datos == null
              ? const Center(child: CircularProgressIndicator())
              : switch (pagina) {
                  0 => PaginaPaciente(estaciones: estaciones, simular: _simular, orden: datos?['orden'] as Mapa?),
                  1 => PaginaCamaras(api: widget.api, estaciones: estacionesVivas, simular: _simular),
                  2 => PaginaAlertas(alertas: alertas, atender: (id) => _enviar('alertas/$id/atender')),
                  3 => PaginaReporte(api: widget.api),
                  _ => PaginaKit(
                      estaciones: estaciones, suscripciones: lista(datos!['suscripciones']), simular: _simular),
                },
        ),
      ]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: pagina,
        onDestinationSelected: (i) => setState(() => pagina = i),
        destinations: [
          const NavigationDestination(icon: Icon(Icons.favorite_outline), label: 'Paciente'),
          const NavigationDestination(icon: Icon(Icons.videocam_outlined), label: 'Cámaras'),
          NavigationDestination(
              icon: Badge(isLabelVisible: abiertas > 0, label: Text('$abiertas'), child: const Icon(Icons.notifications_none)),
              label: 'Alertas'),
          const NavigationDestination(icon: Icon(Icons.bar_chart), label: 'Reporte'),
          const NavigationDestination(icon: Icon(Icons.devices_other), label: 'Mi kit'),
        ],
      ),
    );
  }
}
