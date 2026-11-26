import 'dart:convert';
import 'dart:io';

import 'package:isoko_pos/data/database.dart';
import 'package:isoko_pos/data/repository.dart';
import 'package:isoko_pos/data/security.dart';
import 'package:isoko_pos/i18n/i18n.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Loads the real dictionaries from assets/i18n (no Flutter asset bundle needed).
I18n loadI18n([AppLanguage lang = AppLanguage.en]) => I18n.fromMaps({
      for (final l in AppLanguage.values) l: jsonDecode(File('assets/i18n/${l.name}.json').readAsStringSync()) as Map<String, dynamic>,
    }, lang);

/// A fresh repository on an in-memory SQLite database (real SQLite engine via FFI).
Future<Repository> openTestRepo({DateTime Function()? clock}) async {
  sqfliteFfiInit();
  final db = await openShopDatabase(factory: databaseFactoryFfiNoIsolate, path: inMemoryDatabasePath, singleInstance: false);
  return Repository(db, hasher: const Hasher.fast(), clock: clock);
}

/// Shop with owner, a product "Rice 5kg" (7,500, stock 20) and customer "Jean Bosco" (limit 20,000).
Future<({Repository repo, String ownerId, String riceId, String boscoId, String recoveryCode})> seededRepo() async {
  final repo = await openTestRepo();
  final shop = await repo.createShop(shopName: 'Mama Grace Groceries', ownerName: 'Grace Uwase', phone: '0788123456', location: 'Block B', pin: '2580');
  final riceId = await repo.saveProduct(name: 'Rice 5kg', unitPrice: 7500, stock: 20, userId: shop.owner.id);
  final boscoId = await repo.saveCustomer(fullName: 'Jean Bosco', phone: '0788000111', creditLimit: 20000, openingBalance: 0);
  return (repo: repo, ownerId: shop.owner.id, riceId: riceId, boscoId: boscoId, recoveryCode: shop.recoveryCode);
}
