import { Model } from "@opencode/plugin";
import type { PlanningRoute, Route } from "../types.js";

export type Auxiliary = Record<"title" | "compaction" | "generate", Model.Ref>;

// Subagents inherit the parent session's model (they are no longer pinned), so a
// child of a router session reaches the same resolve hook as its parent.
// Each profile routes children through its own table: one tier cheaper than the
// parent so fan-out does not drain the parent's quota, while complex delegated
// work still gets a capable model. Escalation is per route so it always leaves
// the family that is failing.
export interface SubagentProfile {
  routes: Record<PlanningRoute, Model.Ref>;
  escalation: Record<PlanningRoute, Model.Ref>;
  auxiliary: Auxiliary;
}

// One block per virtual model. The virtual model exists only so OpenCode can
// select it as the session's visible model; the resolve hook in index.ts rewrites
// every request to a real model, so its own settings are never sent to a
// provider. Adding a model means appending one entry here; nothing else changes.
export interface VirtualModelProfile {
  virtual: {
    providerID: string;
    id: string;
    modelID: string;
    name: string;
    settings: Record<string, string>;
    context: number;
  };
  primary: Record<Route, Model.Ref>;
  escalation: Model.Ref;
  auxiliary: Auxiliary;
  subagent: SubagentProfile;
  isDefault?: boolean;
}

export const PROFILES = [
  {
    virtual: {
      providerID: "opencode-go",
      id: "jev-auto",
      modelID: "hy4-flash-free",
      name: "Jev Auto (Go)",
      settings: { reasoningEffort: "high" },
      context: 1_048_576,
    },
    primary: {
      // Default effort, not `#none`: quick turns that edit finish on this model,
      // and default reasons only ~230 tokens per request for ~0.5s of latency.
      quick: Model.Ref.parse("opencode-go/hy4-flash-free"),
      standard: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
      complex: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor#xhigh"),
      // Same ref as `standard`, so the first edit does not switch models and the
      // tool loop keeps the planning turn's prompt cache. No effort suffix on
      // purpose: on Go, an effort change alone has been reported to miss the
      // cache. A Muse block, rate limit or outage is escaped by `escalation`.
      implementation: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
    },
    // Escalation must leave the model that is struggling. The old default reused
    // `routes.complex`, so a complex Go turn (or a Muse region block, rate limit or
    // outage) was re-sent to the same Muse model. DeepSeek `#max` is a different
    // family, zero-retention, not region-gated, and scores 32.4 at ~$0.024/task.
    escalation: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#max"),
    auxiliary: {
      title: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
      compaction: Model.Ref.parse("opencode-go/hungerg-free"),
      generate: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
    },
    // Go children run the tool loop on DeepSeek `#high` and keep Muse for complex
    // delegated work. Go is one shared allowance: DeepSeek does not spare a
    // separate Muse budget, it only draws at 1/$100 per token-dollar vs 1/$60 on
    // Muse. Quick stays free.
    subagent: {
      routes: {
        quick: Model.Ref.parse("opencode-go/hy4-flash-free"),
        standard: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#high"),
        complex: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
      },
      escalation: {
        quick: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#high"),
        standard: Model.Ref.parse("opencode-go/muse-spark-1.3-contributor"),
        complex: Model.Ref.parse("opencode-go/deepseek-v4.1-flash#max"),
      },
      auxiliary: {
        title: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
        compaction: Model.Ref.parse("opencode-go/hungerg-free"),
        generate: Model.Ref.parse("opencode-go/hy4-flash-free#none"),
      },
    },
    isDefault: true,
  },
  {
    virtual: {
      providerID: "opencode",
      id: "jev-lite",
      modelID: "deepseek-v4.1-flash-free",
      name: "Jev Lite (Free)",
      settings: { reasoningEffort: "high" },
      context: 200_000,
    },
    primary: {
      quick: Model.Ref.parse("opencode/hy4-flash-free"),
      standard: Model.Ref.parse("opencode/hy4-flash-free#high"),
      complex: Model.Ref.parse("opencode/seaglass-alpha-free#max"),
      implementation: Model.Ref.parse("opencode/hy4-flash-free#high"),
    },
    // Complex turns and escalation must be different families: the usual reason a
    // free turn struggles is a per-model rate limit, and escalating back to the
    // model that is already failing would change nothing. DeepSeek free also has
    // the strongest measured score of the free models and a zero-retention policy.
    escalation: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#max"),
    auxiliary: {
      title: Model.Ref.parse("opencode/hy4-flash-free#none"),
      compaction: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#high"),
      generate: Model.Ref.parse("opencode/hy4-flash-free#none"),
    },
    // Free children of `jev-lite`.
    subagent: {
      routes: {
        quick: Model.Ref.parse("opencode/hy4-flash-free"),
        standard: Model.Ref.parse("opencode/hy4-flash-free#high"),
        complex: Model.Ref.parse("opencode/seaglass-alpha-free#max"),
      },
      // Free models rate-limit per model. A struggling subagent switches families to
      // DeepSeek free instead of retrying the model that is failing, and stays free:
      // the `opencode` provider has no paid balance, and the resolve hook only accepts
      // another model from the session's own provider.
      escalation: {
        quick: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#max"),
        standard: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#max"),
        complex: Model.Ref.parse("opencode/deepseek-v4.1-flash-free#max"),
      },
      auxiliary: {
        title: Model.Ref.parse("opencode/hy4-flash-free#none"),
        compaction: Model.Ref.parse("opencode/hy4-flash-free#high"),
        generate: Model.Ref.parse("opencode/hy4-flash-free#none"),
      },
    },
  },
  {
    virtual: {
      providerID: "claude-agent",
      id: "jev-claude",
      modelID: "sonnet",
      name: "Jev Claude (Pro)",
      settings: { effort: "medium" },
      context: 1_000_000,
    },
    primary: {
      quick: Model.Ref.parse("claude-agent/haiku#low"),
      standard: Model.Ref.parse("claude-agent/sonnet#medium"),
      complex: Model.Ref.parse("claude-agent/opus#medium"),
      implementation: Model.Ref.parse("claude-agent/sonnet#medium"),
    },
    // Complex turns already run on `opus#medium`, so escalation raises the effort
    // instead of re-sending the same request to the same model.
    escalation: Model.Ref.parse("claude-agent/opus#high"),
    auxiliary: {
      title: Model.Ref.parse("claude-agent/haiku#low"),
      compaction: Model.Ref.parse("claude-agent/sonnet#medium"),
      generate: Model.Ref.parse("claude-agent/haiku#low"),
    },
    // Claude children never use Opus: Sonnet carries the work at low effort, and
    // medium is kept for complex delegated tasks. This keeps Pro usage for the
    // parent session while subagent output stays Sonnet quality.
    subagent: {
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
      auxiliary: {
        title: Model.Ref.parse("claude-agent/haiku#low"),
        compaction: Model.Ref.parse("claude-agent/sonnet#medium"),
        generate: Model.Ref.parse("claude-agent/haiku#low"),
      },
    },
  },
] satisfies VirtualModelProfile[];
