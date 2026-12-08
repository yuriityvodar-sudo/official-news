# A topic opens offline too

**Decision (8 Dec 2026, Yurii's side, #94).** The phone keeps the first page of the topic last read (`feed.lastTopicPage`), next to For you's and the whole world's. Before, a topic's page was never kept.

**Why.** A reader who left a topic on and opened the app without internet saw only "Couldn't load the news" (Roman's note on #87). One page is enough: the app opens with the topic last read. Another topic, not read last, still says it could not load; it never shows other topics' news.

**Status.** In this change. No new data leaves the phone and no analytics event is added: it is a fix, and a phone without internet could not report it at that moment.
