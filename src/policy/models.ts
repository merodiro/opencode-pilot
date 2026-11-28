// The three virtual models exist only so OpenCode can select them as the
// session's visible model. The resolve hook in index.ts rewrites every request to a
// real model, so their own settings are never sent to a provider. Registering
// them from the plugin keeps opencode.json free of model bookkeeping; the only
// config left is the plugin itself and the session default (set below).
export const VIRTUAL_MODELS = [
  {
    providerID: "opencode-go",
    id: "jev-auto",
    modelID: "hy4-flash-free",
    name: "Jev Auto (Go)",
    settings: { reasoningEffort: "high" },
    context: 1_048_576,
  },
  {
    providerID: "opencode",
    id: "jev-lite",
    modelID: "deepseek-v4.1-flash-free",
    name: "Jev Lite (Free)",
    settings: { reasoningEffort: "high" },
    context: 200_000,
  },
  {
    providerID: "claude-agent",
    id: "jev-claude",
    modelID: "sonnet",
    name: "Jev Claude (Pro)",
    settings: { effort: "medium" },
    context: 1_000_000,
  },
] as const;
