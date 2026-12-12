-- The summary queue (#379): the articles still waiting for their summary that
-- have tries left, newest first. The summarizer claims from it, and the stories
-- check it before asking for headlines (src/stories/titles.ts), each about once
-- a minute. articles_unsummarized also holds every article that used up its
-- tries, and those stay, so both checks read all of them: 99 rows a check on
-- 9 Dec 2026 (57 on 26 Nov), where this index reads 1 to 3.
-- The 3 is MAX_ATTEMPTS (src/summarizer/index.ts): SQLite uses a partial index
-- only when the query states its condition, so the queries write it out, and
-- test/summarizer.test.ts keeps the two in step.
CREATE INDEX articles_summary_queue ON articles (fetched_at, id) WHERE summarized_at IS NULL AND summary_attempts < 3;
