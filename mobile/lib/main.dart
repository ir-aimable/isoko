import 'dart:async';
import 'dart:ui' show PlatformDispatcher;

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'data/database.dart';
import 'data/repository.dart';
import 'i18n/i18n.dart';
import 'settings.dart';
import 'state/cart.dart';
import 'state/session.dart';
import 'sync/api_client.dart';
import 'sync/sync_engine.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const BootApp());
}

/// Opens the database and loads settings, showing a splash meanwhile (and a retry on failure).
class BootApp extends StatefulWidget {
  const BootApp({super.key});

  @override
  State<BootApp> createState() => _BootAppState();
}

class _BootAppState extends State<BootApp> {
  AppServices? _services;
  Object? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_boot());
  }

  Future<void> _boot() async {
    setState(() => _error = null);
    try {
      final prefs = await SharedPreferences.getInstance();
      final settings = AppSettings(prefs);
      final device = AppLanguage.fromCode(PlatformDispatcher.instance.locale.languageCode);
      final i18n = await I18n.load(initial: settings.language ?? device ?? AppLanguage.en);
      final repo = Repository(await openShopDatabase());
      final online = Connectivity().onConnectivityChanged.map((r) => r.any((c) => c != ConnectivityResult.none));
      final sync = SyncEngine(repo: repo, api: ApiClient(baseUrl: settings.apiUrl), online: online);
      final session = Session(repo: repo, sync: sync);
      await session.init();
      await sync.start();
      setState(() => _services = AppServices(settings: settings, i18n: i18n, repo: repo, sync: sync, session: session, cart: Cart()));
    } catch (e) {
      setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _services;
    if (s != null) return IsokoApp(services: s);
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      home: Scaffold(
        backgroundColor: const Color(0xFF0B6E4F),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.storefront, size: 72, color: Colors.white),
              const SizedBox(height: 16),
              const Text('Isoko POS', style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
              const SizedBox(height: 24),
              if (_error == null)
                const CircularProgressIndicator(color: Colors.white)
              else ...[
                Text('$_error', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white)),
                const SizedBox(height: 16),
                OutlinedButton(
                  onPressed: _boot,
                  style: OutlinedButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size(160, 48)),
                  child: const Text('Try again'),
                ),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}
