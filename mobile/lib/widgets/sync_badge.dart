import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../sync/sync_engine.dart';
import '../theme.dart';
import 'ui.dart';

/// Small pill showing whether this phone's records are backed up. Tap to sync now.
class SyncBadge extends StatelessWidget {
  const SyncBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncEngine>();
    final (label, color, icon) = switch (sync.state) {
      SyncState.syncing => (context.t('sync.syncing'), Brand.info, Icons.sync),
      SyncState.offline => (
          sync.pending > 0 ? context.t('sync.offlineSaved', {'count': sync.pending}) : context.t('sync.offline'),
          Brand.muted,
          Icons.cloud_off
        ),
      SyncState.error || SyncState.phoneTaken => (context.t('sync.issue'), Brand.danger, Icons.error_outline),
      SyncState.notLinked || SyncState.needsUnlock => (context.t('sync.notLinked'), Brand.warning, Icons.cloud_queue),
      SyncState.idle when sync.issues > 0 => (context.t('sync.issue'), Brand.danger, Icons.error_outline),
      SyncState.idle when sync.pending > 0 => (context.t('sync.toSync', {'count': sync.pending}), Brand.warning, Icons.cloud_upload_outlined),
      SyncState.idle => (context.t('sync.synced'), Brand.success, Icons.cloud_done_outlined),
    };
    return Semantics(
      button: true,
      label: context.t('sync.a11y', {'label': label}),
      excludeSemantics: true,
      child: ActionChip(
        avatar: Icon(icon, size: 18, color: color),
        label: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w600)),
        side: BorderSide(color: color.withValues(alpha: 0.4)),
        backgroundColor: Colors.white,
        onPressed: () => unawaited(sync.syncNow()),
      ),
    );
  }
}
