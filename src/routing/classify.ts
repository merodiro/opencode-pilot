import type { Context } from "@opencode/plugin/promise/plugin";
import type { JevDecision } from "../rpc.js";
import type { PlanningRoute, Route } from "../types.js";
import {
  CLASSIFIERS,
  COMPLEX_THRESHOLD,
  FAILURE_ESCALATE_THRESHOLD,
  MAX_CLASSIFIER_INPUT,
  MAX_FAILURE_EVIDENCE,
  MAX_KEYWORDS,
  MAX_RECENT_REQUESTS,
  QUICK_MARGIN,
  QUICK_THRESHOLD,
  STAKES_COMPLEX_FLOOR,
  STAKES_THRESHOLD,
} from "../policy/config.js";
import type { Failures } from "../session/messages.js";

// The turn is struggling. Retrying the cheaper implementation route is right for
// flakes and environment hiccups; the hard model earns its cost only when the
// evidence reads as structural. Jev makes that call, and a Jev failure keeps the
// old behavior (escalate).
export async function classifyFailure(
  ctx: Context,
  failures: Failures,
  context: { edited: boolean; route: PlanningRoute; retries: number },
): Promise<"retry" | "escalate"> {
  const evidence = failures.evidence
    .filter((item) => item.kind === "tool")
    .slice(-MAX_FAILURE_EVIDENCE);
  // A repeated model request failure is a provider problem, not a planning one.
  // Escalating swaps families instead of retrying the unhealthy endpoint.
  if (evidence.length === 0) return "escalate";

  try {
    const state = {
      failures: evidence.map((item) => ({
        kind: item.kind,
        name: item.name,
        error: item.error,
        ...(item.status !== undefined ? { status: item.status } : {}),
      })),
      edited_this_turn: context.edited,
      route: context.route,
      retries_granted: context.retries,
    };

    const result = await (async () => {
      for (const model of CLASSIFIERS) {
        try {
          return await ctx.experimental.generate.decisions({
            model,
            input: [{ type: "json", value: state }],
            questions: [
              {
                type: "choice",
                name: "failure",
                instructions:
                  "This turn is failing. Decide whether retrying the same implementation route is likely to succeed, or whether the plan itself is wrong and the work needs the stronger model.",
                choices: [
                  {
                    value: "retry",
                    description:
                      "Transient or local: timeout, network blip, rate limit, flaky test or command, missing binary or dependency, sandbox or permission hiccup, lint/format noise, a typo in a command or path, or an environment problem a retry can clear.",
                  },
                  {
                    value: "escalate",
                    description:
                      "Structural: the approach or plan is wrong, a cross-cutting or architectural change, concurrency or security, a data migration, a hard logic bug that survived edits, or failures that keep landing at the same point a retry cannot fix.",
                  },
                ],
              },
            ],
          });
        } catch {
          // Try the next classifier; escalation remains the final fallback.
        }
      }
    })();

    if (!result) return "escalate";
    const answer = result.answers.find((item) => item.name === "failure");
    if (answer?.type !== "choice") return "escalate";

    const escalate =
      answer.probabilities.find((item) => item.value === "escalate")
        ?.probability ?? 0;
    return escalate >= FAILURE_ESCALATE_THRESHOLD ? "escalate" : "retry";
  } catch {
    return "escalate";
  }
}

function mentionedIDs(prompt: string): string[] {
  return Array.from(
    new Set(
      Array.from(
        prompt.matchAll(/(?:^|\s)@([a-zA-Z0-9][\w-]*)/g),
        (match) => match[1],
      ),
    ),
  );
}

// A bare word match, so "ultrathinking" doesn't count. Same convention as
// smart-reasoning: the user pins the top route and pays no classifier latency.
function findMaxKeyword(text: string): string | undefined {
  for (const keyword of MAX_KEYWORDS) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "i").test(text)) {
      return keyword;
    }
  }
  return;
}

interface Classification {
  route: PlanningRoute;
  probabilities: JevDecision["probabilities"];
  mentions: string[];
  invokedSkills: string[];
  skillListAvailable: boolean;
  /** Probability the work is irreversible/expensive-if-wrong; drove the bump. */
  highStakes: number;
  /** Set when a max keyword pinned the route without a classifier call. */
  keyword?: string;
  degraded: boolean;
}

