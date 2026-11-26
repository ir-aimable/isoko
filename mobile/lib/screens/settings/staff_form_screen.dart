import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/pin.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';

/// Add an attendant, change someone's role or PIN, or remove them.
class StaffFormScreen extends StatefulWidget {
  const StaffFormScreen({super.key, this.userId});
  final String? userId;

  @override
  State<StaffFormScreen> createState() => _StaffFormScreenState();
}

class _StaffFormScreenState extends State<StaffFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _pin = TextEditingController();
  Role _role = Role.attendant;
  User? _existing;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (widget.userId != null) {
      final u = await context.read<Repository>().getUser(widget.userId!);
      if (u != null) {
        _existing = u;
        _name.text = u.fullName;
        _role = u.role;
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  void dispose() {
    _name.dispose();
    _pin.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final me = context.read<Session>().user!;
    if (_existing?.id == me.id && _role != Role.admin) {
      toast(context, context.tr('staff.errOwnAdmin'), error: true);
      return;
    }
    try {
      await context.read<Repository>().saveUser(id: _existing?.id, fullName: _name.text, role: _role, pin: _pin.text.isEmpty ? null : _pin.text);
      if (!mounted) return;
      toast(context, context.tr(_existing == null ? 'staff.added' : 'staff.updated'));
      Navigator.pop(context);
    } on AppException catch (e) {
      if (mounted) toast(context, e.message, error: true);
    }
  }

  Future<void> _remove() async {
    final u = _existing!;
    final repo = context.read<Repository>();
    if (u.id == context.read<Session>().user!.id || u.isOwner) {
      toast(context, context.tr('staff.ownerStaysAdmin'), error: true);
      return;
    }
    final ok = await confirm(context, title: context.tr('staff.removeTitle'), message: context.tr('staff.removeText', {'name': u.fullName}), action: context.tr('common.remove'));
    if (!ok) return;
    await repo.deleteUser(u.id);
    if (!mounted) return;
    toast(context, context.tr('staff.removed'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    final isOwner = _existing?.isOwner ?? false;
    return Scaffold(
      appBar: AppBar(title: Text(context.t(_existing == null ? 'staff.newTitle' : 'staff.editTitle'))),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          TextFormField(
            key: const ValueKey('staff-name'),
            controller: _name,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: context.t('staff.name'), hintText: context.t('staff.namePlaceholder')),
            validator: (v) => (v ?? '').trim().length < 2 ? context.tr('staff.errName') : null,
          ),
          SectionLabel(context.t('staff.role')),
          SegmentedButton<Role>(
            segments: [
              ButtonSegment(value: Role.attendant, label: Text(context.t('roles.attendant'))),
              ButtonSegment(value: Role.admin, label: Text(context.t('roles.admin'))),
            ],
            selected: {_role},
            showSelectedIcon: false,
            onSelectionChanged: isOwner ? null : (s) => setState(() => _role = s.first),
          ),
          const SizedBox(height: 8),
          Text(context.t(_role == Role.admin ? 'staff.adminInfo' : 'staff.attendantInfo'), style: const TextStyle(color: Brand.muted)),
          const SizedBox(height: 16),
          TextFormField(
            key: const ValueKey('staff-pin'),
            controller: _pin,
            obscureText: true,
            maxLength: 4,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: context.t(_existing == null ? 'staff.pin' : 'staff.newPinKeep'), counterText: ''),
            validator: (v) {
              final pin = v ?? '';
              if (pin.isEmpty && _existing != null) return null;
              if (!isValidPin(pin)) return context.tr('pin.mustBe4');
              if (isWeakPin(pin)) return context.tr('pin.weak');
              return null;
            },
          ),
          const SizedBox(height: 20),
          FilledButton(key: const ValueKey('staff-save'), onPressed: _save, child: Text(context.t('common.save'))),
          if (_existing != null && !isOwner) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Brand.danger),
              onPressed: _remove,
              icon: const Icon(Icons.person_remove_outlined),
              label: Text(context.t('staff.remove')),
            ),
          ],
        ]),
      ),
    );
  }
}
