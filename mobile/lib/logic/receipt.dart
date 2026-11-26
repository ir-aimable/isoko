import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../data/models.dart';
import '../i18n/i18n.dart';
import 'dates.dart';
import 'money.dart';
import 'phone.dart';

String _paidBy(SaleDetail s) => tr('receipt.paidBy', {'method': tr('payment.${s.paymentMethod.name}')});

/// Plain-text receipt for WhatsApp / SMS, in the app's current language.
String receiptText(Shop shop, SaleDetail sale) {
  final cur = shop.currency;
  return [
    '*${shop.shopName}*',
    if (sale.voidedAt != null) '*${tr('receiptScreen.voided').toUpperCase()}*',
    '${tr('receipt.receipt')} ${sale.receiptNo}',
    formatDateTime(sale.createdAt),
    if (sale.customerName != null) '${tr('receipt.customer')}: ${sale.customerName}',
    '',
    for (final i in sale.items) '${i.quantity} x ${i.productName}  ${formatMoney(i.lineTotal, '')}',
    '',
    '${tr('receipt.subtotal')}: ${formatMoney(sale.subtotal, cur)}',
    if (sale.tax > 0) '${tr('receipt.tax')}: ${formatMoney(sale.tax, cur)}',
    '*${tr('receipt.total')}: ${formatMoney(sale.total, cur)}*',
    _paidBy(sale),
    '',
    tr('receipt.thanksShort'),
  ].join('\n');
}

/// Receipt as a narrow PDF page (80 mm roll width), for printing or sharing.
Future<Uint8List> receiptPdf(Shop shop, SaleDetail sale) {
  final cur = shop.currency;
  final doc = pw.Document(title: '${tr('receipt.receipt')} ${sale.receiptNo}');
  const muted = PdfColor.fromInt(0xFF6B7789);
  pw.Widget row(String a, String b, {bool bold = false}) => pw.Padding(
        padding: const pw.EdgeInsets.symmetric(vertical: 2),
        child: pw.Row(children: [
          pw.Expanded(child: pw.Text(a, style: pw.TextStyle(fontWeight: bold ? pw.FontWeight.bold : null, fontSize: bold ? 12 : 9))),
          pw.Text(b, style: pw.TextStyle(fontWeight: bold ? pw.FontWeight.bold : null, fontSize: bold ? 12 : 9)),
        ]),
      );
  doc.addPage(pw.Page(
    pageFormat: PdfPageFormat.roll80,
    margin: const pw.EdgeInsets.all(12),
    build: (_) => pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: [
      pw.Text(shop.shopName, textAlign: pw.TextAlign.center, style: pw.TextStyle(fontSize: 14, fontWeight: pw.FontWeight.bold)),
      pw.Text('${shop.location ?? tr('receipt.defaultLocation')} · ${formatPhone(shop.phone)}', textAlign: pw.TextAlign.center, style: const pw.TextStyle(fontSize: 8, color: muted)),
      if (sale.voidedAt != null)
        pw.Text(tr('receiptScreen.voided').toUpperCase(), textAlign: pw.TextAlign.center, style: pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold, color: PdfColors.red)),
      pw.Divider(borderStyle: pw.BorderStyle.dashed),
      pw.Text('${tr('receipt.receipt')} ${sale.receiptNo}', style: const pw.TextStyle(fontSize: 9)),
      pw.Text(formatDateTime(sale.createdAt) + (sale.userName != null ? ' · ${tr('receipt.servedBy')} ${sale.userName}' : ''), style: const pw.TextStyle(fontSize: 8, color: muted)),
      if (sale.customerName != null) pw.Text('${tr('receipt.customer')}: ${sale.customerName}', style: const pw.TextStyle(fontSize: 9)),
      pw.Divider(borderStyle: pw.BorderStyle.dashed),
      for (final i in sale.items) row('${i.quantity} x ${i.productName}  @${formatMoney(i.unitPrice, '')}', formatMoney(i.lineTotal, '')),
      pw.Divider(borderStyle: pw.BorderStyle.dashed),
      row(tr('receipt.subtotal'), formatMoney(sale.subtotal, cur)),
      if (sale.tax > 0) row(tr('receipt.tax'), formatMoney(sale.tax, cur)),
      row(tr('receipt.total'), formatMoney(sale.total, cur), bold: true),
      pw.SizedBox(height: 6),
      pw.Text(_paidBy(sale), textAlign: pw.TextAlign.center, style: const pw.TextStyle(fontSize: 9)),
      pw.SizedBox(height: 8),
      pw.Text(tr('receipt.thanksLong'), textAlign: pw.TextAlign.center, style: const pw.TextStyle(fontSize: 8, color: muted)),
    ]),
  ));
  return doc.save();
}
