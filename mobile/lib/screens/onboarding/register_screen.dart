import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/repository.dart';
import '../../logic/phone.dart';
import '../../logic/pin.dart';
import '../../state/session.dart';
import '../../sync/api_client.dart';
import '../../sync/sync_engine.dart';
import '../../theme.dart';
import '../../widgets/pin_pad.dart';
import '../../widgets/ui.dart';
import 'recovery_code_screen.dart';

/// Register a shop: details, then a PIN, then confirm it. Works offline; the
/// shop is linked to the cloud automatically when the phone is online.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _shop = TextEditingController();
  final _owner = TextEditingController();
  final _phone = TextEditingController();
  final _location = TextEditingController();
  int _step = 0;
  String? _pin;
  String? _pinError;
  String? _phoneTaken;
  bool _checking = false;

  @override
  void dispose() {
    for (final c in [_shop, _owner, _phone, _location]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _next() async {
    setState(() => _phoneTaken = null);
    if (!_form.currentState!.validate()) return;
    // If we are online, make sure no other shop uses this number yet.
    setState(() => _checking = true);
    try {
      final available = await context.read<SyncEngine>().api.phoneAvailable(normalizePhone(_phone.text)!).timeout(const Duration(seconds: 6));
      if (!available && mounted) {
        setState(() => _phoneTaken = context.tr('register.errPhoneTaken'));
        return;
      }
    } catch (_) {
      // Offline or server asleep: checked again when the shop is first backed up.
    } finally {
      if (mounted) setState(() => _checking = false);
    }
    setState(() => _step = 1);
  }

  Future<void> _onPin(String pin) async {
    if (_step == 1) {
      if (isWeakPin(pin)) {
        setState(() => _pinError = context.tr('pin.weak'));
        return;
      }
      setState(() {
        _pin = pin;
        _pinError = null;
        _step = 2;
      });
      return;
    }
    if (pin != _pin) {
      setState(() {
        _pinError = context.tr('pin.mismatch');
        _step = 1;
      });
      return;
    }
    final repo = context.read<Repository>();
    final session = context.read<Session>();
    final created = await repo.createShop(
      shopName: _shop.text,
      ownerName: _owner.text,
      phone: _phone.text,
      location: _location.text,
      pin: pin,
    );
    if (!mounted) return;
    await Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => RecoveryCodeScreen(
          code: created.recoveryCode,
          shopName: created.shop.shopName,
          onDone: () => session.begin(created.owner, pin),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _step == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) setState(() => _step = 0);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(context.t('register.title'))),
        body: SafeArea(child: _step == 0 ? _details(context) : _pinStep(context)),
      ),
    );
  }

  Widget _details(BuildContext context) => Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          Text(context.t('register.step1'), style: const TextStyle(color: Brand.muted, fontWeight: FontWeight.w600)),
          const SizedBox(height: 16),
          TextFormField(
            key: const ValueKey('reg-shop'),
            controller: _shop,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: context.t('register.shopName'), hintText: context.t('register.shopNamePlaceholder')),
            validator: (v) => (v ?? '').trim().length < 2 ? context.tr('register.errShopName') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('reg-owner'),
            controller: _owner,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: context.t('register.ownerName'), hintText: context.t('register.ownerNamePlaceholder')),
            validator: (v) => (v ?? '').trim().length < 2 ? context.tr('register.errOwnerName') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('reg-phone'),
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(
              labelText: context.t('register.phone'),
              hintText: context.t('register.phonePlaceholder'),
              helperText: context.t('register.phoneHint'),
              helperMaxLines: 2,
              errorText: _phoneTaken,
              errorMaxLines: 3,
            ),
            validator: (v) => normalizePhone(v) == null ? context.tr('register.errPhone') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _location,
            decoration: InputDecoration(labelText: context.t('register.location'), hintText: context.t('register.locationPlaceholder')),
          ),
          const SizedBox(height: 24),
          FilledButton(
            key: const ValueKey('reg-next'),
            onPressed: _checking ? null : _next,
            child: _checking ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)) : Text(context.t('common.continue')),
          ),
        ]),
      );

  Widget _pinStep(BuildContext context) => ListView(padding: const EdgeInsets.all(20), children: [
        Text(context.t(_step == 1 ? 'register.step2' : 'register.step3'), style: const TextStyle(color: Brand.muted, fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        Text(context.t(_step == 1 ? 'register.createPin' : 'register.confirmPin'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        Text(context.t(_step == 1 ? 'register.createPinHelp' : 'register.confirmPinHelp'), style: const TextStyle(color: Brand.muted)),
        const SizedBox(height: 28),
        PinPad(key: ValueKey('pin-step-$_step'), onCompleted: _onPin, error: _pinError),
      ]);
}

/// Message for a failed cloud call, in the current language.
String apiErrorMessage(BuildContext context, Object e) {
  if (e is NetworkException) return context.tr('errors.network');
  if (e is ApiException) {
    return switch (e.code) {
      'WRONG_CREDENTIALS' => context.tr('errors.wrongPhoneOrPin'),
      'WRONG_RECOVERY' => context.tr('errors.wrongPhoneOrCode'),
      'RATE_LIMITED' => context.tr('errors.tooManyAttempts'),
      'VALIDATION' => context.tr('errors.phoneInvalid'),
      _ => e.status >= 500 ? context.tr('errors.server') : e.message,
    };
  }
  if (e is AppException) return e.message;
  return '$e';
}
