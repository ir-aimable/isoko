import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../logic/dates.dart';
import '../../logic/money.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../home_screen.dart';

/// Every sale on one day, with the day's total. Arrows move between days.
class SalesHistoryScreen extends StatefulWidget {
  const SalesHistoryScreen({super.key, this.day});
  final DateTime? day;

  @override
  State<SalesHistoryScreen> createState() => _SalesHistoryScreenState();
}

class _SalesHistoryScreenState extends State<SalesHistoryScreen> {
  late DateTime _day = startOfDay(widget.day ?? DateTime.now());

  @override
  Widget build(BuildContext context) {
    final cur = context.select<Session, String>((s) => s.shop?.currency ?? 'RWF');
    final isToday = isSameDay(_day, DateTime.now());
    return Scaffold(
      appBar: AppBar(title: Text(context.t('home.salesHistory'))),
      body: Column(children: [
        Row(children: [
          IconButton(tooltip: context.t('reports.previousDay'), icon: const Icon(Icons.chevron_left), onPressed: () => setState(() => _day = addDays(_day, -1))),
          Expanded(child: Text(formatDayLabel(_day), textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
          IconButton(
            tooltip: context.t('reports.nextDay'),
            icon: const Icon(Icons.chevron_right),
            onPressed: isToday ? null : () => setState(() => _day = addDays(_day, 1)),
          ),
        ]),
        Expanded(
          child: LiveQuery<List<SaleSummary>>(
            load: (repo) => repo.listSales(from: _day, to: addDays(_day, 1)),
            deps: [_day],
            builder: (context, sales) {
              if (sales.isEmpty) return EmptyState(icon: Icons.receipt_long_outlined, title: context.t('reports.noSalesDay'));
              final total = sales.where((s) => s.voidedAt == null).fold(0, (n, s) => n + s.total);
              return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
                StatTile(label: context.t('reports.totalSales'), value: formatMoney(total, cur), caption: context.t('home.salesCount', {'count': sales.length}), color: Brand.primary),
                const SizedBox(height: 12),
                Card(child: Column(children: [for (final s in sales) SaleTile(sale: s, currency: cur)])),
              ]);
            },
          ),
        ),
      ]),
    );
  }
}
