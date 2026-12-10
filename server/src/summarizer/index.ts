import type { Env } from "../env";
import { toStoredTime } from "../fetcher/text";
import { checkSummary, namedOutlets } from "./checks";
import { type ArticleInput, MAX_TEXT, eventPrompt, headlineKind, publishedDate, storyPrompt, systemPrompt, userMessage } from "./prompt";
import { SUMMARY_SCHEMA, type Summary, clipped, overLimits, parseJson, toSummary } from "./schema";
import { twinOf } from "./twins";

/**
 * The Workers AI model that writes the summaries (docs/decisions.md). Gemma 4
 * since #63: in the 16 Oct test on 12 real articles it kept names and numbers
 * right where GLM-4.7 Flash invented some, at about 1.2 times its cost per call
 * on the same prompt (estimate). With #63's longer prompt, "what it means" and
 * retries, an article costs about 2 to 2.5 times what it did (estimate, to be
 * measured after a day live).
 */
export const MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** An article gets this many tries with an unusable answer, then it stays hidden. */
export const MAX_ATTEMPTS = 3;

/** The answer is about 150 to 300 tokens (#133); the limit leaves room for a long one. */
const MAX_COMPLETION_TOKENS = 2000;

/** A claim older than this is from a run that was cut off, so its articles are free again. */
export const CLAIM_MINUTES = 10;

interface ArticleRow {
  id: string;
  original_title: string;
  text: string | null;
  original_language: string | null;
  source_name: string;
  country: string;
  published_at: string;
  fetched_at: string;
  summary_attempts: number;
  /** The source reads Wikipedia's current events (#230). */
  is_event: number;
  /** The source publishes news stories under an open licence (#230: Global Voices). */
  is_story: number;
  /** The source is hidden (#230): its news is stored as not news. */
  hidden: number;
}

/** What happened to one article in a run, for the log. */
export interface SummaryResult {
  articleId: string;
  ok: boolean;
  isNews?: boolean;
  error?: string;
  /** Stored with ruled-out words, as its last try (checks.ts). */
  warning?: string;
  /** Its last try was unusable too: it stays hidden (`gaveUpOnSummary` in /health). */
  gaveUp?: boolean;
  /** From a hidden source (#230): stored as not news, whatever `isNews` says. */
  hidden?: boolean;
  /** An event already in the news from the other Wikipedia (#230, twins.ts): stored as not news. */
  twinOf?: string;
}

/** The model answered, but not with something we can store. Counts as a failed attempt. */
class UnusableAnswer extends Error {}

/** The one call to the model; tests pass their own. */
export type Summarize = (article: ArticleInput) => Promise<string>;

function workersAi(env: Env): Summarize {
  return async (article) => {
    const output = await env.AI.run(MODEL, {
      messages: [
        { role: "system", content: article.story ? storyPrompt() : article.event ? eventPrompt() : systemPrompt(article.headlineKind) },
        { role: "user", content: userMessage(article) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "article_summary", schema: SUMMARY_SCHEMA, strict: true } },
      // A summary needs no long reasoning; turning it off saves most of the output tokens.
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      temperature: 0.2,
    });
    const choice = output.choices[0];
    if (choice?.finish_reason === "length") throw new UnusableAnswer("the answer was cut off at the token limit");
    const content = choice?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new UnusableAnswer("the answer was empty");
    return content;
  };
}

