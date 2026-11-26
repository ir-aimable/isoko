import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/dates.dart';
import '../../logic/money.dart';
import '../../logic/phone.dart';
import '../../settings.dart';
import '../../state/session.dart';
import '../../sync/sync_engine.dart';
import '../../theme.dart';
import '../../widgets/language_picker.dart';
import '../../widgets/ui.dart';
import '../onboarding/recovery_code_screen.dart';
import 'staff_form_screen.dart';
import 'sync_issues_screen.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final isAdmin = session.isAdmin;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('settings.title'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 32), children: [
        const _CloudCard(),
        if (isAdmin) ...[SectionLabel(context.t('settings.shop')), const _ShopForm()],
        if (isAdmin) ...[SectionLabel(context.t('settings.staff')), const _StaffList()],
        if (session.user?.isOwner ?? false) ...[SectionLabel(context.t('settings.recovery')), const _RecoveryCard()],
        SectionLabel(context.t('language.title')),
        const Card(child: Padding(padding: EdgeInsets.all(12), child: LanguagePicker())),
        if (isAdmin) ...[SectionLabel(context.t('settings.server')), const _ServerForm()],
        SectionLabel(context.t('settings.account')),
        Card(
          child: Column(children: [
            ListTile(leading: const Icon(Icons.lock_outline), title: Text(context.t('settings.lockApp')), onTap: session.lock),
            ListTile(
              key: const ValueKey('logout'),
              leading: const Icon(Icons.logout, color: Brand.danger),
              title: Text(context.t('logout.button'), style: const TextStyle(color: Brand.danger)),
              onTap: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => const _LogoutSheet()),
            ),
          ]),
        ),
      ]),
    );
  }
}

class _CloudCard extends StatelessWidget {
  const _CloudCard();

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncEngine>();
    final isAdmin = context.select<Session, bool>((s) => s.isAdmin);
    final (text, color) = switch (sync.state) {
      SyncState.syncing => (context.t('settings.syncingNow'), Brand.info),
      SyncState.offline => (context.t('settings.offline'), Brand.muted),
      SyncState.error => ('${context.t('settings.syncFailed')}: ${sync.lastError ?? ''}', Brand.danger),
      SyncState.phoneTaken => (context.t('sync.phoneTaken'), Brand.danger),
      SyncState.notLinked || SyncState.needsUnlock => (context.t('settings.notLinked'), Brand.warning),
      SyncState.idle => (context.t('settings.lastSynced', {'when': relativeTime(sync.lastSyncedAt)}), Brand.success),
    };
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Icon(Icons.cloud_outlined, color: Brand.primary),
            const SizedBox(width: 8),
            Text(context.t('settings.cloudBackup'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          ]),
          const SizedBox(height: 8),
          Text(text, style: TextStyle(color: color, fontWeight: FontWeight.w600)),
          if (sync.pending > 0) Text(context.t('settings.waiting', {'count': sync.pending}), style: const TextStyle(color: Brand.muted)),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: sync.state == SyncState.syncing ? null : () => unawaited(sync.syncNow()),
            icon: const Icon(Icons.sync),
            label: Text(context.t('settings.syncNow')),
          ),
          if (isAdmin && sync.issues > 0) ...[
            const SizedBox(height: 10),
            Notice.danger(
              title: context.t('issues.bannerTitle', {'count': sync.issues}),
              text: context.t('issues.bannerText'),
              onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SyncIssuesScreen())),
            ),
          ],
        ]),
      ),
    );
  }
}

class _ShopForm extends StatefulWidget {
  const _ShopForm();

  @override
  State<_ShopForm> createState() => _ShopFormState();
}

class _ShopFormState extends State<_ShopForm> {
  final _form = GlobalKey<FormState>();
  late final Shop _shop = context.read<Session>().shop!;
  late final _name = TextEditingController(text: _shop.shopName);
  late final _phone = TextEditingController(text: formatPhone(_shop.phone));
  late final _location = TextEditingController(text: _shop.location ?? '');
  late final _tax = TextEditingController(text: formatPercent(_shop.taxRateBp));
  late final _low = TextEditingController(text: '${_shop.lowStockThreshold}');
  bool _phoneLocked = true;

  @override
  void initState() {
    super.initState();
    context.read<Repository>().getMeta('cloud_registered').then((v) {
      if (mounted) setState(() => _phoneLocked = v == '1');
    });
  }

