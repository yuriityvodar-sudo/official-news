import { readFileSync } from "node:fs";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { unstable_readConfig } from "wrangler";
import { csvPath, parseCsv } from "./scripts/sources.mjs";

// Tests run inside the Workers runtime with a local D1 database. The
// migrations (schema and seed) are read here and applied in test/setup.ts.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  // The cron triggers as deployed, so a test can check that src/index.ts knows each one.
  const config = unstable_readConfig({ config: path.join(import.meta.dirname, "wrangler.jsonc") });
  const crons = config.triggers.crons ?? [];
  // The translator's switch as deployed; the tests run one story a call unless they set 2 (test/translator.test.ts).
  const storiesPerCall = String(config.vars.TRANSLATION_STORIES_PER_CALL ?? "");
  // And its wait for a pair: the tests wait for none unless they set it.
  const batchWait = String(config.vars.TRANSLATION_BATCH_WAIT_MINUTES ?? "");
  // The countries of docs/sources.csv, so a test can check that the API has a name for each one.
  const sourceCountries = [...new Set(parseCsv(readFileSync(csvPath, "utf8")).slice(1).map((row: string[]) => row[1]))];
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        // Workers AI only runs remotely; tests pass their own summarize function instead.
        remoteBindings: false,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            TEST_CRONS: crons,
            TEST_SOURCE_COUNTRIES: sourceCountries,
            TEST_STORIES_PER_CALL: storiesPerCall,
            TRANSLATION_STORIES_PER_CALL: "1",
            TEST_BATCH_WAIT_MINUTES: batchWait,
            TRANSLATION_BATCH_WAIT_MINUTES: "0",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
      // The Workers runtime can't read Vitest's on-disk module cache.
      fsModuleCache: false,
    },
  };
});
