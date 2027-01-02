import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/payments_desk_repository.dart';

/// The receipts of one status (pending, approved, rejected) within the signed-in account's reach. Session-bound, so one
/// account's queue is never shown to the next. A decision invalidates all of them.
final deskReceiptsProvider = FutureProvider.autoDispose.family<ReceiptQueue, String>((ref, status) {
  ref.watch(principalIdProvider);
  return ref.watch(paymentsDeskRepositoryProvider).receipts(status);
});

/// The open instalments within reach; [responsible] is all, me or none (the web's filter).
final deskInstalmentsProvider = FutureProvider.autoDispose.family<InstalmentQueue, String>((ref, responsible) {
  ref.watch(principalIdProvider);
  return ref.watch(paymentsDeskRepositoryProvider).instalments(responsible: responsible);
});