  @override
  void dispose() {
    for (final c in [_name, _phone, _location, _tax, _low]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    try {
      await context.read<Repository>().updateShop(
            shopName: _name.text,
            phone: _phone.text,
            location: _location.text,
            taxRateBp: parsePercent(_tax.text)!,
            lowStockThreshold: int.parse(_low.text.trim()),
          );
      if (mounted) toast(context, context.tr('settings.saved'));
    } on AppException catch (e) {
      if (mounted) toast(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Form(
            key: _form,
            child: Column(children: [
              TextFormField(
                controller: _name,
                decoration: InputDecoration(labelText: context.t('register.shopName')),
                validator: (v) => (v ?? '').trim().length < 2 ? context.tr('register.errShopName') : null,
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _phone,
                enabled: !_phoneLocked,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(
                  labelText: context.t('settings.shopPhone'),
                  helperText: context.t(_phoneLocked ? 'settings.phoneLockedHint' : 'settings.phoneHint'),
                  helperMaxLines: 2,
                ),
                validator: (v) => normalizePhone(v) == null ? context.tr('errors.phoneInvalid') : null,
              ),
              const SizedBox(height: 12),
              TextFormField(controller: _location, decoration: InputDecoration(labelText: context.t('settings.location'))),
              const SizedBox(height: 12),
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: TextFormField(
                    controller: _tax,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(labelText: context.t('settings.tax'), helperText: context.t('settings.taxHint')),
                    validator: (v) => parsePercent(v ?? '') == null ? context.tr('settings.errTax') : null,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextFormField(
                    controller: _low,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: context.t('settings.lowStockAt'), helperText: context.t('settings.lowStockHint')),
                    validator: (v) => (int.tryParse((v ?? '').trim()) ?? -1) < 0 ? context.tr('settings.errLowStock') : null,
                  ),
                ),
              ]),
              const SizedBox(height: 16),
              FilledButton(onPressed: _save, child: Text(context.t('settings.saveShop'))),
            ]),
          ),
        ),
      );
}

class _StaffList extends StatelessWidget {
  const _StaffList();

  @override
  Widget build(BuildContext context) {
    final me = context.select<Session, String?>((s) => s.user?.id);
    return LiveQuery<List<User>>(
      load: (repo) => repo.listUsers(),
      builder: (context, users) => Card(
        child: Column(children: [
          for (final u in users)
            ListTile(
              leading: CircleAvatar(
                backgroundColor: u.isAdmin ? Brand.primarySoft : Brand.infoSoft,
                child: Icon(u.isAdmin ? Icons.admin_panel_settings_outlined : Icons.badge_outlined, color: u.isAdmin ? Brand.primary : Brand.info),
              ),
              title: Text(u.id == me ? '${u.fullName} (${context.t('common.you')})' : u.fullName),
              subtitle: Text(u.isOwner
                  ? context.t('roles.owner')
                  : '${context.t(u.isAdmin ? 'roles.admin' : 'roles.salesAttendant')} · ${context.t(u.isAdmin ? 'settings.fullAccess' : 'settings.salesOnly')}'),
              onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => StaffFormScreen(userId: u.id))),
            ),
          ListTile(
            key: const ValueKey('add-staff'),
            leading: const Icon(Icons.person_add_alt, color: Brand.primary),
            title: Text(context.t('settings.addAttendant'), style: const TextStyle(color: Brand.primary, fontWeight: FontWeight.w600)),
            onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const StaffFormScreen())),
          ),
        ]),
      ),
    );
  }
}

class _RecoveryCard extends StatelessWidget {
  const _RecoveryCard();

  Future<void> _create(BuildContext context) async {
    final session = context.read<Session>();
    final repo = context.read<Repository>();
    final pin = await showDialog<String>(context: context, builder: (_) => const _PinDialog());
    if (pin == null || !context.mounted) return;
    if (!await repo.hasher.verify(pin, session.user!.pinHash)) {
      if (context.mounted) toast(context, context.tr('settings.wrongPin'), error: true);
      return;
    }
    final code = await repo.createRecoveryCode();
    if (!context.mounted) return;
    await Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (ctx) => RecoveryCodeScreen(code: code, shopName: session.shop!.shopName, isNew: true, onDone: () => Navigator.pop(ctx)),
      ),
    );
    if (context.mounted) toast(context, context.tr('settings.recoverySaved'));
  }

  @override
  Widget build(BuildContext context) {
    final hasCode = context.select<Session, bool>((s) => s.shop?.recoveryHash != null);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(context.t(hasCode ? 'settings.recoverySet' : 'settings.recoveryNone'), style: const TextStyle(fontWeight: FontWeight.w700)),
          Text(context.t(hasCode ? 'settings.recoverySetText' : 'settings.recoveryNoneText'), style: const TextStyle(color: Brand.muted)),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: () => _create(context),
            icon: const Icon(Icons.key),
            label: Text(context.t(hasCode ? 'settings.newRecovery' : 'settings.createRecovery')),
          ),
        ]),
      ),
    );
  }
}

