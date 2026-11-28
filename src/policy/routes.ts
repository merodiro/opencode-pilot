import { Model } from "@opencode/plugin";
import type { PlanningRoute, Route } from "../types.js";

const ROUTES = {
  quick: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
  standard: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
  complex: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor#xhigh"),
  // Long tool loops care about throughput, and keeping execution off the
  // region-gated model means a Muse block cannot stall implementation.
  implementation: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#high"),
} satisfies Record<Route, Model.Ref>;

const LITE_ROUTES = {
  quick: Model.Ref.parse("opencode/hy4-flash-free#none"),
  standard: Model.Ref.parse("opencode/hy4-flash-free#high"),
  complex: Model.Ref.parse("opencode/seaglass-alpha-free#max"),
  implementation: Model.Ref.parse("opencode/hy4-flash-free#high"),
} satisfies Record<Route, Model.Ref>;

// Complex turns and escalation must be different families: the usual reason a
// free turn struggles is a per-model rate limit, and escalating back to the
// model that is already failing would change nothing. DeepSeek free also has
// the strongest measured score of the free models and a zero-retention policy.
const LITE_ESCALATION = Model.Ref.parse(
  "opencode/deepseek-v4.1-flash-free#max",
);

// Escalation must leave the model that is struggling. The old default reused
// `routes.complex`, so a complex Go turn (or a Muse region block, rate limit or
// outage) was re-sent to the same Muse model. DeepSeek `#max` is a different
// family, zero-retention, not region-gated, and scores 32.4 at ~$0.024/task.
const GO_ESCALATION = Model.Ref.parse("opencode-go/deepseek-v4.1-flash#max");

const AUXILIARY_ROUTES = {
  title: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
  compaction: Model.Ref.parse("opencode-go/hungerg-free"),
  generate: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
} satisfies Record<"title" | "compaction" | "generate", Model.Ref>;

const LITE_AUXILIARY_ROUTES = {
  title: Model.Ref.parse("opencode/hy4-flash-free#none"),
  compaction: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#high"),
  generate: Model.Ref.parse("opencode/hy4-flash-free#none"),
} satisfies Record<"title" | "compaction" | "generate", Model.Ref>;

const CLAUDE_ROUTES = {
  quick: Model.Ref.parse("claude-agent/haiku#low"),
  standard: Model.Ref.parse("claude-agent/sonnet#medium"),
  complex: Model.Ref.parse("claude-agent/opus#medium"),
  implementation: Model.Ref.parse("claude-agent/sonnet#medium"),
} satisfies Record<Route, Model.Ref>;

// Complex turns already run on `opus#medium`, so escalation raises the effort
// instead of re-sending the same request to the same model.
const CLAUDE_ESCALATION = Model.Ref.parse("claude-agent/opus#high");

const CLAUDE_AUXILIARY_ROUTES = {
  title: Model.Ref.parse("claude-agent/haiku#low"),
  compaction: Model.Ref.parse("claude-agent/sonnet#medium"),
  generate: Model.Ref.parse("claude-agent/haiku#low"),
} satisfies Record<"title" | "compaction" | "generate", Model.Ref>;

type Auxiliary = Record<"title" | "compaction" | "generate", Model.Ref>;

// Subagents inherit the parent session's model (they are no longer pinned), so a
// child of `jev-auto` or `jev-claude` reaches the same resolve hook as its parent.
// Each profile routes children through its own table: one tier cheaper than the
// parent so fan-out does not drain the parent's quota, while complex delegated
// work still gets a capable model. Escalation is per route so it always leaves
// the family that is failing.
export interface SubagentProfile {
  routes: Record<PlanningRoute, Model.Ref>;
  escalation: Record<PlanningRoute, Model.Ref>;
  auxiliary: Auxiliary;
}

const SUBAGENT_ROUTES = {
  quick: Model.Ref.parse("opencode/hy4-flash-free#none"),
  standard: Model.Ref.parse("opencode/hy4-flash-free#high"),
  complex: Model.Ref.parse("opencode/seaglass-alpha-free#max"),
} satisfies Record<PlanningRoute, Model.Ref>;

// Free models rate-limit per model. A struggling subagent switches families to
// DeepSeek free instead of retrying the model that is failing, and stays free:
// the `opencode` provider has no paid balance, and the resolve hook only accepts
// another model from the session's own provider.
const SUBAGENT_ESCALATION = Model.Ref.parse(
  "opencode/deepseek-v4.1-flash-free#max",
);

const SUBAGENT_AUXILIARY = {
  title: Model.Ref.parse("opencode/hy4-flash-free#none"),
  compaction: Model.Ref.parse("opencode/hy4-flash-free#high"),
  generate: Model.Ref.parse("opencode/hy4-flash-free#none"),
} satisfies Auxiliary;

// Free children: children of `jev-lite`.
const LITE_SUBAGENT: SubagentProfile = {
  routes: SUBAGENT_ROUTES,
  escalation: {
    quick: SUBAGENT_ESCALATION,
    standard: SUBAGENT_ESCALATION,
    complex: SUBAGENT_ESCALATION,
  },
  auxiliary: SUBAGENT_AUXILIARY,
};

// Go children run the tool loop on DeepSeek `#high` (201 tok/s, its own usage
// pool) and keep Muse for complex delegated work, so the parent's Muse
// planning budget is not spent by fan-out. Quick stays free.
const GO_SUBAGENT: SubagentProfile = {
  routes: {
    quick: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
    standard: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#high"),
    complex: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
  },
  escalation: {
    quick: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#high"),
    standard: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
    complex: GO_ESCALATION,
  },
  auxiliary: AUXILIARY_ROUTES,
};

// Claude children never use Opus: Sonnet carries the work at low effort, and
// medium is kept for complex delegated tasks. This keeps Pro usage for the
// parent session while subagent output stays Sonnet quality.
const CLAUDE_SUBAGENT: SubagentProfile = {
  routes: {
    quick: Model.Ref.parse("claude-agent/haiku#low"),
    standard: Model.Ref.parse("claude-agent/sonnet#low"),
    complex: Model.Ref.parse("claude-agent/sonnet#medium"),
  },
  escalation: {
    quick: Model.Ref.parse("claude-agent/sonnet#medium"),
    standard: Model.Ref.parse("claude-agent/sonnet#high"),
    complex: Model.Ref.parse("claude-agent/sonnet#high"),
  },
  auxiliary: CLAUDE_AUXILIARY_ROUTES,
};

export function subagentProfileFor(providerID: string): SubagentProfile {
  if (providerID === "opencode") return LITE_SUBAGENT;
  if (providerID === "claude-agent") return CLAUDE_SUBAGENT;
  return GO_SUBAGENT;
}

export function routesFor(providerID: string, modelID: string) {
  if (providerID === "opencode-go" && modelID === "jev-auto") return ROUTES;
  if (providerID === "opencode" && modelID === "jev-lite") return LITE_ROUTES;
  if (providerID === "claude-agent" && modelID === "jev-claude")
    return CLAUDE_ROUTES;
}

export function escalationFor(providerID: string): Model.Ref {
  if (providerID === "opencode") return LITE_ESCALATION;
  if (providerID === "claude-agent") return CLAUDE_ESCALATION;
  return GO_ESCALATION;
}

export function auxiliaryFor(providerID: string) {
  if (providerID === "opencode") return LITE_AUXILIARY_ROUTES;
  if (providerID === "claude-agent") return CLAUDE_AUXILIARY_ROUTES;
  return AUXILIARY_ROUTES;
}
