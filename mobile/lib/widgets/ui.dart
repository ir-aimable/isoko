import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../data/repository.dart';
import '../i18n/i18n.dart';
import '../theme.dart';

extension Tr on BuildContext {
  /// Translate and rebuild when the language changes.
  String t(String key, [Map<String, Object?> args = const {}]) => watch<I18n>().t(key, args);

  /// Translate once (inside callbacks).
  String tr(String key, [Map<String, Object?> args = const {}]) => read<I18n>().t(key, args);
}

void toast(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message), backgroundColor: error ? Brand.danger : null, duration: const Duration(milliseconds: 2500)));
}

Future<bool> confirm(BuildContext context, {required String title, required String message, required String action, bool danger = true}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(ctx.tr('common.cancel'))),
        TextButton(
          onPressed: () => Navigator.pop(ctx, true),
          style: TextButton.styleFrom(foregroundColor: danger ? Brand.danger : null),
          child: Text(action),
        ),
      ],
    ),
  );
  return ok ?? false;
}

/// Loads data from the local database and reloads it whenever any record changes
/// (on this phone or from the cloud), so every screen is always current.
class LiveQuery<T> extends StatefulWidget {
  const LiveQuery({super.key, required this.load, required this.builder, this.deps = const []});

  final Future<T> Function(Repository repo) load;
  final Widget Function(BuildContext context, T data) builder;

  /// Reload when these change (e.g. a search text).
  final List<Object?> deps;

  @override
  State<LiveQuery<T>> createState() => _LiveQueryState<T>();
}

class _LiveQueryState<T> extends State<LiveQuery<T>> {
  T? _data;
  Object? _error;
  bool _loaded = false;
  StreamSubscription<bool>? _sub;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    final repo = context.read<Repository>();
    _sub = repo.changes.listen((_) => _reload());
    _reload();
  }

  @override
  void didUpdateWidget(covariant LiveQuery<T> old) {
    super.didUpdateWidget(old);
    if (old.deps.length != widget.deps.length || !List.generate(widget.deps.length, (i) => old.deps[i] == widget.deps[i]).every((x) => x)) {
      _reload();
    }
  }

  Future<void> _reload() async {
    final gen = ++_generation;
    try {
      final data = await widget.load(context.read<Repository>());
      if (!mounted || gen != _generation) return;
      setState(() {
        _data = data;
        _error = null;
        _loaded = true;
      });
    } catch (e) {
      if (!mounted || gen != _generation) return;
      setState(() => _error = e);
    }
  }

  @override
  void dispose() {
    unawaited(_sub?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null && !_loaded) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text('$_error')));
    if (!_loaded) return const Center(child: CircularProgressIndicator());
    return widget.builder(context, _data as T);
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.text, this.action});
  final IconData icon;
  final String title;
  final String? text;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            CircleAvatar(radius: 32, backgroundColor: Brand.primarySoft, child: Icon(icon, size: 30, color: Brand.primary)),
            const SizedBox(height: 16),
            Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            if (text != null) ...[
              const SizedBox(height: 6),
              Text(text!, textAlign: TextAlign.center, style: const TextStyle(color: Brand.muted)),
            ],
            if (action != null) ...[const SizedBox(height: 20), action!],
          ]),
        ),
      );
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 20, 4, 8),
        child: Row(children: [
          Expanded(
            child: Text(text.toUpperCase(), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Brand.muted, letterSpacing: 0.6)),
          ),
          ?trailing,
        ]),
      );
}

/// Coloured notice box (warnings, errors, info).
class Notice extends StatelessWidget {
  const Notice({super.key, required this.text, this.title, this.color = Brand.warning, this.soft = Brand.warningSoft, this.icon = Icons.info_outline, this.onTap});
  final String? title;
  final String text;
  final Color color;
  final Color soft;
  final IconData icon;
  final VoidCallback? onTap;

  const Notice.danger({super.key, required this.text, this.title, this.onTap})
      : color = Brand.danger,
        soft = Brand.dangerSoft,
        icon = Icons.block;

  @override
  Widget build(BuildContext context) => Material(
        color: soft,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icon, color: color),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (title != null) Text(title!, style: TextStyle(fontWeight: FontWeight.w700, color: color)),
                  Text(text, style: TextStyle(color: color)),
                ]),
              ),
              if (onTap != null) Icon(Icons.chevron_right, color: color),
            ]),
          ),
        ),
      );
}

/// A label + big value tile.
class StatTile extends StatelessWidget {
  const StatTile({super.key, required this.label, required this.value, this.caption, this.color});
  final String label;
  final String value;
  final String? caption;
  final Color? color;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: const TextStyle(color: Brand.muted, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(value, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: color ?? Brand.ink)),
            ),
            if (caption != null) Text(caption!, style: const TextStyle(color: Brand.muted, fontSize: 13)),
          ]),
        ),
      );
}

/// Label/value row used in totals.
class KeyValue extends StatelessWidget {
  const KeyValue(this.label, this.value, {super.key, this.strong = false, this.color});
  final String label;
  final String value;
  final bool strong;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(fontSize: strong ? 18 : 15, fontWeight: strong ? FontWeight.w800 : FontWeight.w500, color: color);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [Expanded(child: Text(label, style: style)), Text(value, style: style)]),
    );
  }
}
