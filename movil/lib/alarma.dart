// Alarma del paciente: franja, sonido en bucle y vibración mientras haya una crítica sin atender.
import 'package:audioplayers/audioplayers.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'comun.dart';

class Sirena {
  // Código nativo de MainActivity.kt: respeta el volumen de alarma del usuario (con un mínimo) y vibra.
  static const _telefono = MethodChannel('sistempersonal/alarma');
  AudioPlayer? _bucle;
  AudioPlayer? _aviso;
  bool _vibrando = false;
  int _ultimaPreventiva = 0;

  // Fuera de Android (pruebas, navegador) el canal no existe y se ignora.
  void _pedir(String orden) => _telefono.invokeMethod<void>(orden).catchError((_) {});

  void actualizar(List<Mapa> alertas, {required bool conSonido}) {
    final pendientes = alertas.where((a) => a['estado'] == 'abierta' && a['atendida_en'] == null);
    final critica = pendientes.any((a) => a['severidad'] == 'critica');
    if (critica) {
      if (!_vibrando) {
        _vibrando = true;
        _pedir('vibrar');
      }
      if (conSonido) {
        _sonar();
      } else {
        _callar();
      }
    } else {
      detener();
    }
    var nueva = 0;
    for (final a in pendientes) {
      final id = a['id'] as int;
      if (a['severidad'] != 'critica' && id > nueva) nueva = id;
    }
    if (nueva > _ultimaPreventiva) {
      _ultimaPreventiva = nueva;
      if (!critica && conSonido) {
        _aviso ??= AudioPlayer();
        _aviso!.play(AssetSource('aviso.wav')).catchError((_) {});
      }
    }
  }

  void _sonar() {
    if (_bucle != null) return;
    final p = _bucle = AudioPlayer();
    _pedir('subirVolumen');
    _iniciar(p).catchError((_) {});
  }

  Future<void> _iniciar(AudioPlayer p) async {
    // Canal de alarma: no depende del volumen de música o videos.
    await p.setAudioContext(AudioContext(
        android: const AudioContextAndroid(
      usageType: AndroidUsageType.alarm,
      contentType: AndroidContentType.sonification,
      audioFocus: AndroidAudioFocus.gainTransient,
      stayAwake: true,
    )));
    await p.setReleaseMode(ReleaseMode.loop);
    // Si la alarma se quitó mientras se preparaba, no debe llegar a sonar.
    if (_bucle == p) await p.play(AssetSource('alarma.wav'), volume: 1);
  }

  void _callar() {
    if (_bucle == null) return;
    _bucle!.dispose().catchError((_) {});
    _bucle = null;
    _pedir('restaurarVolumen');
  }

  void detener() {
    _callar();
    if (_vibrando) {
      _vibrando = false;
      _pedir('pararVibracion');
    }
  }
}

const _titulos = {
  'pulso_elevado': 'Pulso elevado',
  'presion_elevada': 'Presión elevada',
  'febricula': 'Febrícula',
  'oxigeno_bajo': 'Oxígeno algo bajo',
  'infarto': 'Infarto (escenario simulado)',
  'paro': 'Paro cardiaco (escenario simulado)',
  'bradicardia': 'Pulso muy bajo',
  'hipoxia': 'Falta de oxígeno',
  'crisis_hipertensiva': 'Crisis de presión',
  'fiebre_alta': 'Fiebre alta',
};

class FranjaAlarma extends StatelessWidget {
  const FranjaAlarma({super.key, required this.estaciones, required this.alertas, required this.atender, required this.quitar});
  final List<Mapa> estaciones;
  final List<Mapa> alertas;
  final VoidCallback atender;
  final VoidCallback quitar;

  @override
  Widget build(BuildContext context) {
    final abiertas = alertas.where((a) => a['estado'] == 'abierta').toList();
    if (abiertas.isEmpty) return const SizedBox.shrink();
    final critica = abiertas.any((a) => a['severidad'] == 'critica');
    final pendiente = abiertas.any((a) => a['atendida_en'] == null);
    final motivos = <String>[
      if (abiertas.any((a) => a['sensor'] == 'caida')) 'Caída detectada',
    ];
    for (final e in estaciones.where((e) => e['tipo'] == 'simulador')) {
      if (abiertas.any((a) => a['estacion'] == e['nombre'] && a['serie'] == e['serie'])) {
        motivos.add(_titulos[e['escenario']] ?? 'Paciente fuera de rango');
      }
    }
    final titulo = critica ? 'ALARMA CRÍTICA' : 'AVISO PREVENTIVO';
    // Si un sensor ya está en nivel crítico no se repite su aviso preventivo.
    String clave(Mapa a) => '${a['serie']}|${a['estacion']}|${a['sensor']}';
    final enCritico = {for (final a in abiertas.where((a) => a['severidad'] == 'critica')) clave(a)};
    final mensajes = {
      for (final a in abiertas.where((a) => a['severidad'] == 'critica' || !enCritico.contains(clave(a))))
        '${a['estacion']}: ${a['mensaje']}'
    };
    final color = critica ? const Color(0xFFBE123C) : const Color(0xFFB45309);

    return Container(
      width: double.infinity,
      color: color,
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(motivos.isEmpty ? titulo : '$titulo · ${motivos.join(' + ')}',
            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text(mensajes.take(3).join('\n'), style: const TextStyle(color: Colors.white, fontSize: 12)),
        const SizedBox(height: 8),
        Wrap(spacing: 8, children: [
          if (pendiente)
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: color),
              onPressed: atender,
              child: const Text('Atender alarma'),
            ),
          OutlinedButton(
            style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70)),
            onPressed: quitar,
            child: const Text('Quitar alarma'),
          ),
        ]),
      ]),
    );
  }
}
