import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/credit.dart';
import '../../logic/money.dart';
import '../../state/cart.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../customers/customer_form_screen.dart';
import 'receipt_screen.dart';

/// Cart, totals and payment. A credit sale that would take the customer over
/// their limit is shown in red and cannot be completed.
class CheckoutScreen extends StatefulWidget {
  const CheckoutScreen({super.key});

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  PaymentMethod _method = PaymentMethod.cash;
  String? _customerId;
  final _cash = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _cash.dispose();
    super.dispose();
  }

  Future<void> _pickCustomer() async {
    final id = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _CustomerPicker(),
    );
    if (id != null) setState(() => _customerId = id);
  }

  Future<void> _complete() async {
    final cart = context.read<Cart>();
    final repo = context.read<Repository>();
    final session = context.read<Session>();
    setState(() => _busy = true);
    try {
      final saleId = await repo.createSale(
        lines: cart.lines,
        method: _method,
        customerId: _method == PaymentMethod.credit ? _customerId : null,
        userId: session.user!.id,
      );
      cart.clear();
      if (!mounted) return;
      await Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => ReceiptScreen(saleId: saleId, justSold: true)));
    } on CreditLimitExceeded catch (e) {
      // Something changed since the screen was drawn (e.g. a sale synced from another phone).
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          icon: const Icon(Icons.block, color: Brand.danger, size: 40),
          title: Text(ctx.tr('checkout.limitExceeded')),
          content: Text(ctx.tr('checkout.overLimit', {'over': formatMoney(e.decision.shortBy), 'available': formatMoney(e.decision.available)})),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: Text(ctx.tr('common.close')))],
        ),
      );
    } on OutOfStock catch (e) {
      if (mounted) toast(context, context.tr('sell.onlyLeft', {'count': e.available, 'name': e.productName}), error: true);
    } on AppException catch (e) {
      if (mounted) toast(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<Cart>();
    final shop = context.select<Session, Shop?>((s) => s.shop);
    if (shop == null) return const SizedBox.shrink();
    final totals = cart.totals(shop.taxRateBp);
    final cur = shop.currency;

    if (cart.isEmpty) {
      return Scaffold(appBar: AppBar(title: Text(context.t('checkout.title'))), body: EmptyState(icon: Icons.shopping_cart_outlined, title: context.t('checkout.empty')));
    }

    return Scaffold(
      appBar: AppBar(title: Text(context.t('checkout.title'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 120), children: [
        Card(
          child: Column(children: [
            for (final l in cart.lines)
              ListTile(
                title: Text(l.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                subtitle: Text(context.t('checkout.each', {'price': formatMoney(l.unitPrice, cur)})),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  IconButton(tooltip: context.t('checkout.removeOne', {'name': l.name}), icon: const Icon(Icons.remove_circle_outline), onPressed: () => cart.decrement(l.productId)),
                  Text('${l.quantity}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  IconButton(
                    tooltip: context.t('checkout.addOne', {'name': l.name}),
                    icon: const Icon(Icons.add_circle_outline),
                    onPressed: l.quantity < l.stock ? () => cart.increment(l.productId) : null,
                  ),
                ]),
              ),
          ]),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(children: [
              KeyValue(context.t('receipt.subtotal'), formatMoney(totals.subtotal, cur)),
              if (shop.taxRateBp > 0) KeyValue(context.t('checkout.taxRate', {'rate': formatPercent(shop.taxRateBp)}), formatMoney(totals.tax, cur)),
              const Divider(),
              KeyValue(context.t('receipt.total'), formatMoney(totals.total, cur), strong: true),
            ]),
          ),
        ),
        SectionLabel(context.t('checkout.paymentMethod')),
        SegmentedButton<PaymentMethod>(
          segments: [
            for (final m in PaymentMethod.values)
              ButtonSegment(value: m, label: Text(context.t('payment.${m.name}')), icon: Icon(paymentStyle(m).icon)),
          ],
          selected: {_method},
          showSelectedIcon: false,
          onSelectionChanged: (s) => setState(() => _method = s.first),
        ),
        const SizedBox(height: 14),
        ...switch (_method) {
          PaymentMethod.cash => _cashSection(context, totals.total, cur),
          PaymentMethod.momo => [Notice(text: context.t('checkout.momoConfirm', {'amount': formatMoney(totals.total, cur)}), color: Brand.info, soft: Brand.infoSoft, icon: Icons.phone_android)],
          PaymentMethod.credit => [_creditSection(context, totals.total, cur)],
        },
      ]),
      bottomSheet: SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: _completeButton(context, totals.total, cur))),
    );
  }

  List<Widget> _cashSection(BuildContext context, int total, String cur) {
    final received = parseAmount(_cash.text);
    return [
      TextField(
        controller: _cash,
        keyboardType: TextInputType.number,
        onChanged: (_) => setState(() {}),
        decoration: InputDecoration(labelText: context.t('checkout.cashReceived'), prefixText: '$cur '),
      ),
      if (received != null && received > 0) ...[
        const SizedBox(height: 10),
        received < total
            ? Notice.danger(text: context.t('checkout.notEnoughCash'))
            : Notice(
                text: '${context.t('checkout.changeToGive')}: ${formatMoney(received - total, cur)}',
                color: Brand.success,
                soft: Brand.successSoft,
                icon: Icons.payments_outlined,
              ),
      ],
    ];
  }

  Widget _creditSection(BuildContext context, int total, String cur) {
    if (_customerId == null) {
      return OutlinedButton.icon(
        key: const ValueKey('choose-customer'),
        onPressed: _pickCustomer,
        icon: const Icon(Icons.person_search),
        label: Text(context.t('checkout.chooseCustomer')),
      );
    }
    return LiveQuery<Customer?>(
      load: (repo) => repo.getCustomer(_customerId!),
      deps: [_customerId],
      builder: (context, c) {
        if (c == null) return const SizedBox.shrink();
        final d = approveCreditSale(balance: c.balance, creditLimit: c.creditLimit, saleAmount: total);
        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const CircleAvatar(child: Icon(Icons.person)),
                const SizedBox(width: 12),
                Expanded(child: Text(c.fullName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
                TextButton(onPressed: _pickCustomer, child: Text(context.t('checkout.changeCustomer'))),
              ]),
              const SizedBox(height: 8),
              KeyValue(context.t('checkout.currentDebt'), formatMoney(c.balance, cur)),
              KeyValue(context.t('checkout.thisSale'), formatMoney(total, cur)),
              KeyValue(context.t('checkout.debtAfter'), formatMoney(d.newBalance, cur), strong: true, color: d.approved ? null : Brand.danger),
              KeyValue(context.t('customers.creditLimit'), formatMoney(c.creditLimit, cur)),
              const SizedBox(height: 10),
              if (d.approved)
                Notice(
                  key: const ValueKey('credit-ok'),
                  text: context.t('checkout.withinLimit', {'left': formatMoney(c.creditLimit - d.newBalance, cur)}),
                  color: Brand.success,
                  soft: Brand.successSoft,
                  icon: Icons.verified_outlined,
                )
              else
                Notice.danger(
                  key: const ValueKey('credit-blocked'),
                  title: context.t('checkout.limitExceeded'),
                  text: context.t('checkout.overLimit', {'over': formatMoney(d.shortBy, cur), 'available': formatMoney(d.available, cur)}),
                ),
            ]),
          ),
        );
      },
    );
  }

  Widget _completeButton(BuildContext context, int total, String cur) {
    Widget button({required bool enabled, String? label}) => FilledButton(
          key: const ValueKey('complete-sale'),
          onPressed: enabled && !_busy ? _complete : null,
          style: enabled ? null : FilledButton.styleFrom(disabledBackgroundColor: Brand.dangerSoft, disabledForegroundColor: Brand.danger),
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text(label ?? context.t('checkout.complete', {'total': formatMoney(total, cur)})),
        );
    if (_method != PaymentMethod.credit) return button(enabled: true);
    if (_customerId == null) return button(enabled: false, label: context.t('errors.pickCustomer'));
    return LiveQuery<Customer?>(
      load: (repo) => repo.getCustomer(_customerId!),
      deps: [_customerId, total],
      builder: (context, c) {
        final ok = c != null && approveCreditSale(balance: c.balance, creditLimit: c.creditLimit, saleAmount: total).approved;
        return button(enabled: ok, label: ok ? null : context.t('checkout.blocked'));
      },
    );
  }
}

