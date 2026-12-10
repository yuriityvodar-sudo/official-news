-- What Groq says about its limits, per day and model (#46, 10 Dec 2026), so
-- the room left under the free plan's 100 requests a day per model (from 14
-- Dec 2026) can be read: `remaining` keeps only the day's last word, which is
-- the fullest after a quiet evening and hides the lowest point of the day.
-- Adds only; the translator writes both from its next run.

-- The fewest requests left that the provider reported that day (Groq's x-ratelimit-remaining-requests).
ALTER TABLE translator_calls ADD COLUMN min_remaining INTEGER;
-- The provider's requests a day for that model, as it said (Groq's x-ratelimit-limit-requests): 1000, then 100.
ALTER TABLE translator_calls ADD COLUMN limit_requests INTEGER;
