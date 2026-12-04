// App del instalador: toma una orden, instala y activa los equipos, y la completa.
// No muestra lecturas, alertas ni cámaras del cliente: solo si cada equipo ya está enviando datos.
import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'api.dart';
import 'comun.dart';

/// Pide las órdenes cada 2 s y avisa cuando se pierde la sesión.
mixin _Sondeo<T extends StatefulWidget> on State<T> {
  Timer? _reloj;
  bool _pidiendo = false;
  String error = '';

  Api get api;
  Future<void> Function() get salirDeLaApp;
  Future<void> alLlegar(Mapa datos);

  @override
  void initState() {
    super.initState();
    _traer();
    _reloj = Timer.periodic(const Duration(seconds: 2), (_) => _traer());
  }

  @override
  void dispose() {
    _reloj?.cancel();
    super.dispose();
  }

  Future<void> _traer() async {
    if (_pidiendo) return;
    _pidiendo = true;
    try {
      final datos = await api.pedir('instalador/ordenes');
      if (!mounted) return;
      await alLlegar(datos);
      setState(() => error = '');
    } on ErrorApi catch (e) {
      if (!mounted) return;
      if (e.estado == 401 || e.estado == 403) {
        await salirDeLaApp();
      } else {
        setState(() => error = e.mensaje);
      }
    } finally {
      _pidiendo = false;
    }
  }

  Future<void> refrescar() => _traer();
}

class PanelInstalador extends StatefulWidget {
  const PanelInstalador({super.key, required this.api, required this.nombre, required this.salir});
  final Api api;
  final String nombre;
  final Future<void> Function() salir;
  @override
  State<PanelInstalador> createState() => _PanelInstaladorState();
}

class _PanelInstaladorState extends State<PanelInstalador> with _Sondeo<PanelInstalador> {
  List<Mapa>? ordenes;

  @override
  Api get api => widget.api;
  @override
  Future<void> Function() get salirDeLaApp => widget.salir;
  @override
  Future<void> alLlegar(Mapa datos) async => ordenes = lista(datos['ordenes']);

  Widget _seccion(String titulo, List<Mapa> items) {
    if (items.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(4, 12, 4, 8),
        child: Text(titulo, style: const TextStyle(fontWeight: FontWeight.w800, color: azul, fontSize: 16)),
      ),
      for (final o in items)
        Tarjeta(
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute<void>(
              builder: (_) => OrdenDetalle(api: widget.api, ordenId: o['id'] as int, salir: widget.salir),
            ),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text('${o['cliente']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
              Etiqueta('${o['estado']}'),
            ]),
            const SizedBox(height: 4),
            Text('${o['direccion']}', style: const TextStyle(color: tenue)),
            const SizedBox(height: 8),
            Text('Kit ${o['serie']} · equipos listos ${o['listos']} de ${o['total']}'),
          ]),
        ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final todas = ordenes;
    final enCurso = todas?.where((o) => o['estado'] == 'en curso').toList() ?? [];
    final pendientes = todas?.where((o) => o['estado'] == 'pendiente').toList() ?? [];
    final hechas = todas?.where((o) => o['estado'] == 'completada').toList() ?? [];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mis instalaciones'),
        actions: [IconButton(tooltip: 'Salir', onPressed: widget.salir, icon: const Icon(Icons.logout))],
      ),
      body: todas == null
          ? Center(child: error.isEmpty ? const CircularProgressIndicator() : Text(error, style: const TextStyle(color: rojo)))
          : ListView(padding: const EdgeInsets.all(16), children: [
              if (error.isNotEmpty) Text(error, style: const TextStyle(color: rojo)),
              if (todas.isEmpty) const Tarjeta(child: Text('No tienes instalaciones por ahora.')),
              _seccion('En curso', enCurso),
              _seccion('Por hacer', pendientes),
              _seccion('Completadas', hechas),
            ]),
    );
  }
}

class OrdenDetalle extends StatefulWidget {
  const OrdenDetalle({super.key, required this.api, required this.ordenId, required this.salir});
  final Api api;
  final int ordenId;
  final Future<void> Function() salir;
  @override
  State<OrdenDetalle> createState() => _OrdenDetalleState();
}

