import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../data/models.dart';
import '../logic/dates.dart';
import '../logic/money.dart';
import '../state/session.dart';
import '../sync/sync_engine.dart';
import '../theme.dart';
import '../widgets/sync_badge.dart';
import '../widgets/ui.dart';
import 'customers/customer_form_screen.dart';
import 'home_shell.dart';
import 'products/product_form_screen.dart';
import 'sell/receipt_screen.dart';
import 'sell/sales_history_screen.dart';
import 'settings/settings_screen.dart';
import 'settings/sync_issues_screen.dart';

class _HomeData {
  _HomeData(this.today, this.outstanding, this.lowStock, this.recent, this.issues);
  final PeriodReport today;
  final ({int total, int count}) outstanding;
  final List<Product> lowStock;
  final List<SaleSummary> recent;
  final int issues;
}

/// Today at a glance: sales, money owed, low stock and the latest sales.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final shop = session.shop;
    final user = session.user;
    // Briefly null while the app locks or logs out (this screen is animating away).
    if (shop == null || user == null) return const SizedBox.shrink();
    final hour = DateTime.now().hour;
    final greeting = hour < 12 ? 'home.goodMorning' : (hour < 17 ? 'home.goodAfternoon' : 'home.goodEvening');
    final firstName = user.fullName.split(' ').first;

    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(context.t(greeting, {'name': firstName}), style: const TextStyle(fontSize: 13, color: Brand.muted, fontWeight: FontWeight.w500)),
          Text(shop.shopName, overflow: TextOverflow.ellipsis),
        ]),
        actions: [
          const SyncBadge(),
          IconButton(
            tooltip: context.t('settings.title'),
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SettingsScreen())),
          ),
          IconButton(tooltip: context.t('settings.lockApp'), icon: const Icon(Icons.lock_outline), onPressed: session.lock),
        ],
      ),
      body: LiveQuery<_HomeData>(
        load: (repo) async {
          final today = startOfDay(DateTime.now());
          return _HomeData(
            await repo.report(from: today, to: addDays(today, 1)),
            await repo.outstandingCredit(),
            await repo.lowStockProducts(shop.lowStockThreshold),
            await repo.listSales(from: today, to: addDays(today, 1), limit: 5),
            (await repo.syncIssues()).length,
          );
        },
        deps: [shop.lowStockThreshold],
        builder: (context, d) => RefreshIndicator(
          onRefresh: () => context.read<SyncEngine>().syncNow(),
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
            ..._notices(context, session, d),
            _TodayCard(report: d.today, currency: shop.currency),
            const SizedBox(height: 12),
            _QuickActions(isAdmin: session.isAdmin),
            if (session.isAdmin && d.outstanding.count > 0) ...[
              const SizedBox(height: 12),
              Card(
                child: ListTile(
                  leading: const CircleAvatar(backgroundColor: Brand.warningSoft, child: Icon(Icons.schedule, color: Brand.warning)),
                  title: Text(context.t('home.outstanding')),
                  subtitle: Text(context.t('home.owing', {'count': d.outstanding.count})),
                  trailing: Text(formatMoney(d.outstanding.total, shop.currency), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  onTap: () => HomeShell.goTo(context, AppTab.customers),
                ),
              ),
            ],
            if (session.isAdmin && d.lowStock.isNotEmpty) ...[
              SectionLabel(context.t('home.lowStock')),
              Card(
                child: Column(children: [
                  for (final p in d.lowStock.take(4))
                    ListTile(
                      dense: true,
                      title: Text(p.name),
                      trailing: Text(
                        p.stock <= 0 ? context.t('stock.out') : context.t('stock.left', {'count': p.stock}),
                        style: TextStyle(color: p.stock <= 0 ? Brand.danger : Brand.warning, fontWeight: FontWeight.w700),
                      ),
                      onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ProductFormScreen(productId: p.id))),
                    ),
                  if (d.lowStock.length > 4)
                    ListTile(dense: true, title: Text(context.t('home.more', {'count': d.lowStock.length - 4})), onTap: () => HomeShell.goTo(context, AppTab.products)),
                ]),
              ),
            ],
            SectionLabel(
              context.t('home.recentSales'),
              trailing: TextButton(
                onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SalesHistoryScreen())),
                child: Text(context.t('common.seeAll')),
              ),
            ),
            if (d.recent.isEmpty)
              Card(child: EmptyState(icon: Icons.receipt_long_outlined, title: context.t('home.noSalesTitle'), text: context.t('home.noSalesText')))
            else
              Card(child: Column(children: [for (final s in d.recent) SaleTile(sale: s, currency: shop.currency)])),
          ]),
        ),
      ),
    );
  }

  List<Widget> _notices(BuildContext context, Session session, _HomeData d) {
    final sync = context.watch<SyncEngine>();
    final out = <Widget>[];
    void add(Widget w) => out.addAll([w, const SizedBox(height: 12)]);
    if (sync.state == SyncState.phoneTaken) {
      add(Notice.danger(
        title: context.t('home.phoneConflictTitle'),
        text: context.t(session.isAdmin ? 'home.phoneConflictAdmin' : 'home.phoneConflictStaff'),
        onTap: session.isAdmin ? () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SettingsScreen())) : null,
      ));
    }
    if (session.isAdmin && d.issues > 0) {
      add(Notice.danger(
        title: context.t('issues.bannerTitle', {'count': d.issues}),
        text: context.t('issues.bannerText'),
        onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SyncIssuesScreen())),
      ));
    }
    if ((session.user?.isOwner ?? false) && session.shop?.recoveryHash == null) {
      add(Notice(
        title: context.t('home.recoveryTitle'),
        text: context.t('home.recoveryText'),
        icon: Icons.key,
        onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const SettingsScreen())),
      ));
    }
    return out;
  }
}

