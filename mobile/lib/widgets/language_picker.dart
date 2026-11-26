import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../i18n/i18n.dart';
import '../settings.dart';
import '../theme.dart';

/// The four app languages as chips. The choice is remembered on the phone.
class LanguagePicker extends StatelessWidget {
  const LanguagePicker({super.key});

  @override
  Widget build(BuildContext context) {
    final i18n = context.watch<I18n>();
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      alignment: WrapAlignment.center,
      children: [
        for (final l in AppLanguage.values)
          ChoiceChip(
            label: Text(l.label),
            selected: i18n.language == l,
            selectedColor: Brand.primarySoft,
            onSelected: (_) {
              i18n.language = l;
              context.read<AppSettings>().setLanguage(l);
            },
          ),
      ],
    );
  }
}
