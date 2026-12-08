-- The translator's AI calls per day and model (#46, src/translator/index.ts),
-- so the effect of translating two stories per call (Yurii's rule of 3 Dec
-- 2026: every feature measurable) and the room left under Groq's free limit
-- (100 requests a day per model from 14 Dec 2026) can be read, and the daily
-- report shows them. One row a day per model, written once a run; a few rows a
-- day, kept.
CREATE TABLE translator_calls (
  -- The day in UTC, as "2026-12-05".
  day       TEXT NOT NULL,
  -- As in TRANSLATORS, e.g. "groq:openai/gpt-oss-120b".
  model     TEXT NOT NULL,
  -- Requests sent, whatever came back.
  calls     INTEGER NOT NULL DEFAULT 0,
  -- News summaries asked for in them (two per call when TRANSLATION_STORIES_PER_CALL is 2).
  stories   INTEGER NOT NULL DEFAULT 0,
  -- Of the calls, those the provider refused with a rate limit (HTTP 429).
  limited   INTEGER NOT NULL DEFAULT 0,
  -- The provider's requests left after the day's last call, as it said (Groq's x-ratelimit-remaining-requests).
  remaining INTEGER,
  PRIMARY KEY (day, model)
);
