// The credit rule (objective 3).
//
//   newBalance = currentBalance + saleAmount
//   IF newBalance > creditLimit THEN block the sale
//
// The same rule is checked three times: live on the checkout screen, again
// inside the database transaction that saves the sale (repository.dart), and
// finally by PostgreSQL when the sale reaches the cloud (trigger
// enforce_credit_limit), so two phones selling offline cannot both slip through.

class CreditDecision {
  const CreditDecision({required this.approved, required this.newBalance, required this.available, required this.shortBy});

  final bool approved;

  /// Balance after this sale.
  final int newBalance;

  /// Credit still available before this sale (never negative).
  final int available;

  /// How far over the limit this sale would go (0 when approved).
  final int shortBy;
}

CreditDecision approveCreditSale({required int balance, required int creditLimit, required int saleAmount}) {
  final newBalance = balance + saleAmount;
  final available = creditLimit - balance > 0 ? creditLimit - balance : 0;
  if (newBalance > creditLimit) {
    return CreditDecision(approved: false, newBalance: newBalance, available: available, shortBy: newBalance - creditLimit);
  }
  return CreditDecision(approved: true, newBalance: newBalance, available: available, shortBy: 0);
}

/// 0..1 share of the limit already used (for progress bars).
double creditUsage(int balance, int creditLimit) {
  if (creditLimit <= 0) return balance > 0 ? 1 : 0;
  return (balance / creditLimit).clamp(0, 1).toDouble();
}

class CreditLimitExceeded implements Exception {
  const CreditLimitExceeded(this.decision);
  final CreditDecision decision;
  @override
  String toString() => 'Credit limit exceeded by ${decision.shortBy}';
}
