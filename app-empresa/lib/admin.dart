// App del administrador: resumen del negocio, instalaciones, clientes y caja.
// A propósito no muestra cámaras, alertas ni signos de los pacientes: eso es solo de cada familia.
import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'api.dart';
import 'comun.dart';

class PanelAdmin extends StatefulWidget {
  const PanelAdmin({super.key, required this.api, required this.salir});
  final Api api;
  final Future<void> Function() salir;
  @override
  State<PanelAdmin> createState() => _PanelAdminState();
}

class _PanelAdminState extends State<PanelAdmin> {
  Timer? reloj;
  Mapa? datos;
  String error = '';
  bool pidiendo = false;
  int pagina = 0;

  @override
  void initState() {
    super.initState();
    _traer();
    reloj = Timer.periodic(const Duration(seconds: 4), (_) => _traer());
  }

  @override
  void dispose() {
    reloj?.cancel();
    super.dispose();
  }

  Future<void> _traer() async {
    if (pidiendo) return;
    pidiendo = true;
    try {
      final nuevos = await widget.api.pedir('admin/tablero');
      if (mounted) {
        setState(() {
          datos = nuevos;
          error = '';
        });
      }
    } on ErrorApi catch (e) {
      if (!mounted) return;
      if (e.estado == 401 || e.estado == 403) {
        await widget.salir();
      } else {
        setState(() => error = e.mensaje);
      }
    } finally {
      pidiendo = false;
    }
  }

  Future<void> _nuevoCliente() async {
    final v = await pedirDatos(context, titulo: 'Nuevo cliente', boton: 'Registrar pago y crear orden', campos: const [
      ('nombre', 'Nombre completo', TextInputType.name),
      ('correo', 'Correo', TextInputType.emailAddress),
      ('direccion', 'Dirección de instalación', TextInputType.streetAddress),
    ]);
    if (v == null || !mounted) return;
    try {
      final r = await widget.api.pedir('admin/altas', {...v, 'cobroAutomatico': true});
      if (!mounted) return;
      await _credenciales('Orden de instalación creada',
          'Entrégale estos datos al cliente. La contraseña no se vuelve a mostrar.\n\nCorreo: ${r['correo']}\nContraseña: ${r['clave']}\nKit reservado: ${r['serie']}\n\nUn técnico debe instalar y activar los equipos; la suscripción empieza al terminar.');
      await _traer();
    } on ErrorApi catch (e) {
      if (mounted) aviso(context, e.mensaje, error: true);
    }
  }

  Future<void> _nuevoTecnico() async {
    final v = await pedirDatos(context, titulo: 'Nuevo técnico', boton: 'Crear', campos: const [
      ('nombre', 'Nombre completo', TextInputType.name),
      ('correo', 'Correo', TextInputType.emailAddress),
    ]);
    if (v == null || !mounted) return;
    try {
      final r = await widget.api.pedir('admin/instaladores', v);
      if (!mounted) return;
      await _credenciales('Técnico creado',
          'Entrégale estos datos. La contraseña no se vuelve a mostrar.\n\nCorreo: ${r['correo']}\nContraseña: ${r['clave']}');
      await _traer();
    } on ErrorApi catch (e) {
      if (mounted) aviso(context, e.mensaje, error: true);
    }
  }

