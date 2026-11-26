import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/phone.dart';
import '../../logic/pin.dart';
import '../../logic/recovery.dart';
import '../../state/session.dart';
import '../../sync/api_client.dart';
import '../../sync/sync_engine.dart';
import '../../theme.dart';
import '../../widgets/pin_pad.dart';
import '../../widgets/ui.dart';
import 'recovery_code_screen.dart';
import 'register_screen.dart';

/// The shop owner forgot the PIN: the recovery code sets a new one.
///
/// A shop that is backed up is reset in the cloud (needs internet), so every
/// phone and the server agree on the new PIN. A shop that has never been backed
/// up is reset on this phone alone.
class ForgotPinScreen extends StatefulWidget {
  const ForgotPinScreen({super.key, this.phone});
  final String? phone;

  @override
  State<ForgotPinScreen> createState() => _ForgotPinScreenState();
}

class _ForgotPinScreenState extends State<ForgotPinScreen> {
  late final _phone = TextEditingController(text: widget.phone ?? '');
  final _code = TextEditingController();
  Shop? _localShop;
  bool _registered = false;
  bool _loaded = false;
  int _step = 0;
  String? _newPin;
  String? _error;
  int _wrongCodes = 0;
  DateTime? _waitUntil;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = context.read<Repository>();
    final shop = await repo.getShop();
    final registered = await repo.getMeta('cloud_registered') == '1';
    if (!mounted) return;
    setState(() {
      _localShop = shop;
      _registered = registered;
      _loaded = true;
    });
  }

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    super.dispose();
  }

  void _toPinStep() {
    final phoneOk = _localShop != null || normalizePhone(_phone.text) != null;
    if (!phoneOk) {
      setState(() => _error = context.tr('register.errPhone'));
      return;
    }
    if (!isCompleteRecoveryCode(_code.text)) {
      setState(() => _error = context.tr('forgot.wrongCode'));
      return;
    }
    setState(() {
      _error = null;
      _step = 1;
    });
  }

  Future<void> _onPin(String pin) async {
    if (_step == 1) {
      if (isWeakPin(pin)) {
        setState(() => _error = context.tr('pin.weak'));
        return;
      }
      setState(() {
        _newPin = pin;
        _error = null;
        _step = 2;
      });
      return;
    }
    if (pin != _newPin) {
      setState(() {
        _error = context.tr('pin.mismatch');
        _step = 1;
      });
      return;
    }
    await _submit(pin);
  }

  Future<void> _submit(String pin) async {
    if (_waitUntil != null && DateTime.now().isBefore(_waitUntil!)) {
      setState(() {
        _error = context.tr('forgot.tooManyCodes', {'s': _waitUntil!.difference(DateTime.now()).inSeconds + 1});
        _step = 0;
      });
      return;
    }
    final repo = context.read<Repository>();
    final sync = context.read<SyncEngine>();
    final session = context.read<Session>();
    final code = normalizeRecoveryCode(_code.text);
    try {
      late final User user;
      late final String nextCode;
      if (_localShop != null && !_registered) {
        // Never backed up: this phone is the only copy, reset it here.
        if (!await repo.hasher.verifyRecoveryCode(code, _localShop!.recoveryHash)) throw const _WrongCode();
        user = (await repo.listUsers()).firstWhere((u) => u.isOwner);
        final next = await repo.hasher.newRecoveryCode();
        await repo.applyPinReset(userId: user.id, pinHash: await repo.hasher.hash(pin), recoveryHash: next.hash, queue: false);
        nextCode = next.code;
      } else {
        final phone = _localShop?.phone ?? normalizePhone(_phone.text)!;
        final result = await sync.recoverOnline(phone: phone, code: code, newPin: pin);
        user = result.user;
        nextCode = result.nextCode;
      }
      if (!mounted) return;
      final shopName = (await repo.getShop())?.shopName ?? '';
      if (!mounted) return;
      await Navigator.pushReplacement(
        context,
        MaterialPageRoute<void>(
          builder: (_) => RecoveryCodeScreen(code: nextCode, shopName: shopName, isNew: true, onDone: () => session.begin(user, pin)),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      final wrong = e is _WrongCode || (e is ApiException && e.code == 'WRONG_RECOVERY');
      if (wrong && ++_wrongCodes >= 5) {
        _waitUntil = DateTime.now().add(const Duration(seconds: 30));
        _wrongCodes = 0;
      }
      setState(() {
        _error = wrong ? context.tr('forgot.wrongCode') : apiErrorMessage(context, e);
        _step = 0;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    return Scaffold(
      appBar: AppBar(title: Text(context.t('forgot.title'))),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(20), children: _step == 0 ? _codeStep(context) : _pinStep(context)),
      ),
    );
  }

  List<Widget> _codeStep(BuildContext context) => [
        Text(context.t('forgot.enterCode'), style: const TextStyle(color: Brand.muted)),
        if (_registered || _localShop == null) ...[const SizedBox(height: 12), Notice(text: context.t('forgot.needInternet'), icon: Icons.wifi)],
        const SizedBox(height: 16),
        if (_localShop == null) ...[
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(labelText: context.t('restore.shopPhone')),
          ),
          const SizedBox(height: 14),
        ],
        TextField(
          key: const ValueKey('forgot-code'),
          controller: _code,
          textCapitalization: TextCapitalization.characters,
          decoration: InputDecoration(labelText: context.t('forgot.code'), hintText: 'XXXX-XXXX-XXXX'),
          style: const TextStyle(fontFamily: 'monospace', letterSpacing: 2, fontSize: 18),
        ),
        if (_error != null) ...[const SizedBox(height: 14), Notice.danger(text: _error!)],
        const SizedBox(height: 20),
        FilledButton(key: const ValueKey('forgot-next'), onPressed: _toPinStep, child: Text(context.t('common.continue'))),
      ];

  List<Widget> _pinStep(BuildContext context) => [
        Text(context.t(_step == 1 ? 'forgot.choosePin' : 'forgot.confirmPin'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        Text(context.t(_step == 1 ? 'forgot.choosePinHelp' : 'forgot.confirmPinHelp'), style: const TextStyle(color: Brand.muted)),
        const SizedBox(height: 28),
        PinPad(key: ValueKey('forgot-pin-$_step'), onCompleted: _onPin, error: _error),
      ];
}

class _WrongCode implements Exception {
  const _WrongCode();
}
