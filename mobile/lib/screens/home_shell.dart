import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../state/cart.dart';
import '../state/session.dart';
import '../widgets/ui.dart';
import 'customers/customers_screen.dart';
import 'home_screen.dart';
import 'products/products_screen.dart';
import 'reports/reports_screen.dart';
import 'sell/sell_screen.dart';

/// Bottom tabs. Sales attendants see Home, Sell and Customers only.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  /// Lets any screen switch tab (e.g. "New sale" on Home opens Sell).
  static void goTo(BuildContext context, AppTab tab) => context.findAncestorStateOfType<_HomeShellState>()?.select(tab);

  @override
  State<HomeShell> createState() => _HomeShellState();
}

enum AppTab { home, sell, customers, products, reports }

class _HomeShellState extends State<HomeShell> {
  AppTab _tab = AppTab.home;

  void select(AppTab tab) => setState(() => _tab = tab);

  @override
  Widget build(BuildContext context) {
    final isAdmin = context.select<Session, bool>((s) => s.isAdmin);
    final cartCount = context.select<Cart, int>((c) => c.itemCount);
    final tabs = [AppTab.home, AppTab.sell, AppTab.customers, if (isAdmin) AppTab.products, if (isAdmin) AppTab.reports];
    if (!tabs.contains(_tab)) _tab = AppTab.home;

    return Scaffold(
      body: IndexedStack(
        index: tabs.indexOf(_tab),
        children: [
          for (final t in tabs)
            switch (t) {
              AppTab.home => const HomeScreen(),
              AppTab.sell => const SellScreen(),
              AppTab.customers => const CustomersScreen(),
              AppTab.products => const ProductsScreen(),
              AppTab.reports => const ReportsScreen(),
            },
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tabs.indexOf(_tab),
        onDestinationSelected: (i) => select(tabs[i]),
        destinations: [
          for (final t in tabs)
            switch (t) {
              AppTab.home => NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: context.t('tabs.home')),
              AppTab.sell => NavigationDestination(
                  icon: Badge(isLabelVisible: cartCount > 0, label: Text('$cartCount'), child: const Icon(Icons.point_of_sale_outlined)),
                  selectedIcon: const Icon(Icons.point_of_sale),
                  label: context.t('tabs.sell'),
                ),
              AppTab.customers => NavigationDestination(icon: const Icon(Icons.people_outline), selectedIcon: const Icon(Icons.people), label: context.t('tabs.customers')),
              AppTab.products => NavigationDestination(icon: const Icon(Icons.inventory_2_outlined), selectedIcon: const Icon(Icons.inventory_2), label: context.t('tabs.products')),
              AppTab.reports => NavigationDestination(icon: const Icon(Icons.bar_chart_outlined), selectedIcon: const Icon(Icons.bar_chart), label: context.t('tabs.reports')),
            },
        ],
      ),
    );
  }
}
