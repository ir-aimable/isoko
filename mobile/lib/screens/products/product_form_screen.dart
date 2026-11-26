import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../data/models.dart';
import '../../data/repository.dart';
import '../../logic/money.dart';
import '../../state/session.dart';
import '../../theme.dart';
import '../../widgets/ui.dart';
import '../sell/scanner_screen.dart';

/// Add or edit a product. Stock changes are recorded as adjustments (received,
/// damaged, counted) so the stock level is always explainable.
class ProductFormScreen extends StatefulWidget {
  const ProductFormScreen({super.key, this.productId});
  final String? productId;

  @override
  State<ProductFormScreen> createState() => _ProductFormScreenState();
}

class _ProductFormScreenState extends State<ProductFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _price = TextEditingController();
  final _barcode = TextEditingController();
  final _stock = TextEditingController(text: '0');
  Product? _existing;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (widget.productId != null) {
      final p = await context.read<Repository>().getProduct(widget.productId!);
      if (p != null) {
        _existing = p;
        _name.text = p.name;
        _price.text = '${p.unitPrice}';
        _barcode.text = p.barcode ?? '';
        _stock.text = '${p.stock}';
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  void dispose() {
    for (final c in [_name, _price, _barcode, _stock]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final repo = context.read<Repository>();
    final userId = context.read<Session>().user!.id;
    setState(() => _busy = true);
    try {
      await repo.saveProduct(
        id: _existing?.id,
        name: _name.text,
        barcode: _barcode.text,
        unitPrice: parseAmount(_price.text)!,
        stock: int.parse(_stock.text.trim()),
        userId: userId,
      );
      if (!mounted) return;
      toast(context, context.tr(_existing == null ? 'productForm.added' : 'productForm.updated'));
      Navigator.pop(context);
    } on AppException catch (e) {
      if (mounted) toast(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _adjust(StockReason reason) async {
    final qty = await showDialog<int>(context: context, builder: (_) => _QuantityDialog(reason: reason));
    if (qty == null || qty == 0 || !mounted) return;
    final repo = context.read<Repository>();
    await repo.adjustStock(productId: _existing!.id, quantity: reason == StockReason.damaged ? -qty : qty, reason: reason, userId: context.read<Session>().user!.id);
    final p = await repo.getProduct(_existing!.id);
    if (!mounted || p == null) return;
    setState(() {
      _existing = p;
      _stock.text = '${p.stock}';
    });
    toast(context, context.tr('productForm.stockNow', {'count': p.stock}));
  }

  Future<void> _delete() async {
    final repo = context.read<Repository>();
    final ok = await confirm(context,
        title: context.tr('productForm.deleteTitle'), message: context.tr('productForm.deleteText', {'name': _existing!.name}), action: context.tr('common.delete'));
    if (!ok) return;
    await repo.deleteProduct(_existing!.id);
    if (!mounted) return;
    toast(context, context.tr('productForm.deleted'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final shop = context.select<Session, Shop?>((s) => s.shop);
    if (shop == null) return const SizedBox.shrink();
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    return Scaffold(
      appBar: AppBar(title: Text(context.t(_existing == null ? 'productForm.newTitle' : 'productForm.editTitle'))),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          TextFormField(
            key: const ValueKey('product-name'),
            controller: _name,
            textCapitalization: TextCapitalization.sentences,
            decoration: InputDecoration(labelText: context.t('productForm.name'), hintText: context.t('productForm.namePlaceholder')),
            validator: (v) => (v ?? '').trim().isEmpty ? context.tr('productForm.errName') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('product-price'),
            controller: _price,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: context.t('productForm.price', {'currency': shop.currency})),
            validator: (v) => (parseAmount(v ?? '') ?? 0) <= 0 ? context.tr('productForm.errPrice') : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _barcode,
            decoration: InputDecoration(
              labelText: context.t('productForm.barcode'),
              hintText: context.t('productForm.barcodePlaceholder'),
              suffixIcon: IconButton(
                tooltip: context.t('sell.scan'),
                icon: const Icon(Icons.qr_code_scanner),
                onPressed: () async {
                  final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => ScannerScreen(title: context.tr('scanner.titleCapture'))));
                  if (code != null) _barcode.text = code;
                },
              ),
            ),
          ),
          const SizedBox(height: 14),
          TextFormField(
            key: const ValueKey('product-stock'),
            controller: _stock,
            keyboardType: const TextInputType.numberWithOptions(signed: true),
            decoration: InputDecoration(
              labelText: context.t(_existing == null ? 'productForm.quantity' : 'productForm.countedQuantity'),
              helperText: context.t('productForm.lowStockNote', {'n': shop.lowStockThreshold}),
            ),
            validator: (v) => int.tryParse((v ?? '').trim()) == null ? context.tr('productForm.errStock') : null,
          ),
          if (_existing != null) ...[
            const SizedBox(height: 14),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(onPressed: () => _adjust(StockReason.restock), icon: const Icon(Icons.add_box_outlined), label: Text(context.t('productForm.received'))),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => _adjust(StockReason.damaged),
                  icon: const Icon(Icons.remove_circle_outline),
                  label: Text(context.t('productForm.damaged')),
                ),
              ),
            ]),
          ],
          const SizedBox(height: 24),
          FilledButton(key: const ValueKey('product-save'), onPressed: _busy ? null : _save, child: Text(context.t('common.save'))),
          if (_existing != null) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Brand.danger),
              onPressed: _delete,
              icon: const Icon(Icons.delete_outline),
              label: Text(context.t('productForm.delete')),
            ),
          ],
        ]),
      ),
    );
  }
}

class _QuantityDialog extends StatefulWidget {
  const _QuantityDialog({required this.reason});
  final StockReason reason;

  @override
  State<_QuantityDialog> createState() => _QuantityDialogState();
}

class _QuantityDialogState extends State<_QuantityDialog> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(context.t(widget.reason == StockReason.restock ? 'productForm.receivedTitle' : 'productForm.damagedTitle')),
        content: TextField(controller: _c, autofocus: true, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: context.t('productForm.howMany'))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: Text(context.t('common.cancel'))),
          TextButton(onPressed: () => Navigator.pop(context, int.tryParse(_c.text.trim())?.abs()), child: Text(context.t('common.save'))),
        ],
      );
}
