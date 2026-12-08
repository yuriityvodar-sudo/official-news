# Approvals are paused until Roman is back

**Decision (8 Dec 2026, Yurii and Roman).** Yurii proposed to pause approvals until Roman is back: Yurii keeps building, everything stays tested, and Roman can look at any change. Roman answered "Yes" the same day, in their chat.

**What changes.** Yurii's pull requests merge once CI is green, without Roman's approval.

**What stays.** Roman's pull requests are reviewed and approved by Yurii before they merge, as before (Yurii, 8 Dec; the message Roman answered did not spell this out). Every change goes through a pull request with its tests and docs; merges go one at a time, the next one after CI on `main` is green; the fixed principles in `CLAUDE.md` change only when both agree; Roman's comments are answered as before.

**Why.** Roman has less time for the project at the moment, and finished changes were waiting for a review.

**How it ends.** Roman says they are back. Then the line in `CLAUDE.md` and the note in `docs/plan.md` are removed, and the other person's approval is needed again. No GitHub setting changes either way: the required approvals on `main` have been 0 since 26 Nov (`2026-11-26-website-merges-without-approval.md`).

**Status.** In force.
