bool isValidPin(String pin) => RegExp(r'^\d{4}$').hasMatch(pin);

/// PINs that are too easy to guess: 1111, 1234, 9876 …
bool isWeakPin(String pin) {
  if (RegExp(r'^(\d)\1{3}$').hasMatch(pin)) return true;
  return '0123456789'.contains(pin) || '9876543210'.contains(pin);
}
