import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/applicant_repository.dart';
import '../domain/applicant_models.dart';

/// `GET .../access`: whether the server shows this viewer the list at all. Session-bound so one account's answer
/// never shows for the next.
final applicantAccessProvider = FutureProvider.autoDispose.family<ApplicantAccess, ApplicantCircle>((ref, circle) {
  ref.watch(principalIdProvider);
  return ref.watch(applicantRepositoryProvider).access(circle);
});

typedef ApplicantListKey = ({ApplicantCircle circle, String? stage, String search});

final applicantListProvider = FutureProvider.autoDispose.family<ApplicantList, ApplicantListKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(applicantRepositoryProvider).list(key.circle, stage: key.stage, search: key.search);
});

typedef ApplicantKey = ({ApplicantCircle circle, String id});

final applicantDetailProvider = FutureProvider.autoDispose.family<ApplicantDetail, ApplicantKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(applicantRepositoryProvider).detail(key.circle, key.id);
});
