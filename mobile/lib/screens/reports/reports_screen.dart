import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../i18n/i18n.dart';
import '../../logic/dates.dart';
import '../../logic/money.dart';
import '../../logic/phone.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../customers/customer_detail_screen.dart';
import '../sell/sales_history_screen.dart';

/// Daily and monthly sales, fastest-selling products, and who owes money.
class ReportsScreen extends StatelessWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 3,
        child: Scaffold(
          appBar: AppBar(
            title: Text(context.t('reports.title')),
            bottom: TabBar(tabs: [
              Tab(text: context.t('reports.daily')),
              Tab(text: context.t('reports.monthly')),
              Tab(text: context.t('reports.debtors')),
            ]),
          ),
          body: const TabBarView(children: [_PeriodReport(monthly: false), _PeriodReport(monthly: true), _Debtors()]),
        ),
      );
}

class _PeriodReport extends StatefulWidget {
  const _PeriodReport({required this.monthly});
  final bool monthly;

  @override
  State<_PeriodReport> createState() => _PeriodReportState();
}

class _PeriodReportState extends State<_PeriodReport> with AutomaticKeepAliveClientMixin {
  late DateTime _start = widget.monthly ? startOfMonth(DateTime.now()) : startOfDay(DateTime.now());

  DateTime get _end => widget.monthly ? addMonths(_start, 1) : addDays(_start, 1);
  bool get _isCurrent => !_end.isBefore(DateTime.now()) || _end.isAtSameMomentAs(DateTime.now());

  void _move(int n) => setState(() => _start = widget.monthly ? addMonths(_start, n) : addDays(_start, n));

  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final cur = context.select<Session, String>((s) => s.shop?.currency ?? 'RWF');
    final label = widget.monthly ? formatMonth(_start) : formatDayLabel(_start);
    return LiveQuery<PeriodReport>(
      load: (repo) => repo.report(from: _start, to: _end),
      deps: [_start],
      builder: (context, r) => ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
        Row(children: [
          IconButton(tooltip: context.t(widget.monthly ? 'reports.previous' : 'reports.previousDay'), icon: const Icon(Icons.chevron_left), onPressed: () => _move(-1)),
          Expanded(child: Text(label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
          IconButton(
            tooltip: context.t(widget.monthly ? 'reports.next' : 'reports.nextDay'),
            icon: const Icon(Icons.chevron_right),
            onPressed: _isCurrent ? null : () => _move(1),
          ),
        ]),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(child: StatTile(label: context.t('reports.totalSales'), value: formatMoney(r.total, cur), color: Brand.primary)),
          const SizedBox(width: 10),
          Expanded(child: StatTile(label: context.t('reports.transactions'), value: '${r.salesCount}')),
        ]),
        const SizedBox(height: 10),
        StatTile(label: context.t('reports.repaymentsIn'), value: formatMoney(r.repayments, cur), color: Brand.success),
        SectionLabel(context.t('reports.byMethod')),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(children: [
              for (final m in PaymentMethod.values) ...[
                Row(children: [
                  Icon(paymentStyle(m).icon, color: paymentStyle(m).color, size: 20),
                  const SizedBox(width: 8),
                  Expanded(child: Text(context.t('payment.${m.name}'))),
                  Text(formatMoney(r.byMethod[m]!, cur), style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
                const SizedBox(height: 6),
                LinearProgressIndicator(
                  value: r.total == 0 ? 0 : r.byMethod[m]! / r.total,
                  minHeight: 6,
                  borderRadius: BorderRadius.circular(3),
                  backgroundColor: Brand.border,
                  color: paymentStyle(m).color,
                ),
                const SizedBox(height: 12),
              ],
            ]),
          ),
        ),
        if (widget.monthly && r.perDay.isNotEmpty) ...[
          SectionLabel(context.t('reports.perDay')),
          Card(child: Padding(padding: const EdgeInsets.all(16), child: _DailyBars(month: _start, perDay: r.perDay, currency: cur))),
        ],
        SectionLabel(context.t('reports.topProducts')),
        if (r.topProducts.isEmpty)
          Card(child: EmptyState(icon: Icons.bar_chart, title: context.t(widget.monthly ? 'reports.noSales' : 'reports.noSalesDay')))
        else
          Card(
            child: Column(children: [
              for (final (i, p) in r.topProducts.indexed)
                ListTile(
                  leading: CircleAvatar(backgroundColor: Brand.primarySoft, child: Text('${i + 1}', style: const TextStyle(color: Brand.primary, fontWeight: FontWeight.w800))),
                  title: Text(p.name),
                  subtitle: Text(context.t('reports.sold', {'n': p.quantity})),
                  trailing: Text(formatMoney(p.revenue, cur), style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
            ]),
          ),
        if (!widget.monthly) ...[
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => SalesHistoryScreen(day: _start))),
            child: Text(context.t('reports.viewAll')),
          ),
        ],
      ]),
    );
  }
}

