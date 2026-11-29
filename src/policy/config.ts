import { Model } from "@opencode/plugin";

// Tried in order. The free classifier goes first; Jev 1.14 on the Go
// subscription is the fallback when the free one is rate-limited or unavailable.
export const CLASSIFIERS = [
  Model.Ref.parse("opencode/jev-1.13-free"),
  Model.Ref.parse("opencode-go/jev-1.14"),
];

export const COMPLEX_THRESHOLD = 0.5;

// 0.85 asked for near-certainty before trusting the quick model, but the log
// shows 88 turns in the 0.6-0.85 band where quick was right: "commit the
// changes", "remove .claude", "how does it integrate with shadcn?". Standard
// was paying planning cost for work quick handled in one or two tools.
export const QUICK_THRESHOLD = 0.7;

export const QUICK_MARGIN = 0.15;

// High-stakes work earns one extra tier: a reversible quick question stays
// quick, but irreversible/production/security/payments/migration work is bumped
// quick -> standard -> complex. Mirrors smart-reasoning's noul bump, asked as a
// parallel predicate since generate.decisions has no noul type.
export const STAKES_THRESHOLD = 0.7;

// A stakes bump is about caution, not planning depth. The log shows two turns
// ("allow global access to work trees", "remove your work trees") with a 0.8
// stakes score and 0.16 or less complex probability that were pushed from
// standard to complex: config edits on the most expensive tier. Past the
// stakes bar the route still moves up, but it only reaches complex when the
// turn also looks structurally hard.
export const STAKES_COMPLEX_FLOOR = 0.25;

// Cheap override borrowed from smart-reasoning: no Jev call worth it here.
export const MAX_KEYWORDS = ["ultrathink"];

export const MAX_CLASSIFIER_INPUT = 16_000;

export const MAX_RECENT_REQUESTS = 3;

export const FAILURE_STREAK = 2;

export const FAILURE_TOTAL = 3;

// Second-stage failure triage (#4): a struggling turn is not escalated blindly.
// Jev decides whether the evidence looks transient (retry on implementation
// route) or structural (escalate to the hard model).
export const FAILURE_ESCALATE_THRESHOLD = 0.6;

export const MAX_FAILURE_RETRIES = 2;

export const MAX_FAILURE_EVIDENCE = 3;

export const MAX_EVIDENCE_CHARS = 1_000;

export const DECISION_LOG_LIMIT = 60;

// How long the previous turn's model is treated as warm. Prompt caches belong to
// one model, and the session exports showed between-turn model switches as the
// largest source of uncached input: a `quick` turn on a free model was cheap, but
// the next turn paid a cold re-read on the paid model. While warm, a turn that
// classifies lower than the previous one keeps the previous route; moving up is
// never held. Matches OpenCode's default cache-warming duration (30 minutes),
// which keeps the last model's cache alive while the session is idle.
export const WARM_MS = 30 * 60_000;

// Log-format changes that do not move a threshold still need their own version,
// so old records are never read as if they had the new fields.
const POLICY_VERSION = 3;

// Decisions are only useful when they can be grouped by the policy that produced
// them. The fingerprint covers every knob that changes routing behaviour, so a
// log collected before a tuning change is not silently mixed with the new one.
// Route-table changes are visible per record in `resolvedModel`.
export const ROUTER_VERSION = (() => {
  const signature = JSON.stringify({
    policy: POLICY_VERSION,
    complex: COMPLEX_THRESHOLD,
    quick: QUICK_THRESHOLD,
    margin: QUICK_MARGIN,
    streak: FAILURE_STREAK,
    total: FAILURE_TOTAL,
    escalate: FAILURE_ESCALATE_THRESHOLD,
    retries: MAX_FAILURE_RETRIES,
    skillGate: "invoked-skills",
    stakes: STAKES_THRESHOLD,
    stakesComplex: STAKES_COMPLEX_FLOOR,
    keywords: MAX_KEYWORDS,
    warm: WARM_MS,
  });
  let hash = 5381;
  for (let index = 0; index < signature.length; index++) {
    hash = ((hash * 33) ^ signature.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
})();
