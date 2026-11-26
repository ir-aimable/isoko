import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/money.dart';
import '../../state/cart.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import 'checkout_screen.dart';
import 'scanner_screen.dart';

/// Product picker for a new sale. Tap to add; the cart bar leads to checkout.
class SellScreen extends StatefulWidget {
  const SellScreen({super.key});

  @override
  State<SellScreen> createState() => _SellScreenState();
}

class _SellScreenState extends State<SellScreen> {
  final _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _add(Product p) {
    final result = context.read<Cart>().add(p);
    switch (result) {
      case AddResult.outOfStock:
        toast(context, context.tr('sell.outOfStock', {'name': p.name}), error: true);
      case AddResult.limitReached:
        toast(context, context.tr('sell.onlyLeft', {'count': p.stock, 'name': p.name}), error: true);
      case AddResult.added:
        break;
    }
  }

  Future<void> _scan() async {
    final repo = context.read<Repository>();
    final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScannerScreen()));
    if (code == null || !mounted) return;
    final p = await repo.findProductByBarcode(code);
    if (!mounted) return;
    if (p == null) {
      toast(context, context.tr('scanner.notFound', {'code': code}), error: true);
    } else {
      _add(p);
      toast(context, context.tr('scanner.added', {'name': p.name, 'price': formatMoney(p.unitPrice)}));
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<Cart>();
    final shop = context.select<Session, Shop?>((s) => s.shop);
    final totals = cart.totals(shop?.taxRateBp ?? 0);
    final currency = shop?.currency ?? 'RWF';

    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('tabs.sell')),
        actions: [
          if (!cart.isEmpty)
            IconButton(tooltip: context.t('sell.clearCart'), icon: const Icon(Icons.remove_shopping_cart_outlined), onPressed: cart.clear),
        ],
      ),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Row(children: [
            Expanded(
              child: TextField(
                key: const ValueKey('sell-search'),
                controller: _search,
                onChanged: (v) => setState(() => _query = v),
                decoration: InputDecoration(
                  hintText: context.t('sell.search'),
                  prefixIcon: const Icon(Icons.search),
                  suffixIcon: _query.isEmpty
                      ? null
                      : IconButton(
                          tooltip: context.t('common.clearSearch'),
                          icon: const Icon(Icons.close),
                          onPressed: () => setState(() {
                            _search.clear();
                            _query = '';
                          }),
                        ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            IconButton.filled(
              tooltip: context.t('sell.scan'),
              onPressed: _scan,
              icon: const Icon(Icons.qr_code_scanner),
              style: IconButton.styleFrom(minimumSize: const Size(52, 52), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
            ),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Text(context.t('sell.subtitle'), style: const TextStyle(color: Brand.muted, fontSize: 13)),
        ),
        Expanded(
          child: LiveQuery<List<Product>>(
            load: (repo) => repo.listProducts(search: _query),
            deps: [_query],
            builder: (context, products) {
              if (products.isEmpty) {
                return EmptyState(
                  icon: Icons.inventory_2_outlined,
                  title: context.t(_query.isEmpty ? 'sell.noProducts' : 'sell.noMatch'),
                  text: context.t(_query.isEmpty ? 'sell.noProductsText' : 'sell.noMatchText'),
                );
              }
              return GridView.builder(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 100),
                gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 220, mainAxisExtent: 120, crossAxisSpacing: 10, mainAxisSpacing: 10),
                itemCount: products.length,
                itemBuilder: (context, i) {
                  final p = products[i];
                  final inCart = cart.quantityOf(p.id);
                  final out = p.stock <= 0;
                  return Card(
                    key: ValueKey('product-${p.name}'),
                    color: inCart > 0 ? Brand.primarySoft : Colors.white,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(16),
                      onTap: () => _add(p),
                      onLongPress: inCart > 0 ? () => cart.decrement(p.id) : null,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(p.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700))),
                            if (inCart > 0)
                              CircleAvatar(radius: 12, backgroundColor: Brand.primary, child: Text('$inCart', style: const TextStyle(color: Colors.white, fontSize: 12))),
                          ]),
                          const Spacer(),
                          Text(formatMoney(p.unitPrice, currency), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                          Text(
                            out ? context.t('stock.out') : context.t('stock.inStock', {'count': p.stock}),
                            style: TextStyle(fontSize: 12, color: out ? Brand.danger : (p.stock <= (shop?.lowStockThreshold ?? 5) ? Brand.warning : Brand.muted)),
                          ),
                        ]),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ]),
      bottomSheet: cart.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: FilledButton(
                  key: const ValueKey('to-checkout'),
                  onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const CheckoutScreen())),
                  child: Row(children: [
                    Expanded(child: Text(context.t('sell.inCart', {'count': totals.itemCount}), overflow: TextOverflow.ellipsis)),
                    Text(formatMoney(totals.total, currency)),
                    const Icon(Icons.chevron_right),
                  ]),
                ),
              ),
            ),
    );
  }
}