  Future<void> _credenciales(String titulo, String texto) => showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(titulo),
          content: SelectableText(texto),
          actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Entendido'))],
        ),
      );

  Future<void> _asignar(Mapa orden, int tecnicoId) async {
    try {
      await widget.api.pedir('admin/ordenes/${orden['id']}/asignar', {'tecnicoId': tecnicoId});
      if (mounted) aviso(context, 'Técnico asignado');
      await _traer();
    } on ErrorApi catch (e) {
      if (mounted) aviso(context, e.mensaje, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = datos;
    const titulos = ['Resumen', 'Instalaciones', 'Clientes', 'Caja'];
    return Scaffold(
      appBar: AppBar(
        title: Text(titulos[pagina]),
        actions: [
          if (pagina == 1) IconButton(tooltip: 'Nuevo técnico', onPressed: d == null ? null : _nuevoTecnico, icon: const Icon(Icons.engineering)),
          IconButton(tooltip: 'Salir', onPressed: widget.salir, icon: const Icon(Icons.logout)),
        ],
      ),
      floatingActionButton: pagina == 1 && d != null
          ? FloatingActionButton.extended(onPressed: _nuevoCliente, icon: const Icon(Icons.person_add), label: const Text('Nuevo cliente'))
          : null,
      body: d == null
          ? Center(child: error.isEmpty ? const CircularProgressIndicator() : Text(error, style: const TextStyle(color: rojo)))
          : RefreshIndicator(
              onRefresh: _traer,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                if (error.isNotEmpty) Text(error, style: const TextStyle(color: rojo)),
                ...switch (pagina) {
                  0 => _resumen(d),
                  1 => _instalaciones(d),
                  2 => _clientes(d),
                  _ => _caja(d),
                },
              ]),
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: pagina,
        onDestinationSelected: (i) => setState(() => pagina = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard), label: 'Resumen'),
          NavigationDestination(icon: Icon(Icons.construction_outlined), selectedIcon: Icon(Icons.construction), label: 'Instalaciones'),
          NavigationDestination(icon: Icon(Icons.people_outline), selectedIcon: Icon(Icons.people), label: 'Clientes'),
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), selectedIcon: Icon(Icons.account_balance_wallet), label: 'Caja'),
        ],
      ),
    );
  }

  Widget _dato(String titulo, String valor, {Color color = azul, String? nota}) => Tarjeta(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(titulo, style: const TextStyle(color: tenue, fontSize: 13)),
          const SizedBox(height: 4),
          Text(valor, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 22)),
          if (nota != null) Text(nota, style: const TextStyle(color: tenue, fontSize: 12)),
        ]),
      );

  List<Widget> _resumen(Mapa d) {
    final r = d['resumen'] as Mapa;
    final ingresos = r['ingresos'] as num;
    final egresos = r['egresos'] as num;
    final saldo = ingresos - egresos;
    final pendientes = lista(d['ordenes']).where((o) => o['estado'] != 'completada').length;
    return [
      _dato('Saldo de caja', soles(saldo), color: saldo < 0 ? rojo : teal, nota: 'Ingresos ${soles(ingresos)} · egresos ${soles(egresos)}'),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: _dato('Clientes activos', '${r['clientesActivos']}', nota: 'de ${r['clientes']} registrados')),
        const SizedBox(width: 12),
        Expanded(child: _dato('Instalaciones por hacer', '$pendientes', color: pendientes > 0 ? ambar : azul)),
      ]),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: _dato('Cobrado este mes', soles(r['cobradoMes'] as num))),
        const SizedBox(width: 12),
        Expanded(child: _dato('Por cobrar', soles(r['porCobrar'] as num), nota: 'Atrasado ${soles(r['atrasado'] as num)}', color: (r['atrasado'] as num) > 0 ? rojo : azul)),
      ]),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: _dato('Equipos encendidos', '${r['equiposEncendidos']} de ${r['equipos']}', nota: '${r['sinSenal']} sin señal', color: (r['sinSenal'] as num) > 0 ? ambar : azul)),
        const SizedBox(width: 12),
        Expanded(child: _dato('Cobranza', '${r['cobranza']} %', nota: 'de cuotas vencidas pagadas')),
      ]),
      const Padding(
        padding: EdgeInsets.all(8),
        child: Text('Montos sin IGV. Datos de demostración.', style: TextStyle(color: tenue, fontSize: 12)),
      ),
    ];
  }

  List<Widget> _instalaciones(Mapa d) {
    final ordenes = lista(d['ordenes']);
    final tecnicos = lista(d['instaladores']);
    if (ordenes.isEmpty) return [const Tarjeta(child: Text('Aún no hay órdenes. Crea un cliente con el botón de abajo.'))];
    return [
      Text('${tecnicos.length} técnico(s) con acceso a su app', style: const TextStyle(color: tenue)),
      const SizedBox(height: 8),
      for (final o in ordenes)
        Tarjeta(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text('${o['cliente']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
              Etiqueta('${o['estado']}'),
            ]),
            Text('${o['direccion']}', style: const TextStyle(color: tenue)),
            const SizedBox(height: 6),
            Text('Kit ${o['serie']} · equipos listos ${o['listos']} de ${o['total']}'),
            const SizedBox(height: 6),
            if (o['estado'] == 'pendiente')
              DropdownButtonFormField<int>(
                initialValue: o['tecnico_id'] as int?,
                decoration: const InputDecoration(labelText: 'Técnico asignado', isDense: true),
                items: [for (final t in tecnicos) DropdownMenuItem(value: t['id'] as int, child: Text('${t['nombre']}'))],
                onChanged: (id) => id == null ? null : _asignar(o, id),
              )
            else
              Text('Técnico: ${o['tecnico'] ?? 'sin asignar'}', style: const TextStyle(color: tenue)),
          ]),
        ),
    ];
  }

  List<Widget> _clientes(Mapa d) {
    final clientes = lista(d['clientes']);
    if (clientes.isEmpty) return [const Tarjeta(child: Text('Aún no hay clientes.'))];
    return [
      for (final c in clientes)
        Tarjeta(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text('${c['nombre']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
              Etiqueta('${c['suscripcion']}'),
            ]),
            Text('${c['correo']}', style: const TextStyle(color: tenue)),
            const SizedBox(height: 6),
            Text('Pagado ${soles(c['pagado'] as num)} · pendiente ${soles(c['pendiente'] as num)}'),
            Text('Equipos encendidos ${c['encendidos']} de ${c['equipos']}', style: const TextStyle(color: tenue)),
          ]),
        ),
    ];
  }

  List<Widget> _caja(Mapa d) {
    final movimientos = lista(d['movimientos']);
    if (movimientos.isEmpty) return [const Tarjeta(child: Text('Aún no hay movimientos.'))];
    return [
      for (final m in movimientos)
        Tarjeta(
          child: Row(children: [
            Icon(m['tipo'] == 'ingreso' ? Icons.south_west : Icons.north_east, color: m['tipo'] == 'ingreso' ? teal : rojo),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${m['concepto']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                Text('${fechaCorta('${m['fecha']}')} · ${m['categoria']}${m['cliente'] != null ? ' · ${m['cliente']}' : ''}',
                    style: const TextStyle(color: tenue, fontSize: 12)),
              ]),
            ),
            Text(soles(m['tipo'] == 'ingreso' ? m['monto'] as num : -(m['monto'] as num)),
                style: TextStyle(fontWeight: FontWeight.w700, color: m['tipo'] == 'ingreso' ? teal : rojo)),
          ]),
        ),
    ];
  }
}
