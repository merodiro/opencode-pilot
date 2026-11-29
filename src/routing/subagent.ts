import { Model } from "@opencode/plugin";
import type { Context } from "@opencode/plugin/promise/plugin";
import type { JevRoute } from "../rpc.js";
import { ROUTER_VERSION } from "../policy/config.js";
import type { SubagentProfile } from "../policy/routes.js";
import type { Messages } from "../types.js";
import {
  readState,
  sameState,
  writeState,
  type RouterState,
} from "../session/state.js";
import {
  lastUserIndex,
  struggling,
  toolFailures,
} from "../session/messages.js";
import { appendDecision, describeModel } from "../session/decisions.js";
import { classify } from "./classify.js";
import { floorQuickForPlan } from "./primary.js";

export async function routeSubagent(
  ctx: Context,
  sessionID: string,
  agent: string,
  profile: SubagentProfile,
  report?: (model: Model.Ref, tier: JevRoute["tier"]) => Promise<void>,
): Promise<Model.Ref> {
  const pick = async (model: Model.Ref, tier: JevRoute["tier"]) => {
    await report?.(model, tier);
    return model;
  };

  // Explore is read-only search; no classifier round-trip is worth it there.
  if (agent === "explore") {
    await appendDecision(ctx, sessionID, {
      ts: Date.now(),
      sessionID,
      userMessageID: "",
      routerVersion: ROUTER_VERSION,
      agent,
      kind: "subagent",
      phase: "planning",
      route: "quick",
      probabilities: null,
      mentions: [],
      invokedSkills: [],
      skillListAvailable: true,
      previousRoute: null,
      resolvedModel: describeModel(profile.routes.quick),
      tier: "quick",
      escalated: false,
    });
    return pick(profile.routes.quick, "quick");
  }

  const messages = await ctx.session
    .context({ sessionID })
    .catch(() => [] as Messages);
  const userIndex = lastUserIndex(messages);
  if (userIndex < 0 || messages[userIndex].type !== "user")
    return pick(profile.routes.standard, "standard");

  const user = messages[userIndex];
  const state = await readState(ctx, sessionID);
  const failures = toolFailures(messages, userIndex);
  // No human is watching a subagent, and a free model request can fail on a
  // per-model rate limit, so one failed request in this turn is enough to switch
  // families. `modelErrors` only counts this turn's messages.
  const failed =
    (state?.userMessageID === user.id && state.escalated === true) ||
    failures.modelErrors > 0 ||
    struggling(failures);

  if (state?.userMessageID === user.id && state.route !== "implementation") {
    const route = state.route;
    const next: RouterState = {
      userMessageID: user.id,
      phase: "planning",
      route,
      ...(failed ? { escalated: true } : {}),
    };
    if (!sameState(state, next)) {
      await writeState(ctx, sessionID, next);
      await appendDecision(ctx, sessionID, {
        ts: Date.now(),
        sessionID,
        userMessageID: user.id,
        routerVersion: ROUTER_VERSION,
        agent,
        kind: "subagent",
        phase: "planning",
        route,
        probabilities: null,
        mentions: [],
        invokedSkills: [],
        skillListAvailable: true,
        previousRoute: state.route ?? null,
        resolvedModel: describeModel(
          failed ? profile.escalation[route] : profile.routes[route],
        ),
        tier: failed ? "escalated" : route,
        escalated: failed,
      });
    }
    return failed
      ? pick(profile.escalation[route], "escalated")
      : pick(profile.routes[route], route);
  }

  const classification = await classify(ctx, user.text, []);
  const route = floorQuickForPlan(classification.route, agent);
  await writeState(ctx, sessionID, {
    userMessageID: user.id,
    phase: "planning",
    route,
    ...(failed ? { escalated: true } : {}),
  });
  await appendDecision(ctx, sessionID, {
    ts: Date.now(),
    sessionID,
    userMessageID: user.id,
    routerVersion: ROUTER_VERSION,
    agent,
    kind: "subagent",
    phase: "planning",
    route,
    probabilities: classification.probabilities,
    mentions: classification.mentions,
    invokedSkills: classification.invokedSkills,
    skillListAvailable: classification.skillListAvailable,
    previousRoute: state?.route ?? null,
    resolvedModel: describeModel(
      failed ? profile.escalation[route] : profile.routes[route],
    ),
    tier: failed ? "escalated" : route,
    escalated: failed,
    ...(classification.keyword ? { keyword: classification.keyword } : {}),
    ...(classification.highStakes > 0
      ? { stakes: classification.highStakes }
      : {}),
    ...(classification.degraded ? { degraded: true } : {}),
  });
  return failed
    ? pick(profile.escalation[route], "escalated")
    : pick(profile.routes[route], route);
}
