import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_card_view.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// PD-79: a merged or extended lesson says so at the top of its report card, in the reader's language; a normal lesson
/// shows nothing extra. The server writes the words (both languages) into the card's payload.
void main() {
  Widget app(MessageCard card, {Locale locale = const Locale('ar')}) {
    return ProviderScope(
      overrides: [
        lessonRepositoryProvider.overrideWithValue(_NoRepo()),
        currentRoleProvider.overrideWithValue(UserRole.parent),
      ],
      child: MaterialApp(
        locale: locale,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: Scaffold(
          body: SingleChildScrollView(
            child: Builder(
              builder: (context) =>
                  lessonCardView(context, card, Colors.black)!,
            ),
          ),
        ),
      ),
    );
  }

  MessageCard report(Map<String, Object?> extra) => MessageCard(
    kind: 'lesson_report',
    lessonId: 'l1',
    payload: {
      'lessonId': 'l1',
      'learnerName': 'Yusuf',
      'teacherName': 'Teacher Huda',
      'startsAt': '2026-10-27T14:00:00.000Z',
      'endsAt': '2026-10-27T15:00:00.000Z',
      'durationMinutes': 60,
      'covered': 'Al-Fatiha',
      'rating': 5,
      ...extra,
    },
  );

  testWidgets(
    'a merged lesson: "حصة مدموجة: الحصة 5 و6 من 20" at the top of the report',
    (tester) async {
      await tester.pumpWidget(
        app(
          report({
            'lessonNumber': 5,
            'lessonTotal': 20,
            'lengthMarker': {
              'kind': 'merged',
              'labelAr': 'حصة مدموجة: الحصة 5 و6 من 20',
              'labelEn': 'Merged lesson: lessons 5 and 6 of 20',
            },
          }),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('حصة مدموجة: الحصة 5 و6 من 20'), findsOneWidget);
    },
  );

  testWidgets(
    'an extended lesson: "مدة الحصة: 60 دقيقة بدل 30", and in English',
    (tester) async {
      final marker = {
        'kind': 'extended',
        'labelAr': 'مدة الحصة: 60 دقيقة بدل 30',
        'labelEn': 'Lesson length: 60 min instead of 30',
      };
      await tester.pumpWidget(app(report({'lengthMarker': marker})));
      await tester.pumpAndSettle();
      expect(find.text('مدة الحصة: 60 دقيقة بدل 30'), findsOneWidget);

      await tester.pumpWidget(
        app(report({'lengthMarker': marker}), locale: const Locale('en')),
      );
      await tester.pumpAndSettle();
      expect(find.text('Lesson length: 60 min instead of 30'), findsOneWidget);
    },
  );

  testWidgets('a normal lesson shows no label', (tester) async {
    await tester.pumpWidget(app(report({})));
    await tester.pumpAndSettle();
    expect(find.textContaining('مدموجة'), findsNothing);
    expect(find.textContaining('مدة الحصة'), findsNothing);
  });
}

class _NoRepo implements LessonRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}
