// SRS section 5 - Credit validation logic (core rule)
//
// FUNCTION approveCreditSale(customer, saleAmount)
//   newDebt = customer.currentDebt + saleAmount
//   IF newDebt > customer.creditCeiling THEN
//     SHOW red alert "Credit limit exceeded"
//     RETURN false   // checkout blocked
//   RETURN true

export interface CreditCustomer {
  currentDebt: number;
  creditCeiling: number;
}

export interface CreditDecision {
  approved: boolean;
  newDebt: number;
  available: number;
  shortBy: number;
  message: string | null;
}

export function approveCreditSale(customer: CreditCustomer, saleAmount: number): CreditDecision {
  const newDebt = customer.currentDebt + saleAmount;
  const available = Math.max(0, customer.creditCeiling - customer.currentDebt);
  if (newDebt > customer.creditCeiling) {
    return {
      approved: false,
      newDebt,
      available,
      shortBy: newDebt - customer.creditCeiling,
      message: 'Credit limit exceeded',
    };
  }
  return { approved: true, newDebt, available, shortBy: 0, message: null };
}

/** 0..1 share of the credit ceiling already used (for progress bars). */
export function creditUsage(currentDebt: number, creditCeiling: number): number {
  if (creditCeiling <= 0) return currentDebt > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, currentDebt / creditCeiling));
}
