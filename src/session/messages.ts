import {
  FAILURE_STREAK,
  FAILURE_TOTAL,
  MAX_EVIDENCE_CHARS,
  MAX_RECENT_REQUESTS,
} from "../policy/config.js";
import type { Messages } from "../types.js";

const EDIT_TOOLS = new Set(["edit", "write", "patch", "apply_patch"]);

export function lastUserIndex(messages: Messages): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].type === "user") return index;
  }
  return -1;
}

export function editedThisTurn(messages: Messages, userIndex: number): boolean {
  return messages.slice(userIndex + 1).some((message) => {
    if (message.type !== "assistant") return false;
    return message.content.some(
      (part) =>
        part.type === "tool" &&
        EDIT_TOOLS.has(part.name) &&
        part.state.status === "completed",
    );
  });
}

interface FailureEvidence {
  kind: "tool" | "model";
  name: string;
  error: string;
  status?: number;
}

export interface Failures {
  total: number;
  longestStreak: number;
  /** Assistant messages whose model request failed outright (rate limits, outages). */
  modelErrors: number;
  /** Failed tool calls and model requests, oldest first, for failure triage. */
  evidence: FailureEvidence[];
}

export function toolFailures(messages: Messages, userIndex: number): Failures {
  let total = 0;
  let streak = 0;
  let longestStreak = 0;
  let modelErrors = 0;
  const evidence: FailureEvidence[] = [];
  const fail = () => {
    total++;
    streak++;
    longestStreak = Math.max(longestStreak, streak);
  };
  for (const message of messages.slice(userIndex + 1)) {
    if (message.type !== "assistant") continue;
    for (const part of message.content) {
      if (part.type !== "tool") continue;
      if (part.state.status === "error") {
        fail();
        evidence.push({
          kind: "tool",
          name: part.name,
          error: part.state.error.message.slice(0, MAX_EVIDENCE_CHARS),
          ...(part.state.error.status !== undefined
            ? { status: part.state.error.status }
            : {}),
        });
      } else if (part.state.status === "completed") streak = 0;
    }
    if (message.error !== undefined) {
      modelErrors++;
      fail();
      evidence.push({
        kind: "model",
        name: "model request",
        error: message.error.message.slice(0, MAX_EVIDENCE_CHARS),
        ...(message.error.status !== undefined
          ? { status: message.error.status }
          : {}),
      });
    }
  }
  return { total, longestStreak, modelErrors, evidence };
}

// A failed request often ends the turn, so the next user message would start from
// a clean streak. A failed last response still means the provider is unhealthy.
export function modelFailedRecently(messages: Messages): boolean {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.type !== "assistant") continue;
    return message.error !== undefined;
  }
  return false;
}

// Two failures in a row, or three across a turn, means the plan or the model is
// not holding up. Escalate instead of letting the turn grind on the cheaper tier.
export function struggling(failures: Failures): boolean {
  return (
    failures.longestStreak >= FAILURE_STREAK || failures.total >= FAILURE_TOTAL
  );
}

export function recentUserRequests(
  messages: Messages,
  userIndex: number,
): string[] {
  const requests: string[] = [];
  for (
    let index = userIndex - 1;
    index >= 0 && requests.length < MAX_RECENT_REQUESTS;
    index--
  ) {
    const message = messages[index];
    if (message.type !== "user" || !message.text.trim()) continue;
    requests.unshift(message.text);
  }
  return requests;
}