class _PinDialog extends StatefulWidget {
  const _PinDialog();

  @override
  State<_PinDialog> createState() => _PinDialogState();
}

class _PinDialogState extends State<_PinDialog> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(context.t('settings.yourPin')),
        content: TextField(
          controller: _c,
          autofocus: true,
          obscureText: true,
          maxLength: 4,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(counterText: ''),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: Text(context.t('common.cancel'))),
          TextButton(onPressed: () => Navigator.pop(context, _c.text), child: Text(context.t('common.continue'))),
        ],
      );
}

class _ServerForm extends StatefulWidget {
  const _ServerForm();

  @override
  State<_ServerForm> createState() => _ServerFormState();
}

class _ServerFormState extends State<_ServerForm> {
  late final _c = TextEditingController(text: context.read<AppSettings>().apiUrl);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(children: [
            TextField(controller: _c, keyboardType: TextInputType.url, decoration: InputDecoration(labelText: context.t('restore.serverUrl'), helperText: context.t('settings.serverHint'))),
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: () async {
                final url = _c.text.trim();
                if (url.isEmpty) return;
                final sync = context.read<SyncEngine>();
                await context.read<AppSettings>().setApiUrl(url);
                sync.api.baseUrl = url;
                unawaited(sync.syncNow());
                if (context.mounted) toast(context, context.tr('settings.serverUpdated'));
              },
              child: Text(context.t('settings.saveServer')),
            ),
          ]),
        ),
      );
}

/// Removes the shop from this phone. Warns about records that are not backed up yet.
class _LogoutSheet extends StatefulWidget {
  const _LogoutSheet();

  @override
  State<_LogoutSheet> createState() => _LogoutSheetState();
}

class _LogoutSheetState extends State<_LogoutSheet> {
  final _pin = TextEditingController();
  String? _error;
  bool _registered = true;

  @override
  void initState() {
    super.initState();
    context.read<Repository>().getMeta('cloud_registered').then((v) {
      if (mounted) setState(() => _registered = v == '1');
    });
  }

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncEngine>();
    final safe = _registered && sync.pending == 0;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(context.t('logout.title'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        Text(context.t('logout.lead'), style: const TextStyle(color: Brand.muted)),
        const SizedBox(height: 14),
        if (!_registered)
          Notice.danger(title: context.t('logout.neverTitle'), text: context.t('logout.neverText'))
        else if (sync.pending > 0)
          Notice.danger(title: context.t('logout.pendingTitle', {'count': sync.pending}), text: context.t('logout.pendingText'))
        else
          Notice(
            title: context.t('logout.safeTitle'),
            text: context.t('logout.safeText', {'when': relativeTime(sync.lastSyncedAt)}),
            color: Brand.success,
            soft: Brand.successSoft,
            icon: Icons.cloud_done_outlined,
          ),
        if (!safe && _registered) ...[
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: () => unawaited(sync.syncNow()), icon: const Icon(Icons.cloud_upload_outlined), label: Text(context.t('logout.backUpNow'))),
        ],
        const SizedBox(height: 14),
        TextField(
          key: const ValueKey('logout-pin'),
          controller: _pin,
          obscureText: true,
          maxLength: 4,
          keyboardType: TextInputType.number,
          decoration: InputDecoration(labelText: context.t('logout.ownerPin'), errorText: _error, counterText: ''),
        ),
        const SizedBox(height: 10),
        FilledButton(
          key: const ValueKey('logout-confirm'),
          style: FilledButton.styleFrom(backgroundColor: Brand.danger),
          onPressed: () async {
            final ok = await context.read<Session>().logout(_pin.text);
            if (!ok && mounted) setState(() => _error = context.tr('logout.wrongPin'));
          },
          child: Text(context.t(safe ? 'logout.confirm' : 'logout.confirmAnyway')),
        ),
      ]),
    );
  }
}
