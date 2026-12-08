# The App Store page in all 50 languages, and the app's languages listed

**Decision (Yurii, 8 Dec 2026: "add all countries, all stores, add header, add video", as for our other apps).**

1. **The store page in every language Apple has (50; 7 before).** The app is already sold in 174 countries (all but China mainland). A page in a language the app does not have says so at its start: the app and its news are in English, Spanish, Ukrainian and Russian. Texts in `store/listing/`.
2. **German news is no longer promised** on any page: the app's screens are in German, its news is not (off on the server).
3. **Header and search pictures:** the 7 that Apple approved with 1.0.1 were never placed, so nobody saw them; placed on 8 Dec (read back: active). The new languages get theirs with 1.0.2, with a preview video and captioned screenshots.
4. **The App Store listed the app as English only.** It reads the `.lproj` folders of the build, and the build had none: the languages were only in Info.plist's `CFBundleLocalizations`. Each of the five now has its folder, and a test (`app/test/store_languages_test.dart`) keeps it so.

The store texts stay general, with no talk of sources (Roman, 4 Nov).

**Measure.** The admin page's Downloads tab: first-time downloads, page views and impressions by day and source. Before: 9 downloads, 16 page views and 191 impressions from 16 Nov to 6 Dec.

**Status.** Agreed (Yurii, 8 Dec 2026). Goes to Apple with 1.0.2.
