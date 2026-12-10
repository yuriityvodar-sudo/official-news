import type { D1Migration } from "cloudflare:test";
import type { Env as WorkerEnv } from "../src/env";

// What tests see through `env` and `exports` from "cloudflare:workers".
declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: D1Migration[];
      TEST_CRONS: string[];
      /** The country of each source in docs/sources.csv, once each. */
      TEST_SOURCE_COUNTRIES: string[];
      /** TRANSLATION_STORIES_PER_CALL as wrangler.jsonc deploys it (the tests' own is "1"). */
      TEST_STORIES_PER_CALL: string;
      /** TRANSLATION_BATCH_WAIT_MINUTES as wrangler.jsonc deploys it (the tests' own is "0"). */
      TEST_BATCH_WAIT_MINUTES: string;
    }
    interface GlobalProps {
      mainModule: typeof import("../src/index");
    }
  }
}
