// Pantallas de la familia: paciente, alertas, reporte y kit.
import 'package:material_ui/material_ui.dart';
import 'api.dart';
import 'comun.dart';

const _situaciones = {
  'Preventivas': {
    'pulso_elevado': 'Pulso elevado',
    'presion_elevada': 'Presión elevada',
    'febricula': 'Febrícula',
    'oxigeno_bajo': 'Oxígeno algo bajo',
  },
  'Críticas': {
    'infarto': 'Infarto',
    'paro': 'Paro cardiaco',
    'bradicardia': 'Pulso muy bajo',
    'hipoxia': 'Falta de oxígeno',
    'crisis_hipertensiva': 'Crisis de presión',
    'fiebre_alta': 'Fiebre alta',
  },
};

class PaginaPaciente extends StatelessWidget {
  const PaginaPaciente({super.key, required this.estaciones, required this.simular, this.orden});
  final List<Mapa> estaciones;
  /// Instalación pendiente o en curso, si el kit todavía no se activó.
  final Mapa? orden;
  final void Function(int estacion, String escenario) simular;

  Widget _signo(Mapa e, Mapa s) {
    final valor = ultimo(e, s);
    return Tarjeta(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text('${s['nombre']}', style: const TextStyle(color: tenue, fontWeight: FontWeight.w600)),
          Text.rich(TextSpan(children: [
            TextSpan(
                text: num_(valor, s['decimales'] as int),
                style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: colorNivel(valor, s))),
            TextSpan(text: ' ${s['unidad']}', style: const TextStyle(color: tenue)),
          ])),
        ]),
        if (e['apagado'] != true)
          Tendencia([for (final p in lista(s['serie'])) (p['valor'] as num).toDouble()],
              regla: s['regla'], preventiva: s['preventiva']),
      ]),
    );
  }

  Widget _boton(Mapa e, String escenario, String texto, Color color) {
    final activo = e['escenario'] == escenario;
    return OutlinedButton(
      style: OutlinedButton.styleFrom(
        foregroundColor: activo ? Colors.white : color,
        backgroundColor: activo ? color : null,
        side: BorderSide(color: color.withValues(alpha: 0.5)),
      ),
      onPressed: e['apagado'] == true || e['escenario'] == null ? null : () => simular(e['id'] as int, escenario),
      child: Text(texto),
    );
  }

  @override
  Widget build(BuildContext context) {
    final paciente = estaciones.where((e) => e['tipo'] == 'simulador').firstOrNull;
    if (paciente == null) {
      final o = orden;
      if (o != null) {
        final enCurso = o['estado'] == 'en curso';
        return ListView(padding: const EdgeInsets.all(12), children: [
          Tarjeta(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Su instalación', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: azul)),
              const SizedBox(height: 6),
              Text(enCurso
                  ? 'El técnico ya está instalando y activando los equipos.'
                  : 'Su pago está registrado. Un técnico irá a instalar y activar los equipos.'),
              const SizedBox(height: 6),
              Text('${o['direccion']} · kit ${o['serie']}', style: const TextStyle(color: tenue)),
            ]),
          ),
        ]);
      }
      return const Center(child: Text('Aún no tiene un kit vinculado. Vincúlelo desde la web.'));
    }
    final (texto, color) = estadoEstacion(paciente);
    return ListView(padding: const EdgeInsets.all(12), children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        const Text('Paciente en vivo', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: azul)),
        Etiqueta(texto, color),
      ]),
      const Text('Datos simulados. No es un dispositivo médico.', style: TextStyle(color: tenue, fontSize: 12)),
      const SizedBox(height: 10),
      if (paciente['apagado'] == true)
        const Tarjeta(child: Text('EQUIPO APAGADO\nLa empresa lo desactivó: no envía datos ni genera alertas.')),
      for (final s in lista(paciente['sensores'])) _signo(paciente, s),
      Tarjeta(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Simulación (solo demo)', style: TextStyle(fontWeight: FontWeight.w800)),
          Wrap(spacing: 6, children: [_boton(paciente, 'normal', 'Paciente estable', teal)]),
          for (final MapEntry(key: grupo, value: opciones) in _situaciones.entries) ...[
            const SizedBox(height: 8),
            Text(grupo, style: const TextStyle(color: tenue, fontSize: 12)),
            Wrap(spacing: 6, children: [
              for (final MapEntry(key: valor, value: nombre) in opciones.entries)
                _boton(paciente, valor, nombre, grupo == 'Críticas' ? rojo : ambar),
            ]),
          ],
        ]),
      ),
    ]);
  }
}

class PaginaAlertas extends StatelessWidget {
  const PaginaAlertas({super.key, required this.alertas, required this.atender});
  final List<Mapa> alertas;
  final void Function(int id) atender;

  @override
  Widget build(BuildContext context) {
    if (alertas.isEmpty) return const Center(child: Text('Sin alertas registradas.'));
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: alertas.length,
      itemBuilder: (_, i) {
        final a = alertas[i];
        final abierta = a['estado'] == 'abierta';
        final critica = a['severidad'] == 'critica';
        return Tarjeta(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Etiqueta(abierta ? (critica ? 'Crítica' : 'Preventiva') : 'Normalizada',
                  abierta ? (critica ? rojo : ambar) : teal),
              if (a['atendida_en'] == null)
                TextButton(onPressed: () => atender(a['id'] as int), child: const Text('Atender'))
              else
                Text('Atendida ${hora(a['atendida_en'] as int)}', style: const TextStyle(color: tenue, fontSize: 12)),
            ]),
            const SizedBox(height: 4),
            Text('${a['mensaje']}', style: const TextStyle(fontWeight: FontWeight.w700)),
            Text('${a['estacion']} · ${fechaHora(a['fecha'] as int)}', style: const TextStyle(color: tenue, fontSize: 12)),
          ]),
        );
      },
    );
  }
}

