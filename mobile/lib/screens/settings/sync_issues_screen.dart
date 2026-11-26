import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/dates.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../sell/receipt_screen.dart';

/// Records the cloud refused. The usual case: two phones sold on credit to the
/// same customer while offline, and together they went over the limit. The
/// owner settles the sale another way (cash / MoMo) or cancels it.
class SyncIssuesScreen extends StatelessWidget {
  const SyncIssuesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('issues.title'))),
      body: LiveQuery<List<SyncIssue>>(
        load: (repo) => repo.syncIssues(),
        builder: (context, issues) {
          if (issues.isEmpty) return EmptyState(icon: Icons.cloud_done_outlined, title: context.t('issues.none'));
          return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
            Text(context.t('issues.lead'), style: const TextStyle(color: Brand.muted)),
            const SizedBox(height: 12),
            for (final i in issues) ...[_IssueCard(issue: i), const SizedBox(height: 10)],
          ]);
        },
      ),
    );
  }
}

class _IssueCard extends StatelessWidget {
  const _IssueCard({required this.issue});
  final SyncIssue issue;

  @override
  Widget build(BuildContext context) {
    final repo = context.read<Repository>();
    final known = const {'CREDIT_LIMIT_EXCEEDED', 'FORBIDDEN', 'MISSING_PARENT', 'PHONE_TAKEN', 'VALIDATION', 'OWNER_PROTECTED'}.contains(issue.code);
    final isCreditSale = issue.table == 'sales' && issue.code == 'CREDIT_LIMIT_EXCEEDED';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const Icon(Icons.error_outline, color: Brand.danger),
            const SizedBox(width: 8),
            Expanded(child: Text(context.t('issues.table.${issue.table}'), style: const TextStyle(fontWeight: FontWeight.w700))),
            Text(formatDateTime(issue.createdAt), style: const TextStyle(color: Brand.muted, fontSize: 12)),
          ]),
          const SizedBox(height: 6),
          Text(known ? context.t('issues.code.${issue.code}') : issue.message),
          const SizedBox(height: 12),
          if (issue.table == 'sales')
            TextButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ReceiptScreen(saleId: issue.rowId))),
              child: Text(context.t('issues.viewSale')),
            ),
          if (isCreditSale) ...[
            FilledButton(
              onPressed: () async {
                await repo.settleSaleAs(issue.rowId, PaymentMethod.cash);
                if (context.mounted) toast(context, context.tr('issues.settled'));
              },
              child: Text(context.t('issues.paidCash')),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () async {
                await repo.settleSaleAs(issue.rowId, PaymentMethod.momo);
                if (context.mounted) toast(context, context.tr('issues.settled'));
              },
              child: Text(context.t('issues.paidMomo')),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: Brand.danger),
              onPressed: () async {
                final ok = await confirm(context, title: context.tr('receiptScreen.voidTitle'), message: context.tr('receiptScreen.voidText'), action: context.tr('receiptScreen.void'));
                if (ok) await repo.voidSale(issue.rowId);
              },
              child: Text(context.t('receiptScreen.void')),
            ),
          ] else
            OutlinedButton.icon(onPressed: () => repo.retryIssue(issue), icon: const Icon(Icons.refresh), label: Text(context.t('issues.retry'))),
        ]),
      ),
    );
  }
}
