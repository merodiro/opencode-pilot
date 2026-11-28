import { Model } from "@opencode/plugin";
import type { Context } from "@opencode/plugin/promise/plugin";
import type { JevDecision } from "../rpc.js";
import { DECISION_LOG_LIMIT } from "../policy/config.js";

// The route tables are opaque Refs, so read the public fields defensively and
// fall back to the Ref's own serialization instead of guessing a shape.
export function describeModel(model: Model.Ref): string {
  const ref = model as unknown as Record<string, unknown>;
  const provider = ref.providerID ?? ref.provider;
  const id = ref.id ?? ref.modelID ?? ref.model;
  const variant = ref.variant ?? ref.variantID ?? ref.reasoningEffort;
  if (typeof id !== "string") return JSON.stringify(ref);
  const base = typeof provider === "string" ? `${provider}/${id}` : id;
  return typeof variant === "string" ? `${base}#${variant}` : base;
}

export async function appendDecision(
  ctx: Context,
  sessionID: string,
  decision: JevDecision,
): Promise<void> {
  const key = `jev-router:log:${sessionID}`;
  try {
    const list = loggedDecisions(await ctx.storage.get(key));
    // Stored as a JSON string: the storage schema rejects arrays of arbitrary
    // objects, and a string keeps the whole record readable after the fact.
    const payload = {
      json: JSON.stringify([...list, decision].slice(-DECISION_LOG_LIMIT)),
    } as unknown as NonNullable<Awaited<ReturnType<Context["storage"]["get"]>>>;
    await ctx.storage.set(key, payload);
  } catch {
    // The log is analysis-only; routing does not depend on it.
  }
}

export function loggedDecisions(value: unknown): JevDecision[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const raw = (value as Record<string, unknown>).json;
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is JevDecision =>
        !!item && typeof item === "object" && !Array.isArray(item),
    );
  } catch {
    return [];
  }
}
