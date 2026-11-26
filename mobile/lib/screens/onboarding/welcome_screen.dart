import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../widgets/language_picker.dart';
import '../../widgets/ui.dart';
import 'register_screen.dart';
import 'restore_screen.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    Widget feature(IconData icon, String title, String text) => Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Row(children: [
            CircleAvatar(backgroundColor: Brand.primarySoft, child: Icon(icon, color: Brand.primary)),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                Text(text, style: const TextStyle(color: Brand.muted)),
              ]),
            ),
          ]),
        );

    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 16),
          Center(
            child: Container(
              width: 84,
              height: 84,
              decoration: BoxDecoration(color: Brand.primary, borderRadius: BorderRadius.circular(24)),
              child: const Icon(Icons.storefront, color: Colors.white, size: 44),
            ),
          ),
          const SizedBox(height: 16),
          Text(context.t('app.name'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800)),
          Text(context.t('app.tagline'), textAlign: TextAlign.center, style: const TextStyle(color: Brand.muted, fontSize: 15)),
          const SizedBox(height: 24),
          Text(context.t('language.choose'), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          const LanguagePicker(),
          const SizedBox(height: 28),
          feature(Icons.point_of_sale, context.t('welcome.feature1Title'), context.t('welcome.feature1Text')),
          feature(Icons.verified_user_outlined, context.t('welcome.feature2Title'), context.t('welcome.feature2Text')),
          feature(Icons.cloud_off_outlined, context.t('welcome.feature3Title'), context.t('welcome.feature3Text')),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const RegisterScreen())),
            child: Text(context.t('welcome.register')),
          ),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const RestoreScreen())),
            child: Text(context.t('welcome.haveAccount')),
          ),
        ]),
      ),
    );
  }
}
