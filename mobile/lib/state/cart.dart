import 'package:flutter/foundation.dart';

import '../data/models.dart';
import '../logic/cart.dart';

enum AddResult { added, outOfStock, limitReached }

/// The sale being built at the till.
class Cart extends ChangeNotifier {
  final List<CartLine> _lines = [];

  List<CartLine> get lines => List.unmodifiable(_lines);
  bool get isEmpty => _lines.isEmpty;
  int get itemCount => _lines.fold(0, (n, l) => n + l.quantity);

  CartTotals totals(int taxRateBp) => computeTotals(_lines, taxRateBp);

  int quantityOf(String productId) => _lines.where((l) => l.productId == productId).fold(0, (n, l) => n + l.quantity);

  AddResult add(Product p) {
    if (p.stock <= 0) return AddResult.outOfStock;
    final i = _lines.indexWhere((l) => l.productId == p.id);
    if (i >= 0) {
      if (_lines[i].quantity >= _lines[i].stock) return AddResult.limitReached;
      _lines[i].quantity++;
    } else {
      _lines.add(CartLine(productId: p.id, name: p.name, unitPrice: p.unitPrice, quantity: 1, stock: p.stock));
    }
    notifyListeners();
    return AddResult.added;
  }

  void increment(String productId) {
    final i = _lines.indexWhere((l) => l.productId == productId);
    if (i < 0 || _lines[i].quantity >= _lines[i].stock) return;
    _lines[i].quantity++;
    notifyListeners();
  }

  void decrement(String productId) {
    final i = _lines.indexWhere((l) => l.productId == productId);
    if (i < 0) return;
    if (_lines[i].quantity <= 1) {
      _lines.removeAt(i);
    } else {
      _lines[i].quantity--;
    }
    notifyListeners();
  }

  void remove(String productId) {
    _lines.removeWhere((l) => l.productId == productId);
    notifyListeners();
  }

  void clear() {
    _lines.clear();
    notifyListeners();
  }
}