/// One bar per day of the month, scaled to the best day.
class _DailyBars extends StatelessWidget {
  const _DailyBars({required this.month, required this.perDay, required this.currency});
  final DateTime month;
  final Map<String, int> perDay;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final days = DateTime(month.year, month.month + 1, 0).day;
    String key(int d) => '${month.year}-${month.month.toString().padLeft(2, '0')}-${d.toString().padLeft(2, '0')}';
    final values = [for (var d = 1; d <= days; d++) perDay[key(d)] ?? 0];
    final best = values.reduce((a, b) => a > b ? a : b);
    final bestDay = values.indexOf(best) + 1;
    final activeDays = values.where((v) => v > 0).length;
    final avg = activeDays == 0 ? 0 : values.fold(0, (a, b) => a + b) ~/ activeDays;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SizedBox(
        height: 120,
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          for (var d = 1; d <= days; d++)
            Expanded(
              child: Tooltip(
                message: '$d: ${formatMoney(values[d - 1], currency)}',
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 1),
                  height: best == 0 ? 2 : 2 + 118 * values[d - 1] / best,
                  decoration: BoxDecoration(color: d == bestDay ? Brand.primary : Brand.primary.withValues(alpha: 0.45), borderRadius: BorderRadius.circular(2)),
                ),
              ),
            ),
        ]),
      ),
      const SizedBox(height: 4),
      Row(children: [const Text('1', style: TextStyle(fontSize: 11, color: Brand.muted)), const Spacer(), Text('$days', style: const TextStyle(fontSize: 11, color: Brand.muted))]),
      const SizedBox(height: 8),
      Text(
        context.t('reports.bestDay', {'best': '${formatDate(DateTime(month.year, month.month, bestDay))} (${formatMoney(best, currency)})', 'avg': formatMoney(avg, currency)}),
        style: const TextStyle(color: Brand.muted),
      ),
    ]);
  }
}

class _Debtors extends StatelessWidget {
  const _Debtors();

  Future<void> _sharePdf(Shop shop, List<Customer> list, int total) async {
    final doc = pw.Document(title: tr('reports.debtorsPdfTitle'));
    doc.addPage(pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      build: (_) => [
        pw.Text(shop.shopName, style: pw.TextStyle(fontSize: 20, fontWeight: pw.FontWeight.bold)),
        pw.Text('${tr('reports.debtorsPdfTitle')} · ${formatDate(DateTime.now())}'),
        pw.SizedBox(height: 12),
        pw.TableHelper.fromTextArray(
          headers: [tr('customerForm.name'), tr('reports.phone'), tr('reports.owes'), tr('reports.limit')],
          data: [for (final c in list) [c.fullName, formatPhone(c.phone), formatMoney(c.balance, ''), formatMoney(c.creditLimit, '')]],
          cellAlignments: {2: pw.Alignment.centerRight, 3: pw.Alignment.centerRight},
        ),
        pw.SizedBox(height: 12),
        pw.Text('${tr('reports.totalOutstanding')}: ${formatMoney(total, shop.currency)}', style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
      ],
    ));
    await Printing.sharePdf(bytes: await doc.save(), filename: 'debtors.pdf');
  }

  @override
  Widget build(BuildContext context) {
    final shop = context.select<Session, Shop?>((s) => s.shop);
    if (shop == null) return const SizedBox.shrink();
    final cur = shop.currency;
    return LiveQuery<List<Customer>>(
      load: (repo) => repo.listCustomers(onlyOwing: true),
      builder: (context, list) {
        final total = list.fold(0, (n, c) => n + c.balance);
        if (list.isEmpty) return EmptyState(icon: Icons.verified_outlined, title: context.t('reports.noDebts'), text: context.t('reports.noDebtsText'));
        return ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 24), children: [
          StatTile(
            label: context.t('reports.totalOutstanding'),
            value: formatMoney(total, cur),
            caption: context.t('reports.customersOwe', {'count': list.length}),
            color: Brand.warning,
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: () => _sharePdf(shop, list, total), icon: const Icon(Icons.picture_as_pdf_outlined), label: Text(context.t('reports.sharePdf'))),
          const SizedBox(height: 10),
          Card(
            child: Column(children: [
              for (final c in list)
                ListTile(
                  title: Text(c.fullName, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text(c.phone == null ? context.t('common.noPhone') : formatPhone(c.phone)),
                  trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text(formatMoney(c.balance, cur), style: const TextStyle(fontWeight: FontWeight.w700)),
                    if (c.balance >= c.creditLimit)
                      Text(context.t('reports.atLimit'), style: const TextStyle(color: Brand.danger, fontSize: 12, fontWeight: FontWeight.w700))
                    else
                      Text(context.t('customers.ofLimit', {'limit': formatMoney(c.creditLimit, '')}), style: const TextStyle(color: Brand.muted, fontSize: 12)),
                  ]),
                  onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CustomerDetailScreen(customerId: c.id))),
                ),
            ]),
          ),
        ]);
      },
    );
  }
}
