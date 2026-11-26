import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/money.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';

/// Money received against a customer's debt.
class RepaymentScreen extends StatefulWidget {
  const RepaymentScreen({super.key, required this.customerId});
  final String customerId;

  @override
  State<RepaymentScreen> createState() => _RepaymentScreenState();
}

class _RepaymentScreenState extends State<RepaymentScreen> {
  final _amount = TextEditingController();
  final _note = TextEditingController();
  RepaymentMethod _method = RepaymentMethod.cash;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save(Customer c, String cur) async {
    final amount = parseAmount(_amount.text) ?? 0;
    if (amount <= 0) return setState(() => _error = context.tr('repayment.errAmount'));
    if (amount > c.balance) return setState(() => _error = context.tr('repayment.errTooMuch', {'amount': formatMoney(c.balance, cur)}));
    setState(() => _busy = true);
    try {
      await context.read<Repository>().createRepayment(
            customerId: c.id,
            amount: amount,
            method: _method,
            note: _note.text,
            userId: context.read<Session>().user!.id,
          );
      if (!mounted) return;
      toast(context, context.tr('repayment.received', {'amount': formatMoney(amount, cur), 'name': c.fullName}));
      Navigator.pop(context);
    } on AppException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cur = context.select<Session, String>((s) => s.shop?.currency ?? 'RWF');
    return LiveQuery<Customer?>(
      load: (repo) => repo.getCustomer(widget.customerId),
      builder: (context, c) {
        if (c == null) return const Scaffold();
        final amount = parseAmount(_amount.text) ?? 0;
        return Scaffold(
          appBar: AppBar(title: Text(context.t('repayment.title'))),
          body: ListView(padding: const EdgeInsets.all(16), children: [
            Text(c.fullName, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            Text(context.t('repayment.owes', {'amount': formatMoney(c.balance, cur)}), style: const TextStyle(color: Brand.muted)),
            const SizedBox(height: 16),
            TextField(
              key: const ValueKey('repayment-amount'),
              controller: _amount,
              keyboardType: TextInputType.number,
              onChanged: (_) => setState(() => _error = null),
              decoration: InputDecoration(labelText: context.t('repayment.amount', {'currency': cur}), errorText: _error),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: ActionChip(
                label: Text(context.t('repayment.full', {'amount': formatMoney(c.balance, cur)})),
                onPressed: () => setState(() => _amount.text = '${c.balance}'),
              ),
            ),
            SectionLabel(context.t('repayment.paidWith')),
            SegmentedButton<RepaymentMethod>(
              segments: [for (final m in RepaymentMethod.values) ButtonSegment(value: m, label: Text(context.t('payment.${m.name}')))],
              selected: {_method},
              showSelectedIcon: false,
              onSelectionChanged: (s) => setState(() => _method = s.first),
            ),
            const SizedBox(height: 14),
            TextField(controller: _note, decoration: InputDecoration(labelText: context.t('repayment.note'), hintText: context.t('repayment.notePlaceholder'))),
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(children: [
                  KeyValue(context.t('repayment.balanceNow'), formatMoney(c.balance, cur)),
                  KeyValue(context.t('repayment.newBalance'), formatMoney((c.balance - amount).clamp(0, c.balance), cur), strong: true),
                ]),
              ),
            ),
            const SizedBox(height: 20),
            FilledButton(key: const ValueKey('repayment-save'), onPressed: _busy ? null : () => _save(c, cur), child: Text(context.t('repayment.save'))),
          ]),
        );
      },
    );
  }
}
