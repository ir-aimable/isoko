import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import 'ui.dart';

/// Four PIN dots and a numeric keypad. Calls [onCompleted] after the 4th digit.
class PinPad extends StatefulWidget {
  const PinPad({super.key, required this.onCompleted, this.error, this.enabled = true});

  final Future<void> Function(String pin) onCompleted;
  final String? error;
  final bool enabled;

  @override
  State<PinPad> createState() => _PinPadState();
}

class _PinPadState extends State<PinPad> {
  String _pin = '';
  bool _busy = false;

  Future<void> _press(String d) async {
    if (!widget.enabled || _busy || _pin.length >= 4) return;
    unawaited(HapticFeedback.selectionClick());
    setState(() => _pin += d);
    if (_pin.length == 4) {
      setState(() => _busy = true);
      try {
        await widget.onCompleted(_pin);
      } finally {
        if (mounted) {
          setState(() {
            _pin = '';
            _busy = false;
          });
        }
      }
    }
  }

  void _delete() {
    if (_pin.isEmpty || _busy) return;
    setState(() => _pin = _pin.substring(0, _pin.length - 1));
  }

  @override
  Widget build(BuildContext context) {
    Widget key(String d) => _Key(
          label: d,
          semantics: context.t('pin.digit', {'d': d}),
          onTap: () => _press(d),
        );
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: List.generate(
          4,
          (i) => AnimatedContainer(
            duration: const Duration(milliseconds: 120),
            margin: const EdgeInsets.symmetric(horizontal: 10),
            width: 18,
            height: 18,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: i < _pin.length ? Brand.primary : Colors.transparent,
              border: Border.all(color: widget.error != null ? Brand.danger : Brand.primary, width: 2),
            ),
          ),
        ),
      ),
      SizedBox(
        height: 44,
        child: Center(
          child: _busy
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : Text(widget.error ?? '', textAlign: TextAlign.center, style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w600)),
        ),
      ),
      for (final row in const [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']])
        Row(mainAxisAlignment: MainAxisAlignment.center, children: row.map(key).toList()),
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        const SizedBox(width: 88, height: 72),
        key('0'),
        SizedBox(
          width: 88,
          height: 72,
          child: IconButton(
            tooltip: context.t('pin.deleteDigit'),
            onPressed: _delete,
            icon: const Icon(Icons.backspace_outlined),
          ),
        ),
      ]),
    ]);
  }
}

class _Key extends StatelessWidget {
  const _Key({required this.label, required this.semantics, required this.onTap});
  final String label;
  final String semantics;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(6),
        child: Semantics(
          button: true,
          label: semantics,
          excludeSemantics: true,
          child: Material(
            color: Colors.white,
            shape: const CircleBorder(side: BorderSide(color: Brand.border)),
            child: InkWell(
              key: ValueKey('pin-$label'),
              customBorder: const CircleBorder(),
              onTap: onTap,
              child: SizedBox(
                width: 76,
                height: 60,
                child: Center(child: Text(label, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w600))),
              ),
            ),
          ),
        ),
      );
}
