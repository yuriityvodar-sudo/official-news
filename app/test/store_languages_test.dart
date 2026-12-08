import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:official_news/core/feed_language.dart';

/// The App Store lists the languages it finds as `.lproj` folders in the build,
/// not those of Info.plist's `CFBundleLocalizations`: 1.0 and 1.0.1 were listed
/// as English only (#338).
void main() {
  test('iOS has every language of the app: folder, project and Info.plist', () {
    final project = File(
      'ios/Runner.xcodeproj/project.pbxproj',
    ).readAsStringSync();
    final regions = RegExp(
      r'knownRegions = \(([^)]*)\)',
    ).firstMatch(project)!.group(1)!;
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    for (final language in FeedLanguage.values) {
      final code = language.code;
      expect(
        File('ios/Runner/$code.lproj/InfoPlist.strings').existsSync(),
        isTrue,
        reason: '$code.lproj',
      );
      expect(project, contains('path = $code.lproj/InfoPlist.strings'));
      expect(regions, matches(RegExp('\\b$code,')));
      expect(plist, contains('<string>$code</string>'));
    }
  });
}
