import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/dates.dart';
import '../../logic/money.dart';
import '../../logic/receipt.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';

/// A sale's receipt: share it (WhatsApp/SMS), save as PDF or print it.
class ReceiptScreen extends StatelessWidget {
  const ReceiptScreen({super.key, required this.saleId, this.justSold = false});
  final String saleId;
  final bool justSold;

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final shop = session.shop;
    if (shop == null) return const SizedBox.shrink();
    final cur = shop.currency;
    return Scaffold(
      appBar: AppBar(title: Text(context.t(justSold ? 'receiptScreen.saleComplete' : 'receipt.receipt'))),
      body: LiveQuery<(SaleDetail?, List<Product>)>(
        load: (repo) async => (await repo.getSale(saleId), await repo.lowStockProducts(shop.lowStockThreshold)),
        builder: (context, data) {
          final sale = data.$1;
          if (sale == null) return const SizedBox.shrink();
          final soldNames = sale.items.map((i) => i.productName).toSet();
          final low = data.$2.where((p) => soldNames.contains(p.name)).toList();
          final style = paymentStyle(sale.paymentMethod);
          return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
            if (justSold)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Column(children: [
                  const CircleAvatar(radius: 30, backgroundColor: Brand.successSoft, child: Icon(Icons.check, color: Brand.success, size: 34)),
                  const SizedBox(height: 8),
                  Text(formatMoney(sale.total, cur), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
                ]),
              ),
            if (sale.voidedAt != null) ...[
              Notice.danger(text: context.t('receiptScreen.voidedOn', {'date': formatDateTime(sale.voidedAt!)})),
              const SizedBox(height: 12),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text(shop.shopName, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                  Text(shop.location ?? context.t('receipt.defaultLocation'), textAlign: TextAlign.center, style: const TextStyle(color: Brand.muted)),
                  const Divider(height: 24),
                  Text('${context.t('receipt.receipt')} ${sale.receiptNo}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text(
                    formatDateTime(sale.createdAt) + (sale.userName != null ? ' · ${context.t('receipt.servedBy')} ${sale.userName}' : ''),
                    style: const TextStyle(color: Brand.muted, fontSize: 13),
                  ),
                  if (sale.customerName != null) Text('${context.t('receipt.customer')}: ${sale.customerName}', style: const TextStyle(fontSize: 13)),
                  const Divider(height: 24),
                  for (final i in sale.items)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(i.productName),
                            Text('${i.quantity} × ${formatMoney(i.unitPrice, '')}', style: const TextStyle(color: Brand.muted, fontSize: 12)),
                          ]),
                        ),
                        Text(formatMoney(i.lineTotal, '')),
                      ]),
                    ),
                  const Divider(height: 24),
                  KeyValue(context.t('receipt.subtotal'), formatMoney(sale.subtotal, cur)),
                  if (sale.tax > 0) KeyValue(context.t('checkout.taxRate', {'rate': formatPercent(sale.taxRateBp)}), formatMoney(sale.tax, cur)),
                  KeyValue(context.t('receipt.total'), formatMoney(sale.total, cur), strong: true),
                  const SizedBox(height: 10),
                  Center(
                    child: Chip(
                      avatar: Icon(style.icon, color: style.color, size: 18),
                      label: Text(context.t('receipt.paidBy', {'method': context.t('payment.${sale.paymentMethod.name}')})),
                      backgroundColor: style.soft,
                      side: BorderSide.none,
                    ),
                  ),
                ]),
              ),
            ),
            if (low.isNotEmpty) ...[
              const SizedBox(height: 12),
              Notice(
                title: context.t('home.lowStock'),
                text: low.map((p) => '${p.name}: ${p.stock <= 0 ? context.t('stock.out') : context.t('stock.left', {'count': p.stock})}').join('\n'),
                icon: Icons.inventory_2_outlined,
              ),
            ],
            const SizedBox(height: 16),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => SharePlus.instance.share(ShareParams(text: receiptText(shop, sale))),
                  icon: const Icon(Icons.share),
                  label: Text(context.t('receiptScreen.share')),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async => Printing.sharePdf(bytes: await receiptPdf(shop, sale), filename: '${sale.receiptNo}.pdf'),
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: const Text('PDF'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => Printing.layoutPdf(onLayout: (_) => receiptPdf(shop, sale), name: sale.receiptNo),
                  icon: const Icon(Icons.print_outlined),
                  label: Text(context.t('receiptScreen.print')),
                ),
              ),
            ]),
            if (justSold) ...[
              const SizedBox(height: 12),
              FilledButton.icon(
                key: const ValueKey('new-sale'),
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.add_shopping_cart),
                label: Text(context.t('home.newSale')),
              ),
            ],
            if (session.isAdmin && sale.voidedAt == null) ...[
              const SizedBox(height: 12),
              TextButton.icon(
                style: TextButton.styleFrom(foregroundColor: Brand.danger),
                onPressed: () async {
                  final repo = context.read<Repository>();
                  final ok = await confirm(context, title: context.tr('receiptScreen.voidTitle'), message: context.tr('receiptScreen.voidText'), action: context.tr('receiptScreen.void'));
                  if (ok) await repo.voidSale(sale.id);
                },
                icon: const Icon(Icons.cancel_outlined),
                label: Text(context.t('receiptScreen.void')),
              ),
            ],
          ]);
        },
      ),
    );
  }
}