export async function classify(
  ctx: Context,
  prompt: string,
  recentRequests: string[],
  previousRoute?: Route,
): Promise<Classification> {
  const mentions = mentionedIDs(prompt);
  const fallback = (degraded: boolean): Classification => ({
    route: "standard",
    probabilities: null,
    mentions,
    invokedSkills: [],
    skillListAvailable: true,
    highStakes: 0,
    degraded,
  });

  if (!prompt.trim()) return fallback(true);

  const keyword = findMaxKeyword(prompt);
  if (keyword) {
    return {
      route: "complex",
      probabilities: null,
      mentions,
      invokedSkills: [],
      skillListAvailable: true,
      highStakes: 0,
      keyword,
      degraded: false,
    };
  }

  try {
    // Only look up skills when the prompt actually mentions something. A failed
    // lookup still blocks quick if there was a mention, because an unrecognised
    // @target may be a skill; a plain @file has no skill behind it.
    const skillList =
      mentions.length === 0
        ? undefined
        : await ctx.skill.list().catch(() => undefined);
    const skillListAvailable = mentions.length === 0 || skillList !== undefined;
    const invokedSkills = (skillList?.data ?? [])
      .filter((skill) => mentions.includes(skill.id))
      .slice(0, 3)
      .map((skill) => ({
        id: skill.id,
        name: skill.name,
        ...(skill.description
          ? { description: skill.description.slice(0, 400) }
          : {}),
      }));

    const state = {
      request: prompt.slice(0, MAX_CLASSIFIER_INPUT),
      recent_requests: recentRequests
        .slice(-MAX_RECENT_REQUESTS)
        .map((request) => request.slice(0, 1_000)),
      invoked_skills: invokedSkills,
      previous_route: previousRoute ?? null,
    };
    const invokedSkillIds = invokedSkills.map((skill) => skill.id);

    while (
      JSON.stringify(state).length > MAX_CLASSIFIER_INPUT &&
      state.recent_requests.length > 0
    ) {
      state.recent_requests.pop();
    }
    if (JSON.stringify(state).length > MAX_CLASSIFIER_INPUT) {
      state.request = state.request.slice(0, 4_000);
    }

    const result = await (async () => {
      for (const model of CLASSIFIERS) {
        try {
          return await ctx.experimental.generate.decisions({
            model,
            input: [{ type: "json", value: state }],
            questions: [
              {
                type: "choice",
                name: "complexity",
                instructions:
                  "How much planning capability does this software engineering request need? Use the request, recent requests, invoked skill descriptions, and previous route as context.",
                choices: [
                  {
                    value: "quick",
                    description:
                      "A simple question, explanation, lookup, or tiny localized change with little planning.",
                  },
                  {
                    value: "standard",
                    description:
                      "A normal feature, bug fix, refactor, review, or skill-driven task with a clear, limited scope.",
                  },
                  {
                    value: "complex",
                    description:
                      "Subtle architecture, cross-cutting changes, migrations, concurrency, security, difficult debugging, or a broad repository audit.",
                  },
                ],
              },
              {
                type: "predicate",
                name: "high_stakes",
                instructions:
                  "Is a mistake here expensive or hard to undo: production or deployment work, security, auth, payments, data loss, migrations, or destructive operations?",
              },
            ],
          });
        } catch {
          // Try the next classifier; standard remains the final fallback.
        }
      }
    })();

    if (!result)
      return {
        ...fallback(true),
        invokedSkills: invokedSkillIds,
        skillListAvailable,
      };
    const answer = result.answers.find((item) => item.name === "complexity");
    if (answer?.type !== "choice")
      return {
        ...fallback(true),
        invokedSkills: invokedSkillIds,
        skillListAvailable,
      };

    const probability = (value: string) =>
      answer.probabilities.find((item) => item.value === value)?.probability ??
      0;

    const probabilities = {
      quick: probability("quick"),
      standard: probability("standard"),
      complex: probability("complex"),
    };

    const stakesAnswer = result.answers.find(
      (item) => item.name === "high_stakes",
    );
    const highStakes =
      stakesAnswer?.type === "predicate" ? stakesAnswer.probability : 0;

    // A real skill invocation earns a planning tier. A bare @file or @package
    // mention does not: file-scoped questions are exactly the quick case.
    const skillBlocksQuick =
      invokedSkills.length > 0 || (mentions.length > 0 && !skillListAvailable);

    const requested: PlanningRoute =
      probabilities.complex >= COMPLEX_THRESHOLD
        ? "complex"
        : !skillBlocksQuick &&
            probabilities.quick >= QUICK_THRESHOLD &&
            probabilities.quick >= probabilities.standard + QUICK_MARGIN
          ? "quick"
          : "standard";

    // Stakes move the route up exactly one tier: a cheap reversible question is
    // still quick to answer, but production/security/migration work should not
    // run on it. Complex already sits at the top. Reaching complex needs a
    // structural signal too, so a risky but simple config edit stays standard.
    const route: PlanningRoute =
      highStakes >= STAKES_THRESHOLD && requested !== "complex"
        ? requested === "quick"
          ? "standard"
          : probabilities.complex >= STAKES_COMPLEX_FLOOR
            ? "complex"
            : "standard"
        : requested;

    return {
      route,
      probabilities,
      mentions,
      invokedSkills: invokedSkillIds,
      skillListAvailable,
      highStakes,
      degraded: false,
    };
  } catch {
    return fallback(true);
  }
}
