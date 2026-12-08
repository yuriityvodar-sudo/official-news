# The app in German shows the English news

**Decision (8 Dec 2026, from the check before 1.0.2; Yurii: "ok please fix it").**

1. **German words, English news.** German news is off on the server (Z.ai blocks Cloudflare Workers), so a phone in German asked for `lang=de` and got an empty feed (read on the live API: 0 articles). The app now asks for the English news and topics when it is in German, keeps them on the phone, and subscribes to `breaking_en` (`FeedLanguage.newsCode` in `app/lib/core/feed_language.dart`). Its own words, topic names and the AI chat stay German, and the language page says that the news is in English for now. Nothing changes on the server. When German gets a provider, that one line goes.
2. **No Google Play on the iPhone.** The paragraphs about buying on Google Play in the Privacy Policy and the Terms of Use show on Android only: Apple does not allow another store's name in an iPhone app (guideline 2.3.10). The website keeps them all.

**Measure.** Analytics has each reader's app language (`feed_language` = `de`) and the articles opened; before, a German reader could open none of the summaries.

**Status.** In 1.0.2.
