import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../logic/phone.dart';
import '../../settings.dart';
import '../../state/session.dart';
import '../../sync/sync_engine.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import 'forgot_pin_screen.dart';
import 'register_screen.dart';

/// Bring an existing shop onto this phone: shop phone number + any staff PIN.
class RestoreScreen extends StatefulWidget {
  const RestoreScreen({super.key});

  @override
  State<RestoreScreen> createState() => _RestoreScreenState();
}

class _RestoreScreenState extends State<RestoreScreen> {
  final _form = GlobalKey<FormState>();
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  late final _server = TextEditingController(text: context.read<AppSettings>().apiUrl);
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _phone.dispose();
    _pin.dispose();
    _server.dispose();
    super.dispose();
  }

  Future<void> _applyServer() async {
    final url = _server.text.trim();
    if (url.isEmpty) return;
    await context.read<AppSettings>().setApiUrl(url);
    if (mounted) context.read<SyncEngine>().api.baseUrl = url;
  }

  Future<void> _restore() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final sync = context.read<SyncEngine>();
    final session = context.read<Session>();
    try {
      await _applyServer();
      final user = await sync.restore(phone: normalizePhone(_phone.text)!, pin: _pin.text);
      await session.begin(user, _pin.text);
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(context, e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('restore.title'))),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          Text(context.t('restore.subtitle'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          Text(context.t('restore.info'), style: const TextStyle(color: Brand.muted)),
          const SizedBox(height: 20),
          TextFormField(
            key: const ValueKey('restore-phone'),
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(labelText: context.t('restore.shopPhone'), hintText: context.t('register.phonePlaceholder')),
            validator: (v) => normalizePhone(v) == null ? context.tr('register.errPhone') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('restore-pin'),
            controller: _pin,
            keyboardType: TextInputType.number,
            obscureText: true,
            maxLength: 4,
            decoration: InputDecoration(labelText: context.t('restore.pin'), counterText: ''),
            validator: (v) => RegExp(r'^\d{4}$').hasMatch(v ?? '') ? null : context.tr('pin.mustBe4'),
          ),
          if (_error != null) ...[const SizedBox(height: 14), Notice.danger(text: _error!)],
          const SizedBox(height: 20),
          FilledButton(
            key: const ValueKey('restore-submit'),
            onPressed: _busy ? null : _restore,
            child: _busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)) : Text(context.t('restore.restoreButton')),
          ),
          TextButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ForgotPinScreen(phone: _phone.text))),
            child: Text(context.t('restore.forgot')),
          ),
          const SizedBox(height: 12),
          ExpansionTile(
            title: Text(context.t('restore.serverSettings')),
            tilePadding: EdgeInsets.zero,
            children: [
              TextField(
                controller: _server,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(labelText: context.t('restore.serverUrl'), helperText: context.t('settings.serverHint')),
              ),
            ],
          ),
        ]),
      ),
    );
  }
}