class _TodayCard extends StatelessWidget {
  const _TodayCard({required this.report, required this.currency});
  final PeriodReport report;
  final String currency;

  @override
  Widget build(BuildContext context) => Card(
        color: Brand.primary,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(context.t('home.todaysSales'), style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(formatMoney(report.total, currency), key: const ValueKey('today-total'), style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w800)),
            ),
            Text(context.t('home.salesCount', {'count': report.salesCount}), style: const TextStyle(color: Colors.white70)),
            const SizedBox(height: 14),
            Row(children: [
              for (final m in PaymentMethod.values)
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(context.t('payment.${m.name}'), style: const TextStyle(color: Colors.white70, fontSize: 12)),
                    Text(formatMoney(report.byMethod[m]!, ''), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                  ]),
                ),
            ]),
          ]),
        ),
      );
}

class _QuickActions extends StatelessWidget {
  const _QuickActions({required this.isAdmin});
  final bool isAdmin;

  @override
  Widget build(BuildContext context) {
    Widget action(IconData icon, String label, VoidCallback onTap, {Key? key}) => Expanded(
          child: Card(
            key: key,
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
                child: Column(children: [
                  Icon(icon, color: Brand.primary),
                  const SizedBox(height: 6),
                  Text(label, textAlign: TextAlign.center, maxLines: 2, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                ]),
              ),
            ),
          ),
        );
    const gap = SizedBox(width: 10);
    return Row(children: [
      action(Icons.add_shopping_cart, context.t('home.newSale'), () => HomeShell.goTo(context, AppTab.sell), key: const ValueKey('qa-sell')),
      gap,
      action(Icons.payments_outlined, context.t('home.repayment'), () => HomeShell.goTo(context, AppTab.customers)),
      if (isAdmin) ...[
        gap,
        action(Icons.add_box_outlined, context.t('home.addProduct'),
            () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const ProductFormScreen()))),
        gap,
        action(Icons.person_add_alt, context.t('home.addCustomer'),
            () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const CustomerFormScreen()))),
      ],
    ]);
  }
}

/// One sale in a list. Opens its receipt.
class SaleTile extends StatelessWidget {
  const SaleTile({super.key, required this.sale, required this.currency});
  final SaleSummary sale;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final style = paymentStyle(sale.paymentMethod);
    final voided = sale.voidedAt != null;
    return ListTile(
      leading: CircleAvatar(backgroundColor: style.soft, child: Icon(style.icon, color: style.color, size: 20)),
      title: Text(
        sale.customerName ?? context.t('payment.${sale.paymentMethod.name}'),
        style: TextStyle(decoration: voided ? TextDecoration.lineThrough : null),
      ),
      subtitle: Text('${formatTime(sale.createdAt)} · ${context.t('sale.items', {'count': sale.itemCount})}${voided ? ' · ${context.t('receiptScreen.voided')}' : ''}'),
      trailing: Text(
        formatMoney(sale.total, currency),
        style: TextStyle(fontWeight: FontWeight.w700, decoration: voided ? TextDecoration.lineThrough : null, color: voided ? Brand.muted : null),
      ),
      onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ReceiptScreen(saleId: sale.id))),
    );
  }
}
