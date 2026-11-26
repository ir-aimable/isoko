import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../logic/credit.dart';
import '../../logic/money.dart';
import '../../logic/phone.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import 'customer_detail_screen.dart';
import 'customer_form_screen.dart';

class CustomersScreen extends StatefulWidget {
  const CustomersScreen({super.key});

  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  String _q = '';
  bool _owing = false;

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final cur = session.shop?.currency ?? 'RWF';
    return Scaffold(
      appBar: AppBar(title: Text(context.t('customers.title'))),
      floatingActionButton: session.isAdmin
          ? FloatingActionButton.extended(
              key: const ValueKey('add-customer'),
              heroTag: 'fab-customers',
              onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const CustomerFormScreen())),
              icon: const Icon(Icons.person_add_alt),
              label: Text(context.t('customers.new')),
            )
          : null,
      body: LiveQuery<(List<Customer>, ({int total, int count}))>(
        load: (repo) async => (await repo.listCustomers(search: _q, onlyOwing: _owing), await repo.outstandingCredit()),
        deps: [_q, _owing],
        builder: (context, data) {
          final list = data.$1;
          return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 96), children: [
            Text(context.t('customers.owedToYou', {'amount': formatMoney(data.$2.total, cur)}), style: const TextStyle(color: Brand.muted)),
            const SizedBox(height: 10),
            TextField(
              onChanged: (v) => setState(() => _q = v),
              decoration: InputDecoration(hintText: context.t('customers.search'), prefixIcon: const Icon(Icons.search)),
            ),
            const SizedBox(height: 10),
            Wrap(spacing: 8, children: [
              ChoiceChip(label: Text(context.t('customers.filterAll')), selected: !_owing, onSelected: (_) => setState(() => _owing = false)),
              ChoiceChip(label: Text(context.t('customers.filterOwing')), selected: _owing, onSelected: (_) => setState(() => _owing = true)),
            ]),
            const SizedBox(height: 10),
            if (list.isEmpty)
              EmptyState(
                icon: Icons.people_outline,
                title: context.t(_owing ? 'customers.nobodyOwes' : 'customers.empty'),
                text: context.t(_owing ? 'customers.nobodyOwesText' : 'customers.emptyText'),
              )
            else
              Card(
                child: Column(children: [
                  for (final c in list)
                    ListTile(
                      key: ValueKey('customer-${c.fullName}'),
                      title: Text(c.fullName, style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(c.phone == null ? context.t('common.noPhone') : formatPhone(c.phone)),
                        const SizedBox(height: 6),
                        LinearProgressIndicator(
                          value: creditUsage(c.balance, c.creditLimit),
                          minHeight: 6,
                          borderRadius: BorderRadius.circular(3),
                          backgroundColor: Brand.border,
                          color: c.balance >= c.creditLimit && c.balance > 0 ? Brand.danger : (creditUsage(c.balance, c.creditLimit) > 0.8 ? Brand.warning : Brand.primary),
                        ),
                      ]),
                      trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text(c.balance > 0 ? formatMoney(c.balance, cur) : context.t('customers.paidUp'),
                            style: TextStyle(fontWeight: FontWeight.w700, color: c.balance > 0 ? Brand.ink : Brand.success)),
                        Text(context.t('customers.ofLimit', {'limit': formatMoney(c.creditLimit, '')}), style: const TextStyle(fontSize: 12, color: Brand.muted)),
                      ]),
                      onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CustomerDetailScreen(customerId: c.id))),
                    ),
                ]),
              ),
          ]);
        },
      ),
    );
  }
}
