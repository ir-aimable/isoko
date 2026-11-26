import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../logic/money.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import 'product_form_screen.dart';

enum _Filter { all, low, out }

class ProductsScreen extends StatefulWidget {
  const ProductsScreen({super.key});

  @override
  State<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends State<ProductsScreen> {
  String _q = '';
  _Filter _filter = _Filter.all;

  void _open([String? id]) => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ProductFormScreen(productId: id)));

  @override
  Widget build(BuildContext context) {
    final shop = context.select<Session, Shop?>((s) => s.shop);
    if (shop == null) return const SizedBox.shrink();
    return Scaffold(
      appBar: AppBar(title: Text(context.t('products.title'))),
      floatingActionButton: FloatingActionButton.extended(
        key: const ValueKey('add-product'),
        heroTag: 'fab-products',
        onPressed: _open,
        icon: const Icon(Icons.add),
        label: Text(context.t('home.addProduct')),
      ),
      body: LiveQuery<(List<Product>, int)>(
        load: (repo) async => (await repo.listProducts(search: _q), await repo.stockValue()),
        deps: [_q],
        builder: (context, data) {
          final all = data.$1;
          final low = all.where((p) => p.stock > 0 && p.stock <= shop.lowStockThreshold).length;
          final out = all.where((p) => p.stock <= 0).length;
          final shown = switch (_filter) {
            _Filter.all => all,
            _Filter.low => all.where((p) => p.stock > 0 && p.stock <= shop.lowStockThreshold).toList(),
            _Filter.out => all.where((p) => p.stock <= 0).toList(),
          };
          return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 96), children: [
            Text(context.t('products.subtitle', {'count': all.length, 'value': formatMoney(data.$2, shop.currency)}), style: const TextStyle(color: Brand.muted)),
            const SizedBox(height: 10),
            TextField(
              onChanged: (v) => setState(() => _q = v),
              decoration: InputDecoration(hintText: context.t('products.search'), prefixIcon: const Icon(Icons.search)),
            ),
            const SizedBox(height: 10),
            Wrap(spacing: 8, children: [
              ChoiceChip(label: Text(context.t('products.filterAll')), selected: _filter == _Filter.all, onSelected: (_) => setState(() => _filter = _Filter.all)),
              ChoiceChip(label: Text(context.t('products.filterLow', {'n': low})), selected: _filter == _Filter.low, onSelected: (_) => setState(() => _filter = _Filter.low)),
              ChoiceChip(label: Text(context.t('products.filterOut', {'n': out})), selected: _filter == _Filter.out, onSelected: (_) => setState(() => _filter = _Filter.out)),
            ]),
            const SizedBox(height: 10),
            if (shown.isEmpty)
              EmptyState(
                icon: Icons.inventory_2_outlined,
                title: context.t('products.nothingHere'),
                text: context.t(all.isEmpty ? 'products.emptyText' : 'products.noMatchFilter'),
              )
            else
              Card(
                child: Column(children: [
                  for (final p in shown)
                    ListTile(
                      title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(p.barcode ?? context.t('products.noBarcode')),
                      trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text(formatMoney(p.unitPrice, shop.currency), style: const TextStyle(fontWeight: FontWeight.w700)),
                        Text(
                          p.stock <= 0 ? context.t('stock.out') : context.t('stock.inStock', {'count': p.stock}),
                          style: TextStyle(fontSize: 12, color: p.stock <= 0 ? Brand.danger : (p.stock <= shop.lowStockThreshold ? Brand.warning : Brand.muted)),
                        ),
                      ]),
                      onTap: () => _open(p.id),
                    ),
                ]),
              ),
          ]);
        },
      ),
    );
  }
}
