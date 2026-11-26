import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'data/repository.dart';
import 'i18n/i18n.dart';
import 'screens/home_shell.dart';
import 'screens/lock_screen.dart';
import 'screens/onboarding/welcome_screen.dart';
import 'settings.dart';
import 'state/cart.dart';
import 'state/session.dart';
import 'sync/sync_engine.dart';
import 'theme.dart';

class AppServices {
  AppServices({required this.settings, required this.i18n, required this.repo, required this.sync, required this.session, required this.cart});
  final AppSettings settings;
  final I18n i18n;
  final Repository repo;
  final SyncEngine sync;
  final Session session;
  final Cart cart;
}

class IsokoApp extends StatefulWidget {
  const IsokoApp({super.key, required this.services});
  final AppServices services;

  @override
  State<IsokoApp> createState() => _IsokoAppState();
}

class _IsokoAppState extends State<IsokoApp> {
  final _navigator = GlobalKey<NavigatorState>();
  late Phase _phase = widget.services.session.phase;

  @override
  void initState() {
    super.initState();
    widget.services.session.addListener(_onSession);
  }

  // Locking, logging out or unlocking closes every open screen and dialog, so
  // nothing stays visible above the lock screen.
  void _onSession() {
    final phase = widget.services.session.phase;
    if (phase == _phase) return;
    _phase = phase;
    _navigator.currentState?.popUntil((r) => r.isFirst);
    if (phase != Phase.unlocked) widget.services.cart.clear();
  }

  @override
  void dispose() {
    widget.services.session.removeListener(_onSession);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final services = widget.services;
    return MultiProvider(
      providers: [
        Provider.value(value: services.settings),
        Provider.value(value: services.repo),
        ChangeNotifierProvider.value(value: services.i18n),
        ChangeNotifierProvider.value(value: services.sync),
        ChangeNotifierProvider.value(value: services.session),
        ChangeNotifierProvider.value(value: services.cart),
      ],
      child: MaterialApp(
        navigatorKey: _navigator,
        title: 'Isoko POS',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        home: const _Root(),
      ),
    );
  }
}

/// Shows onboarding, the lock screen or the app, depending on the session.
class _Root extends StatelessWidget {
  const _Root();

  @override
  Widget build(BuildContext context) {
    final phase = context.select<Session, Phase>((s) => s.phase);
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 250),
      child: switch (phase) {
        Phase.onboarding => const WelcomeScreen(key: ValueKey('welcome')),
        Phase.locked => const LockScreen(key: ValueKey('lock')),
        Phase.unlocked => const HomeShell(key: ValueKey('home')),
      },
    );
  }
}
