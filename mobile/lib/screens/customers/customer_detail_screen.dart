import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/models.dart';
import '../../logic/credit.dart';
import '../../logic/dates.dart';
import '../../logic/money.dart';
import '../../logic/phone.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../sell/receipt_screen.dart';
import 'customer_form_screen.dart';
import 'repayment_screen.dart';

/// A credit customer's balance, limit and history of credit sales and repayments.
class CustomerDetailScreen extends StatelessWidget {
  const CustomerDetailScreen({super.key, required this.customerId});
  final String customerId;

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final shop = session.shop;
    if (shop == null) return const SizedBox.shrink();
    final cur = shop.currency;
    return LiveQuery<(Customer?, List<LedgerEntry>)>(
      load: (repo) async => (await repo.getCustomer(customerId), await repo.customerLedger(customerId)),
      builder: (context, data) {
        final c = data.$1;
        if (c == null) return const Scaffold();
        final usage = creditUsage(c.balance, c.creditLimit);
        return Scaffold(
          appBar: AppBar(
            title: Text(c.fullName),
            actions: [
              if (session.isAdmin)
                IconButton(
                  tooltip: context.t('customerForm.editTitle'),
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CustomerFormScreen(customerId: c.id))),
                ),
            ],
          ),
          body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(context.t('customerDetail.balance'), style: const TextStyle(color: Brand.muted, fontWeight: FontWeight.w600)),
                  Text(formatMoney(c.balance, cur), key: const ValueKey('customer-balance'), style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 10),
                  LinearProgressIndicator(
                    value: usage,
                    minHeight: 8,
                    borderRadius: BorderRadius.circular(4),
                    backgroundColor: Brand.border,
                    color: usage >= 1 ? Brand.danger : (usage > 0.8 ? Brand.warning : Brand.primary),
                  ),
                  const SizedBox(height: 6),
                  Row(children: [
                    Expanded(child: Text(context.t('customerDetail.limit', {'amount': formatMoney(c.creditLimit, cur)}), style: const TextStyle(color: Brand.muted))),
                    Text(context.t('customerDetail.available', {'amount': formatMoney(c.available, cur)}), style: const TextStyle(fontWeight: FontWeight.w600)),
                  ]),
                ]),
              ),
            ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(
                child: FilledButton.icon(
                  key: const ValueKey('record-repayment'),
                  onPressed: c.balance > 0 ? () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => RepaymentScreen(customerId: c.id))) : null,
                  icon: const Icon(Icons.payments_outlined),
                  label: Text(context.t('repayment.title')),
                ),
              ),
            ]),
            if (c.phone != null) ...[
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => launchUrl(Uri(scheme: 'tel', path: c.phone)),
                    icon: const Icon(Icons.call_outlined),
                    label: Text(context.t('customerDetail.call')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: c.balance <= 0
                        ? null
                        : () => launchUrl(Uri(scheme: 'sms', path: c.phone, queryParameters: {
                              'body': context.tr('customerDetail.reminder', {'name': c.fullName.split(' ').first, 'shop': shop.shopName, 'balance': formatMoney(c.balance, cur)}),
                            })),
                    icon: const Icon(Icons.sms_outlined),
                    label: Text(context.t('customerDetail.sms')),
                  ),
                ),
              ]),
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(formatPhone(c.phone), textAlign: TextAlign.center, style: const TextStyle(color: Brand.muted)),
              ),
            ],
            SectionLabel(context.t('customerDetail.history')),
            if (data.$2.isEmpty)
              Card(child: EmptyState(icon: Icons.history, title: context.t('customerDetail.noActivity'), text: context.t('customerDetail.noActivityText')))
            else
              Card(
                child: Column(children: [
                  for (final e in data.$2)
                    ListTile(
                      leading: CircleAvatar(
                        backgroundColor: e.kind == LedgerKind.sale ? Brand.warningSoft : Brand.successSoft,
                        child: Icon(e.kind == LedgerKind.sale ? Icons.shopping_bag_outlined : Icons.south_west, color: e.kind == LedgerKind.sale ? Brand.warning : Brand.success),
                      ),
                      title: Text(e.kind == LedgerKind.sale ? context.t('customerDetail.creditSale') : context.t('customerDetail.repaymentVia', {'method': context.t('payment.${e.label}')})),
                      subtitle: Text(formatDateTime(e.createdAt) + (e.kind == LedgerKind.sale ? ' · ${e.label}' : '')),
                      trailing: Text(
                        '${e.kind == LedgerKind.sale ? '+' : '−'}${formatMoney(e.amount, '')}',
                        style: TextStyle(fontWeight: FontWeight.w700, color: e.kind == LedgerKind.sale ? Brand.warning : Brand.success),
                      ),
                      onTap: e.kind == LedgerKind.sale ? () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ReceiptScreen(saleId: e.id))) : null,
                    ),
                ]),
              ),
          ]),
        );
      },
    );
  }
}
