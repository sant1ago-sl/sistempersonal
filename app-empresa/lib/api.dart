// Cliente de la API del servidor. La app no guarda datos: todo viene del servidor.
import 'dart:convert';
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
              ? http.get(url, headers: cabeceras)
              : http.post(url, headers: cabeceras, body: jsonEncode(cuerpo)))
          .timeout(const Duration(seconds: 6));
      datos = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw ErrorApi('Sin conexión con el servidor');
    }
    if (res.statusCode != 200) throw ErrorApi('${datos['error'] ?? 'Error'}', res.statusCode);
    return datos;
  }
}