function store(env: Env, id: string, s: Summary, now: string, sourceCountry: string): D1PreparedStatement[] {
  // No feed_seq here: an article enters the feed when it is released, in English
  // and every language at once (release together, #46: translator/release.ts).
  // Since #133 no impact and no tags: what it means is in the summary. A new
  // summary is looked at again for its popularity (#230 step 4: popularity_at).
  return [
    env.DB.prepare(
      `UPDATE articles SET headline = ?, headline_type = ?, short_summary = ?, summary = ?, decision_type = ?, topics = ?,
              tags = '[]', importance = ?, reach = ?, is_news = ?, summarized_at = ?, model = ?, impact = NULL,
              wikipedia = ?, keywords = ?, popularity_at = NULL
       WHERE id = ?`,
    ).bind(
      s.headline,
      s.headlineType,
      s.shortSummary,
      s.summary,
      s.decisionType,
      JSON.stringify(s.topics),
      s.importance,
      s.reach,
      s.isNews ? 1 : 0,
      now,
      MODEL,
      JSON.stringify(s.wikipedia),
      JSON.stringify(s.keywords),
      id,
    ),
    // The countries it concerns (#230): For you asks by them. The source's when the model gave none.
    env.DB.prepare("DELETE FROM article_countries WHERE article_id = ?").bind(id),
    env.DB.prepare("INSERT OR IGNORE INTO article_countries (article_id, country) SELECT ?1, value FROM json_each(?2)").bind(
      id,
      JSON.stringify(s.countries.length ? s.countries : [sourceCountry]),
    ),
  ];
}

/**
 * Item 7. Summarizes up to `maxArticles` articles that have no summary yet,
 * newest first: one AI call each, writing the fields in docs/style-guide.md
 * and `is_news`, which decides whether the article goes to the feed.
 *
 * An official decision is not shown yet: the release gives it its place in
 * the feed (feed_seq) once it is translated into every enabled language, or at
 * once while the translator is not running (#46, translator/release.ts). The
 * scheduled run (../index.ts) releases after each summarizer run.
 *
 * An unusable answer counts as an attempt; after MAX_ATTEMPTS the article
 * stays hidden, logged with `gaveUp` and counted in /health. An error from
 * Workers AI itself (an outage, or the daily free allocation used up) costs no
 * attempt and ends the run, to try again later.
 *
 * The run claims its articles first, so a run that starts while this one is
 * still going takes other ones and the free allocation is not spent twice.
 */