/// Searchable list of credit customers with their balance and limit.
class _CustomerPicker extends StatefulWidget {
  const _CustomerPicker();

  @override
  State<_CustomerPicker> createState() => _CustomerPickerState();
}

class _CustomerPickerState extends State<_CustomerPicker> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final isAdmin = context.select<Session, bool>((s) => s.isAdmin);
    final cur = context.select<Session, String>((s) => s.shop?.currency ?? 'RWF');
    return SizedBox(
      height: MediaQuery.of(context).size.height * 0.75,
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Row(children: [
            Expanded(child: Text(context.t('checkout.chooseCustomerTitle'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            if (isAdmin)
              TextButton.icon(
                onPressed: () async {
                  final id = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const CustomerFormScreen()));
                  if (id != null && context.mounted) Navigator.pop(context, id);
                },
                icon: const Icon(Icons.person_add_alt),
                label: Text(context.t('customers.new')),
              ),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: TextField(
            autofocus: false,
            onChanged: (v) => setState(() => _q = v),
            decoration: InputDecoration(hintText: context.t('customers.search'), prefixIcon: const Icon(Icons.search)),
          ),
        ),
        Expanded(
          child: LiveQuery<List<Customer>>(
            load: (repo) => repo.listCustomers(search: _q),
            deps: [_q],
            builder: (context, list) => list.isEmpty
                ? EmptyState(icon: Icons.people_outline, title: context.t('checkout.noCustomers'), text: context.t(isAdmin ? 'checkout.noCustomersAdmin' : 'checkout.noCustomersStaff'))
                : ListView(children: [
                    for (final c in list)
                      ListTile(
                        key: ValueKey('pick-${c.fullName}'),
                        leading: const CircleAvatar(child: Icon(Icons.person_outline)),
                        title: Text(c.fullName),
                        subtitle: Text(context.t('checkout.owesLimit', {'owes': formatMoney(c.balance, cur), 'limit': formatMoney(c.creditLimit, cur)})),
                        trailing: c.balance >= c.creditLimit ? Text(context.t('reports.atLimit'), style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w700)) : null,
                        onTap: () => Navigator.pop(context, c.id),
                      ),
                  ]),
          ),
        ),
      ]),
    );
  }
}
