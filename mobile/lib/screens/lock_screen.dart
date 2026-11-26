import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../data/models.dart';
import '../data/repository.dart';
import '../state/session.dart';
import '../theme.dart';
import '../widgets/pin_pad.dart';
import '../widgets/ui.dart';
import 'onboarding/forgot_pin_screen.dart';

/// PIN entry. Five wrong attempts lock entry for 30 seconds.
class LockScreen extends StatefulWidget {
  const LockScreen({super.key});

  @override
  State<LockScreen> createState() => _LockScreenState();
}

class _LockScreenState extends State<LockScreen> {
  List<User> _users = [];
  User? _selected;
  String? _error;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _load();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      final until = context.read<Session>().lockedUntil;
      if (until != null && mounted) setState(() {});
    });
  }

  Future<void> _load() async {
    final users = await context.read<Repository>().listUsers();
    if (!mounted) return;
    setState(() {
      _users = users;
      _selected = users.isEmpty ? null : users.first;
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _onPin(String pin) async {
    final session = context.read<Session>();
    final user = _selected;
    if (user == null) return;
    final ok = await session.unlock(user.id, pin);
    if (ok || !mounted) return;
    final left = Session.maxAttempts - session.failedAttempts;
    setState(() => _error = session.lockedUntil != null ? context.tr('lock.tooMany') : context.tr('lock.wrongPin', {'count': left}));
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final until = session.lockedUntil;
    final waiting = until != null && DateTime.now().isBefore(until);
    final seconds = waiting ? until.difference(DateTime.now()).inSeconds + 1 : 0;

    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(20, 32, 20, 20), children: [
          const Center(child: CircleAvatar(radius: 32, backgroundColor: Brand.primary, child: Icon(Icons.storefront, color: Colors.white, size: 32))),
          const SizedBox(height: 12),
          Text(session.shop?.shopName ?? '', textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(
            _selected == null ? context.t('lock.enterPin') : context.t('lock.enterPinFor', {'name': _selected!.fullName}),
            textAlign: TextAlign.center,
            style: const TextStyle(color: Brand.muted),
          ),
          if (_users.length > 1) ...[
            const SizedBox(height: 16),
            SizedBox(
              height: 44,
              child: ListView(scrollDirection: Axis.horizontal, children: [
                for (final u in _users)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(u.fullName),
                      selected: _selected?.id == u.id,
                      selectedColor: Brand.primarySoft,
                      onSelected: (_) => setState(() {
                        _selected = u;
                        _error = null;
                      }),
                    ),
                  ),
              ]),
            ),
          ],
          const SizedBox(height: 24),
          PinPad(
            onCompleted: _onPin,
            enabled: !waiting,
            error: waiting ? context.t('lock.tryAgainIn', {'s': seconds}) : _error,
          ),
          const SizedBox(height: 8),
          if (_selected?.isOwner ?? false)
            TextButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const ForgotPinScreen())),
              child: Text(context.t('lock.forgot')),
            )
          else if (_selected != null)
            Padding(
              padding: const EdgeInsets.all(8),
              child: Text(context.t('lock.askOwner'), textAlign: TextAlign.center, style: const TextStyle(color: Brand.muted)),
            ),
        ]),
      ),
    );
  }
}