class _OrdenDetalleState extends State<OrdenDetalle> with _Sondeo<OrdenDetalle> {
  Mapa? orden;
  bool ocupado = false;

  @override
  Api get api => widget.api;
  @override
  Future<void> Function() get salirDeLaApp => widget.salir;
  @override
  Future<void> alLlegar(Mapa datos) async {
    orden = lista(datos['ordenes']).where((o) => o['id'] == widget.ordenId).firstOrNull;
  }

  Future<void> _hacer(String ruta, {String? exito, bool cerrar = false}) async {
    setState(() => ocupado = true);
    try {
      await widget.api.pedir('instalador/ordenes/${widget.ordenId}/$ruta', {});
      if (!mounted) return;
      if (exito != null) aviso(context, exito);
      await refrescar();
      if (cerrar && mounted) Navigator.pop(context);
    } on ErrorApi catch (e) {
      if (mounted) aviso(context, e.mensaje, error: true);
    } finally {
      if (mounted) setState(() => ocupado = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = orden;
    if (o == null) {
      return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    }
    final estado = o['estado'] as String;
    final equipos = lista(o['equipos']);
    final listos = o['listos'] as int;
    final total = o['total'] as int;
    final trabajando = estado == 'en curso';
    return Scaffold(
      appBar: AppBar(title: Text('${o['cliente']}')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Tarjeta(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const Expanded(child: Text('Instalación', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
              Etiqueta(estado),
            ]),
            const SizedBox(height: 8),
            Text('${o['direccion']}'),
            Text('Kit ${o['serie']}', style: const TextStyle(color: tenue)),
            const SizedBox(height: 12),
            LinearProgressIndicator(value: total == 0 ? 0 : listos / total, color: teal, backgroundColor: fondo),
            const SizedBox(height: 4),
            Text('$listos de $total equipos enviando datos', style: const TextStyle(color: tenue)),
          ]),
        ),
        if (estado == 'pendiente')
          FilledButton.icon(
            onPressed: ocupado ? null : () => _hacer('tomar', exito: 'Orden tomada. Ya puedes activar los equipos.'),
            icon: const Icon(Icons.play_arrow),
            label: const Text('Tomar esta instalación'),
          ),
        if (estado == 'completada') const Tarjeta(child: Text('Instalación completada. La suscripción del cliente ya empezó.')),
        if (estado != 'completada') ...[
          const Padding(
            padding: EdgeInsets.fromLTRB(4, 16, 4, 8),
            child: Text('Equipos del kit', style: TextStyle(fontWeight: FontWeight.w800, color: azul, fontSize: 16)),
          ),
          if (!trabajando) const Padding(padding: EdgeInsets.only(bottom: 8), child: Text('Toma la orden para activar los equipos.', style: TextStyle(color: tenue))),
          for (final e in equipos)
            Tarjeta(
              child: Row(children: [
                Icon(switch (e['tipo']) { 'camara' => Icons.videocam, 'simulador' => Icons.monitor_heart, _ => Icons.sensors }, color: azul),
                const SizedBox(width: 12),
                Expanded(child: Text('${e['nombre']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                if (e['estado'] == 'por activar' && trabajando)
                  FilledButton(
                    onPressed: ocupado ? null : () => _hacer('equipos/${e['id']}/activar'),
                    child: const Text('Activar'),
                  )
                else
                  Etiqueta('${e['estado']}'),
              ]),
            ),
          if (trabajando) ...[
            OutlinedButton.icon(
              onPressed: ocupado || listos == total && equipos.every((e) => e['estado'] != 'por activar')
                  ? null
                  : () => _hacer('activar-todos', exito: 'Equipos activados'),
              icon: const Icon(Icons.power_settings_new),
              label: const Text('Activar todos los equipos'),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: azul),
              onPressed: ocupado || listos != total
                  ? null
                  : () => _hacer('completar', exito: 'Instalación completada', cerrar: true),
              icon: const Icon(Icons.check_circle),
              label: const Text('Completar instalación'),
            ),
            if (listos != total)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text('Se puede completar cuando todos los equipos estén en línea.', style: TextStyle(color: tenue)),
              ),
          ],
        ],
        if (error.isNotEmpty) Text(error, style: const TextStyle(color: rojo)),
      ]),
    );
  }
}
