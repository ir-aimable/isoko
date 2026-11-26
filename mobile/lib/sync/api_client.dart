import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

/// The server answered with an error.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);
  final int status;
  final String code;
  final String message;
  @override
  String toString() => 'ApiException($status $code: $message)';
}

/// The server could not be reached (no internet, server asleep, wrong address).
class NetworkException implements Exception {
  NetworkException(this.cause);
  final Object cause;
  @override
  String toString() => 'NetworkException($cause)';
}

class ApiClient {
  ApiClient({required this.baseUrl, http.Client? client, this.timeout = const Duration(seconds: 30)})
      : _http = client ?? http.Client();

  String baseUrl;
  final http.Client _http;
  final Duration timeout;

  Uri _uri(String path, [Map<String, String>? query]) {
    final base = baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl;
    return Uri.parse('$base$path').replace(queryParameters: query);
  }

  Future<Map<String, dynamic>> _send(String method, String path, {Object? body, String? token, Map<String, String>? query}) async {
    final req = http.Request(method, _uri(path, query));
    req.headers['content-type'] = 'application/json';
    if (token != null) req.headers['authorization'] = 'Bearer $token';
    if (body != null) req.body = jsonEncode(body);
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(timeout));
    } on SocketException catch (e) {
      throw NetworkException(e);
    } on TimeoutException catch (e) {
      throw NetworkException(e);
    } on http.ClientException catch (e) {
      throw NetworkException(e);
    } on HandshakeException catch (e) {
      throw NetworkException(e);
    }
    Map<String, dynamic> data;
    try {
      data = res.body.isEmpty ? <String, dynamic>{} : jsonDecode(res.body) as Map<String, dynamic>;
    } on FormatException {
      // A proxy or a sleeping host answered with HTML.
      throw NetworkException('Unexpected response (${res.statusCode})');
    }
    if (res.statusCode >= 400) {
      throw ApiException(res.statusCode, (data['code'] as String?) ?? 'HTTP_${res.statusCode}', (data['error'] as String?) ?? 'Request failed');
    }
    return data;
  }

  Future<bool> phoneAvailable(String phone) async =>
      (await _send('POST', '/api/auth/phone-check', body: {'phone': phone}))['available'] == true;

  Future<Map<String, dynamic>> register({required Map<String, Object?> shop, required Map<String, Object?> owner, required String pin}) =>
      _send('POST', '/api/auth/register', body: {'shop': shop, 'owner': owner, 'pin': pin});

  Future<Map<String, dynamic>> login({required String phone, required String pin, String? userId}) =>
      _send('POST', '/api/auth/login', body: {'phone': phone, 'pin': pin, 'userId': ?userId});

  Future<Map<String, dynamic>> recover({required String phone, required String recoveryCode, required String newPin, required String newRecoveryHash}) =>
      _send('POST', '/api/auth/recover', body: {'phone': phone, 'recoveryCode': recoveryCode, 'newPin': newPin, 'newRecoveryHash': newRecoveryHash});

  Future<Map<String, dynamic>> push(String token, List<Map<String, Object?>> changes) =>
      _send('POST', '/api/sync/push', token: token, body: {'changes': changes});

  Future<Map<String, dynamic>> pull(String token, int since, {int limit = 500}) =>
      _send('GET', '/api/sync/pull', token: token, query: {'since': '$since', 'limit': '$limit'});
}
