import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../../theme.dart';
import '../../widgets/ui.dart';

/// Shows a new recovery code once. [onDone] runs after the person confirms they wrote it down.
class RecoveryCodeScreen extends StatefulWidget {
  const RecoveryCodeScreen({super.key, required this.code, required this.shopName, required this.onDone, this.isNew = false});
  final String code;
  final String shopName;
  final bool isNew;
  final VoidCallback onDone;

  @override
  State<RecoveryCodeScreen> createState() => _RecoveryCodeScreenState();
}

class _RecoveryCodeScreenState extends State<RecoveryCodeScreen> {
  bool _confirmed = false;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      child: Scaffold(
        appBar: AppBar(automaticallyImplyLeading: false, title: Text(context.t(widget.isNew ? 'recovery.saveNewTitle' : 'recovery.saveTitle'))),
        body: ListView(padding: const EdgeInsets.all(20), children: [
          Text(context.t('recovery.lead'), style: const TextStyle(fontSize: 15)),
          const SizedBox(height: 20),
          Card(
            color: Brand.primarySoft,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 12),
              child: Semantics(
                label: context.t('recovery.codeLabel', {'spaced': widget.code.split('').join(' ')}),
                child: SelectableText(
                  widget.code,
                  key: const ValueKey('recovery-code'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: 3, fontFamily: 'monospace', color: Brand.primary),
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: widget.code));
                  toast(context, context.tr('recovery.copied'));
                },
                icon: const Icon(Icons.copy),
                label: Text(context.t('recovery.copy')),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => SharePlus.instance.share(ShareParams(text: context.tr('recovery.shareMessage', {'shop': widget.shopName, 'code': widget.code}))),
                icon: const Icon(Icons.share),
                label: Text(context.t('recovery.share')),
              ),
            ),
          ]),
          const SizedBox(height: 20),
          for (final tip in ['recovery.tip1', 'recovery.tip2', 'recovery.tip3'])
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.check_circle_outline, size: 20, color: Brand.primary),
                const SizedBox(width: 10),
                Expanded(child: Text(context.t(tip))),
              ]),
            ),
          const SizedBox(height: 12),
          CheckboxListTile(
            key: const ValueKey('recovery-confirm'),
            value: _confirmed,
            onChanged: (v) => setState(() => _confirmed = v ?? false),
            controlAffinity: ListTileControlAffinity.leading,
            contentPadding: EdgeInsets.zero,
            title: Text(context.t('recovery.confirm')),
          ),
          const SizedBox(height: 12),
          FilledButton(onPressed: _confirmed ? widget.onDone : null, child: Text(context.t('common.continue'))),
        ]),
      ),
    );
  }
}
