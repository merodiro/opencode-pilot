import { Model } from "@opencode/plugin";
import type { Context } from "@opencode/plugin/promise/plugin";
import type { JevRoute } from "../rpc.js";
import type { Messages, PlanningRoute, Route } from "../types.js";
import { MAX_FAILURE_RETRIES, ROUTER_VERSION } from "../policy/config.js";
import {
  readState,
  sameState,
  writeState,
  type RouterState,
} from "../session/state.js";
import {
  editedThisTurn,
  lastUserIndex,
  recentUserRequests,
  struggling,
  toolFailures,
} from "../session/messages.js";
import { classify, classifyFailure } from "./classify.js";
import { appendDecision, describeModel } from "../session/decisions.js";

function floorQuickForPlan(route: PlanningRoute, agent: string): PlanningRoute {
  // An explicit Plan turn should not land on the quickest model.
  return agent === "plan" && route === "quick" ? "standard" : route;
}

export async function routePrimary(
  ctx: Context,
  sessionID: string,
  agent: string,
  routes: Record<Route, Model.Ref>,
  escalation: Model.Ref = routes.complex,
  report?: (model: Model.Ref, tier: JevRoute["tier"]) => Promise<void>,
): Promise<Model.Ref> {
  const pick = async (model: Model.Ref, tier: JevRoute["tier"]) => {
    await report?.(model, tier);
    return model;
  };

  const messages = await ctx.session
    .context({ sessionID })
    .catch(() => [] as Messages);
  const userIndex = lastUserIndex(messages);
  if (userIndex < 0 || messages[userIndex].type !== "user")
    return pick(routes.standard, "standard");

  const user = messages[userIndex];
  const state = await readState(ctx, sessionID);
  const planning = agent === "plan";
  // The Plan agent may write plan files under ~/.opencode/plan; those are
  // planning artifacts, not the start of implementation.
  const edited = !planning && editedThisTurn(messages, userIndex);
  // State written for this user turn, if the router has seen it already.
  const turn = state?.userMessageID === user.id ? state : undefined;
  // The origin route survives the switch to implementation, so a complex turn
  // keeps its effort instead of dropping on the first edit. "implementation"
  // only appears in state written by an older plugin version.
  const origin: PlanningRoute | undefined =
    turn === undefined
      ? undefined
      : turn.route === "implementation"
        ? "standard"
        : turn.route;
  // Escalation is sticky for the turn: once the failures scroll out of context
  // the stored flag still holds. A fresh struggle is triaged first, so a flaky
  // command retries on the implementation route instead of burning the hard model.
  const failures = toolFailures(messages, userIndex);
  let escalated = turn?.escalated === true;
  let retryAt = turn?.retryAt;
  let retries = turn?.retries ?? 0;
  if (!escalated && struggling(failures)) {
    const seen = turn?.retryAt ?? 0;
    // New failures after the last retry are triaged again. No new failures means
    // the retry verdict still stands, and the turn keeps its route.
    if (failures.total > seen) {
      if (retries >= MAX_FAILURE_RETRIES) {
        escalated = true;
      } else {
        const verdict = await classifyFailure(ctx, failures, {
          edited,
          route: origin ?? "standard",
          retries,
        });
        if (verdict === "escalate") escalated = true;
        else {
          retryAt = failures.total;
          retries += 1;
        }
      }
    }
  }
  const retryState: Pick<RouterState, "retryAt" | "retries"> = escalated
    ? {}
    : {
        ...(retryAt !== undefined ? { retryAt } : {}),
        ...(retries > 0 ? { retries } : {}),
      };
  const implementing =
    !planning &&
    (edited || (turn !== undefined && turn.phase === "implementation"));

  if (implementing) {
    const next: RouterState = {
      userMessageID: user.id,
      phase: "implementation",
      route: origin ?? "standard",
      ...(escalated ? { escalated: true } : {}),
      ...retryState,
    };
    if (!sameState(turn, next)) {
      await writeState(ctx, sessionID, next);
      const model = escalated
        ? escalation
        : origin === "complex"
          ? routes.complex
          : routes.implementation;
      await appendDecision(ctx, sessionID, {
        ts: Date.now(),
        sessionID,
        userMessageID: user.id,
        routerVersion: ROUTER_VERSION,
        agent,
        kind: "primary",
        phase: "implementation",
        route: origin ?? "standard",
        probabilities: null,
        mentions: [],
        invokedSkills: [],
        skillListAvailable: true,
        previousRoute: origin ?? null,
        resolvedModel: describeModel(model),
        tier: escalated ? "escalated" : "implementation",
        escalated,
        edited,
        ...(retries > 0 ? { retries } : {}),
      });
    }
    if (escalated) return pick(escalation, "escalated");
    return origin === "complex"
      ? pick(routes.complex, "implementation")
      : pick(routes.implementation, "implementation");
  }

  const classification = origin
    ? undefined
    : await classify(
        ctx,
        user.text,
        recentUserRequests(messages, userIndex),
        state?.route,
      );
  const route = floorQuickForPlan(origin ?? classification!.route, agent);
  const next: RouterState = {
    userMessageID: user.id,
    phase: "planning",
    route,
    ...(escalated ? { escalated: true } : {}),
    ...retryState,
  };
  if (!sameState(turn, next)) {
    await writeState(ctx, sessionID, next);
    await appendDecision(ctx, sessionID, {
      ts: Date.now(),
      sessionID,
      userMessageID: user.id,
      routerVersion: ROUTER_VERSION,
      agent,
      kind: "primary",
      phase: "planning",
      route,
      probabilities: classification?.probabilities ?? null,
      mentions: classification?.mentions ?? [],
      invokedSkills: classification?.invokedSkills ?? [],
      skillListAvailable: classification?.skillListAvailable ?? true,
      previousRoute: state?.route ?? null,
      resolvedModel: describeModel(escalated ? escalation : routes[route]),
      tier: escalated ? "escalated" : route,
      escalated,
      edited,
      ...(classification?.keyword ? { keyword: classification.keyword } : {}),
      ...(classification !== undefined && classification.highStakes > 0
        ? { stakes: classification.highStakes }
        : {}),
      ...(classification?.degraded ? { degraded: true } : {}),
      ...(retries > 0 ? { retries } : {}),
    });
  }
  return escalated ? pick(escalation, "escalated") : pick(routes[route], route);
}
