// Cliente de la API del sistema web. La app no guarda datos del paciente: todo viene del servidor.
import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;

class ErrorApi implements Exception {
  ErrorApi(this.mensaje, [this.estado]);
  final String mensaje;
  final int? estado;
  @override
  String toString() => mensaje;
}

class Api {
  Api(this.base, {this.token});
  // Un solo cliente para toda la app: reutiliza la conexión en vez de abrir una nueva por cada pedido (cada una cuesta
  // 0.2 s o más hacia la nube, y la cámara hace varios pedidos por segundo).
  static final http.Client _cliente = http.Client();
  final String base;
  String? token;

  Future<Map<String, dynamic>> pedir(String ruta, [Map<String, Object?>? cuerpo]) async {
    final url = Uri.parse('${base.replaceFirst(RegExp(r'/+$'), '')}/api/$ruta');
    final cabeceras = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    late final http.Response res;
    late final Map<String, dynamic> datos;
    try {
      res = await (cuerpo == null
              ? _cliente.get(url, headers: cabeceras)
              : _cliente.post(url, headers: cabeceras, body: jsonEncode(cuerpo)))
          .timeout(const Duration(seconds: 6));
      datos = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw ErrorApi('Sin conexión con el servidor');
    }
    if (res.statusCode != 200) throw ErrorApi('${datos['error'] ?? 'Error'}', res.statusCode);
    return datos;
  }

  /// Imagen (cámara en vivo). Nulo si todavía no hay cuadros; trae las cabeceras con la postura detectada.
  Future<({Uint8List bytes, Map<String, String> cabeceras})?> imagen(String ruta) async {
    final url = Uri.parse('${base.replaceFirst(RegExp(r'/+$'), '')}/api/$ruta');
    late final http.Response res;
    try {
      res = await _cliente.get(url, headers: {if (token != null) 'Authorization': 'Bearer $token'}).timeout(const Duration(seconds: 4));
    } catch (_) {
      throw ErrorApi('Sin conexión con el servidor');
    }
    if (res.statusCode == 204) return null;
    if (res.statusCode != 200) throw ErrorApi('No se pudo leer la imagen', res.statusCode);
    return (bytes: res.bodyBytes, cabeceras: res.headers);
  }

  /// Envía una imagen (por ejemplo un cuadro de la cámara de este celular).
  Future<void> enviarImagen(String ruta, Uint8List bytes, {Map<String, String> cabeceras = const {}}) async {
    final url = Uri.parse('${base.replaceFirst(RegExp(r'/+$'), '')}/api/$ruta');
    late final http.Response res;
    try {
      res = await _cliente
          .post(url, headers: {'Content-Type': 'image/jpeg', if (token != null) 'Authorization': 'Bearer $token', ...cabeceras}, body: bytes)
          .timeout(const Duration(seconds: 5));
    } catch (_) {
      throw ErrorApi('Sin conexión con el servidor');
    }
    if (res.statusCode != 200) throw ErrorApi('No se pudo enviar la imagen', res.statusCode);
  }
}
