import type { Context } from "@opencode/plugin/promise/plugin";
import type { Route } from "../types.js";

export interface RouterState {
  userMessageID: string;
  phase: "planning" | "implementation";
  /** The route classification for the turn; "implementation" only in older state. */
  route: Route;
  /** Set once the turn showed struggle; keeps the hard model for the rest of the turn. */
  escalated?: boolean;
  /** Failure count when the last retry was granted; newer failures are triaged again. */
  retryAt?: number;
  /** Retries granted this turn; the cap forces escalation. */
  retries?: number;
}

function isRoute(value: unknown): value is Route {
  return (
    value === "quick" ||
    value === "standard" ||
    value === "complex" ||
    value === "implementation"
  );
}

function parseState(value: unknown): RouterState | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const state = value as Record<string, unknown>;
  if (typeof state.userMessageID !== "string" || !isRoute(state.route)) return;
  if (state.phase !== "planning" && state.phase !== "implementation") return;
  const count = (input: unknown, min: number) =>
    typeof input === "number" && Number.isInteger(input) && input >= min
      ? input
      : undefined;
  const retryAt = count(state.retryAt, 0);
  const retries = count(state.retries, 1);
  return {
    userMessageID: state.userMessageID,
    phase: state.phase,
    route: state.route,
    ...(state.escalated === true ? { escalated: true } : {}),
    ...(retryAt !== undefined ? { retryAt } : {}),
    ...(retries !== undefined ? { retries } : {}),
  };
}

export async function readState(
  ctx: Context,
  sessionID: string,
): Promise<RouterState | undefined> {
  try {
    return parseState(await ctx.storage.get(`jev-router:${sessionID}`));
  } catch {
    return;
  }
}

export async function writeState(
  ctx: Context,
  sessionID: string,
  state: RouterState,
): Promise<void> {
  try {
    await ctx.storage.set(`jev-router:${sessionID}`, { ...state });
  } catch {
    // Routing still works without persistence; only restart/compaction recovery is lost.
  }
}

export function sameState(a: RouterState | undefined, b: RouterState): boolean {
  return (
    a?.userMessageID === b.userMessageID &&
    a.phase === b.phase &&
    a.route === b.route &&
    (a.escalated === true) === (b.escalated === true) &&
    a.retryAt === b.retryAt &&
    a.retries === b.retries
  );
}