export async function runSummarizer(
  env: Env,
  options: { maxArticles: number },
  summarize: Summarize = workersAi(env),
): Promise<SummaryResult[]> {
  const now = new Date();
  // Claim before calling the model, in one statement (as the fetcher claims its sources). From the
  // queue's own index (#379), so the articles that used up their tries are not read every run:
  // MAX_ATTEMPTS is written out, as SQLite uses a partial index only for a query stating its condition.
  const { results: claimed } = await env.DB.prepare(
    `UPDATE articles SET summary_claimed_at = ?1
     WHERE id IN (
       SELECT id FROM articles INDEXED BY articles_summary_queue
       WHERE summarized_at IS NULL AND summary_attempts < ${MAX_ATTEMPTS}
         AND (summary_claimed_at IS NULL OR summary_claimed_at < ?2)
       ORDER BY fetched_at DESC, id DESC
       LIMIT ?3
     )
     RETURNING id`,
  )
    .bind(toStoredTime(now), toStoredTime(new Date(now.getTime() - CLAIM_MINUTES * 60_000)), options.maxArticles)
    .all<{ id: string }>();
  if (!claimed.length) return [];

  const { results: rows } = await env.DB.prepare(
    `SELECT a.id, a.original_title, a.text, a.original_language, s.name AS source_name, s.country,
            a.published_at, a.fetched_at, a.summary_attempts,
            json_extract(s.config, '$.currentEvents') IS NOT NULL AS is_event, json_extract(s.config, '$.stories') IS 1 AS is_story,
            json_extract(s.config, '$.hidden') IS 1 AS hidden
     FROM articles a JOIN sources s ON s.id = a.source_id
     WHERE a.id IN (SELECT value FROM json_each(?))
     ORDER BY a.fetched_at DESC, a.id DESC`,
  )
    .bind(JSON.stringify(claimed.map((c) => c.id)))
    .all<ArticleRow>();

  const results: SummaryResult[] = [];
  for (const [index, row] of rows.entries()) {
    const article: ArticleInput = {
      sourceName: row.source_name,
      country: row.country,
      language: row.original_language,
      title: row.original_title,
      text: row.text,
      published: publishedDate(row.published_at, row.country),
      headlineKind: headlineKind(row.id, row.text),
      event: row.is_event === 1,
      story: row.is_story === 1,
    };
    try {
      const answer = await summarize(article);
      let parsed: unknown;
      try {
        parsed = parseJson(answer);
      } catch {
        throw new UnusableAnswer("the answer is not valid JSON");
      }
      // A story is news, not an official decision: typed as an event (#230).
      const checked = toSummary(parsed, article.headlineKind, article.event || article.story === true);
      if ("problems" in checked) throw new UnusableAnswer(checked.problems.join("; "));
      // A number the article does not give, or a summary not in English, is never
      // stored (#63). A ruled-out word, text copied from the article, a field over
      // its limit (#133) or an event that names who reported it (#230) gets another
      // try, and on the last one the summary is stored anyway (clipped to the
      // limits), so a decision is not hidden for a word. Readers never see an
      // article that is not news, so its answer is not checked: a retry would only
      // cost Neurons.
      let summary = checked.summary;
      const warnings: string[] = [];
      if (summary.isNews) {
        // What the model read, the publication date included: a date taken from it is not invented.
        const source = `${article.published}\n${row.original_title}\n${(row.text ?? "").slice(0, MAX_TEXT)}`;
        const found = checkSummary(summary, source, Number(row.fetched_at.slice(0, 4)));
        if (found.invented.length) throw new UnusableAnswer(`numbers not in the article: ${found.invented.join(", ")}`);
        if (found.notEnglish) throw new UnusableAnswer("the summary is not in English");
        const outlets = article.event ? namedOutlets(summary, row.text ?? "") : [];
        const soft = [
          ...(found.banned.length ? [`ruled-out words: ${found.banned.join(", ")}`] : []),
          ...(found.copied.length ? [`copied from the article: ${found.copied.map((r) => `"${r}"`).join(", ")}`] : []),
          ...(outlets.length ? [`names who reported it: ${outlets.join(", ")}`] : []),
          ...overLimits(summary),
        ];
        if (soft.length && row.summary_attempts < MAX_ATTEMPTS - 1) throw new UnusableAnswer(soft.join("; "));
        if (soft.length) warnings.push(`stored on its last try with: ${soft.join("; ")}`);
      }
      summary = clipped(summary);
      // An event both Wikipedias report is shown once, the one summarized first (#230).
      const twin = article.event && summary.isNews && !row.hidden ? await twinOf(env, row.id, summary, row.published_at, row.country) : null;
      // A hidden source's news is checked like any other, then kept out of the feed (#230).
      const shown = row.hidden || twin ? { ...summary, isNews: false } : summary;
      await env.DB.batch(store(env, row.id, shown, toStoredTime(new Date()), row.country));
      results.push({
        articleId: row.id,
        ok: true,
        isNews: summary.isNews,
        ...(row.hidden ? { hidden: true } : {}),
        ...(twin ? { twinOf: twin } : {}),
        ...(warnings.length ? { warning: warnings.join("; ") } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const gaveUp = error instanceof UnusableAnswer && row.summary_attempts + 1 >= MAX_ATTEMPTS;
      results.push({ articleId: row.id, ok: false, error: message, ...(gaveUp ? { gaveUp } : {}) });
      if (!(error instanceof UnusableAnswer)) {
        // Not the article's fault: free it and the ones not tried yet for the next run.
        await env.DB.prepare("UPDATE articles SET summary_claimed_at = NULL WHERE id IN (SELECT value FROM json_each(?))")
          .bind(JSON.stringify(rows.slice(index).map((r) => r.id)))
          .run();
        break;
      }
      await env.DB.prepare("UPDATE articles SET summary_attempts = summary_attempts + 1, summary_claimed_at = NULL WHERE id = ?")
        .bind(row.id)
        .run();
    }
  }

  if (results.length) console.log(JSON.stringify({ message: "summarizer run", model: MODEL, results }));
  return results;
}
