import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/money.dart';
import '../../logic/phone.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';

/// Add or edit a credit customer and their credit limit. Returns the customer id.
class CustomerFormScreen extends StatefulWidget {
  const CustomerFormScreen({super.key, this.customerId});
  final String? customerId;

  @override
  State<CustomerFormScreen> createState() => _CustomerFormScreenState();
}

class _CustomerFormScreenState extends State<CustomerFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _limit = TextEditingController();
  final _opening = TextEditingController(text: '0');
  Customer? _existing;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (widget.customerId != null) {
      final c = await context.read<Repository>().getCustomer(widget.customerId!);
      if (c != null) {
        _existing = c;
        _name.text = c.fullName;
        _phone.text = formatPhone(c.phone);
        _limit.text = '${c.creditLimit}';
        _opening.text = '${c.openingBalance}';
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  void dispose() {
    for (final c in [_name, _phone, _limit, _opening]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final id = await context.read<Repository>().saveCustomer(
          id: _existing?.id,
          fullName: _name.text,
          phone: _phone.text,
          creditLimit: parseAmount(_limit.text)!,
          openingBalance: parseAmount(_opening.text) ?? 0,
        );
    if (!mounted) return;
    toast(context, context.tr(_existing == null ? 'customerForm.added' : 'customerForm.updated'));
    Navigator.pop(context, id);
  }

  Future<void> _delete() async {
    final c = _existing!;
    final repo = context.read<Repository>();
    final cur = context.read<Session>().shop?.currency ?? 'RWF';
    if (c.balance > 0) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(ctx.tr('customerForm.stillOwesTitle')),
          content: Text(ctx.tr('customerForm.stillOwesText', {'name': c.fullName, 'amount': formatMoney(c.balance, cur)})),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: Text(ctx.tr('common.close')))],
        ),
      );
      return;
    }
    final ok = await confirm(context, title: context.tr('customerForm.deleteTitle'), message: context.tr('customerForm.deleteText', {'name': c.fullName}), action: context.tr('common.delete'));
    if (!ok) return;
    await repo.deleteCustomer(c.id);
    if (!mounted) return;
    toast(context, context.tr('customerForm.deleted'));
    Navigator.of(context)
      ..pop()
      ..pop();
  }

  @override
  Widget build(BuildContext context) {
    final cur = context.select<Session, String>((s) => s.shop?.currency ?? 'RWF');
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    return Scaffold(
      appBar: AppBar(title: Text(context.t(_existing == null ? 'customers.new' : 'customerForm.editTitle'))),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          TextFormField(
            key: const ValueKey('customer-name'),
            controller: _name,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: context.t('customerForm.name'), hintText: context.t('customerForm.namePlaceholder')),
            validator: (v) => (v ?? '').trim().isEmpty ? context.tr('customerForm.errName') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('customer-phone'),
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(labelText: '${context.t('register.phone')} (${context.t('common.optional')})', hintText: context.t('register.phonePlaceholder')),
            validator: (v) => (v ?? '').trim().isNotEmpty && normalizePhone(v) == null ? context.tr('customerForm.errPhone') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('customer-limit'),
            controller: _limit,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(
              labelText: context.t('customerForm.limit', {'currency': cur}),
              hintText: context.t('customerForm.limitPlaceholder'),
              helperText: context.t('customerForm.limitHint'),
              helperMaxLines: 2,
            ),
            validator: (v) => parseAmount(v ?? '') == null ? context.tr('customerForm.errAmount') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _opening,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(
              labelText: context.t('customerForm.opening', {'currency': cur}),
              helperText: context.t('customerForm.openingHint'),
              helperMaxLines: 2,
            ),
            validator: (v) => (v ?? '').trim().isNotEmpty && parseAmount(v!) == null ? context.tr('customerForm.errAmount') : null,
          ),
          const SizedBox(height: 24),
          FilledButton(key: const ValueKey('customer-save'), onPressed: _save, child: Text(context.t('common.save'))),
          if (_existing != null) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Brand.danger),
              onPressed: _delete,
              icon: const Icon(Icons.delete_outline),
              label: Text(context.t('customerForm.delete')),
            ),
          ],
        ]),
      ),
    );
  }
}
