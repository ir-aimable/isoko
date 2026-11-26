import 'money.dart';

class CartLine {
  CartLine({required this.productId, required this.name, required this.unitPrice, required this.quantity, required this.stock});

  final String productId;
  final String name;
  final int unitPrice;
  int quantity;

  /// Stock on hand when the product was added (the cart never takes more).
  final int stock;

  int get lineTotal => unitPrice * quantity;
}

class CartTotals {
  const CartTotals({required this.itemCount, required this.subtotal, required this.tax, required this.total});
  final int itemCount;
  final int subtotal;
  final int tax;
  final int total;

  static const empty = CartTotals(itemCount: 0, subtotal: 0, tax: 0, total: 0);
}

/// Subtotal, tax and total, calculated by the app (never typed by the trader).
CartTotals computeTotals(Iterable<CartLine> lines, int taxRateBp) {
  var subtotal = 0;
  var count = 0;
  for (final l in lines) {
    subtotal += l.lineTotal;
    count += l.quantity;
  }
  final tax = taxFor(subtotal, taxRateBp);
  return CartTotals(itemCount: count, subtotal: subtotal, tax: tax, total: subtotal + tax);
}