class PaginaReporte extends StatefulWidget {
  const PaginaReporte({super.key, required this.api});
  final Api api;
  @override
  State<PaginaReporte> createState() => _PaginaReporteState();
}

class _PaginaReporteState extends State<PaginaReporte> {
  int dias = 7;
  late Future<Mapa> reporte = _pedir();

  Future<Mapa> _pedir() => widget.api.pedir('reporte?dias=$dias');

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(12), children: [
        const Text('Reporte para el médico', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: azul)),
        const SizedBox(height: 8),
        SegmentedButton<int>(
          segments: const [
            ButtonSegment(value: 7, label: Text('Semana')),
            ButtonSegment(value: 30, label: Text('Mes')),
            ButtonSegment(value: 90, label: Text('3 meses')),
          ],
          selected: {dias},
          onSelectionChanged: (v) => setState(() {
            dias = v.first;
            reporte = _pedir();
          }),
        ),
        const SizedBox(height: 10),
        FutureBuilder<Mapa>(
          future: reporte,
          builder: (_, r) {
            if (r.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            if (r.hasError) return Text('${r.error}');
            final datos = r.data!;
            final alertas = lista(datos['alertas']);
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final s in lista(datos['signos'])) _resumen(s),
              Tarjeta(
                  child: Text('Alertas del periodo (últimas 100 como máximo en pantalla): ${alertas.length}\n'
                      'Críticas: ${alertas.where((a) => a['severidad'] == 'critica').length}')),
              const Text('Para imprimir o descargar en PDF o CSV, use la versión web.',
                  style: TextStyle(color: tenue, fontSize: 12)),
            ]);
          },
        ),
      ]);

  Widget _resumen(Mapa s) {
    final d = s['decimales'] as int;
    final r = s['resumen'] as Map?;
    Widget dato(String nombre, num? v) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(nombre, style: const TextStyle(color: tenue, fontSize: 12)),
            Text(num_(v, d), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          ]),
        );
    return Tarjeta(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${s['nombre']} (${s['unidad']})', style: const TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Row(children: [
          dato('Mínimo', r?['minimo'] as num?),
          dato('Promedio', r?['promedio'] as num?),
          dato('Máximo', r?['maximo'] as num?),
        ]),
        Tendencia([for (final p in lista(s['dias'])) (p['promedio'] as num).toDouble()],
            regla: s['regla'], preventiva: s['preventiva']),
        const Text('Promedio diario', style: TextStyle(color: tenue, fontSize: 11)),
      ]),
    );
  }
}

class PaginaKit extends StatelessWidget {
  const PaginaKit({super.key, required this.estaciones, required this.suscripciones, required this.simular});
  final List<Mapa> estaciones;
  final List<Mapa> suscripciones;
  final void Function(int estacion, String escenario) simular;

  Widget _equipo(Mapa e) {
    final (texto, color) = estadoEstacion(e);
    final camara = e['tipo'] == 'camara';
    final detalle = camara
        ? 'Sensor de caídas · video en la web'
        : lista(e['sensores']).map((s) => '${s['nombre']} ${num_(ultimo(e, s), s['decimales'] as int)} ${s['unidad']}').join(' · ');
    final encendible = e['apagado'] != true && e['escenario'] != null;
    final alterado = camara ? 'caida' : 'falla';
    return Tarjeta(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Flexible(child: Text('${e['nombre']}', style: const TextStyle(fontWeight: FontWeight.w700))),
          Etiqueta(texto, color),
        ]),
        Text(detalle, style: const TextStyle(color: tenue, fontSize: 13)),
        Wrap(spacing: 6, children: [
          TextButton(
              onPressed: encendible ? () => simular(e['id'] as int, 'normal') : null,
              child: const Text('Normal')),
          TextButton(
              style: TextButton.styleFrom(foregroundColor: rojo),
              onPressed: encendible ? () => simular(e['id'] as int, alterado) : null,
              child: Text(camara ? 'Simular caída' : 'Sobrecalentamiento')),
        ]),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final x = suscripciones.firstOrNull;
    final cuotas = lista(x?['cuotas']);
    final siguiente = cuotas.where((c) => c['pagada_en'] == null).firstOrNull;
    return ListView(padding: const EdgeInsets.all(12), children: [
      const Text('Mi kit', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: azul)),
      const SizedBox(height: 8),
      for (final e in estaciones.where((e) => e['tipo'] != 'simulador')) _equipo(e),
      if (x != null)
        Tarjeta(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              const Text('Mi suscripción', style: TextStyle(fontWeight: FontWeight.w800)),
              Etiqueta('${x['estado']}', x['estado'] == 'activa' ? teal : ambar),
            ]),
            Text('Cuotas pagadas: ${cuotas.where((c) => c['pagada_en'] != null).length} de ${cuotas.length}'),
            if (siguiente != null)
              Text('Próximo pago: ${soles(siguiente['monto'] as num)} · ${fechaCorta(siguiente['vence'] as String)}'),
            const Text('Montos sin IGV', style: TextStyle(color: tenue, fontSize: 12)),
          ]),
        ),
    ]);
  }
}
