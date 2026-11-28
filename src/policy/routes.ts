import { Model } from "@opencode/plugin";
import { PROFILES, type SubagentProfile } from "./profiles.js";

export type { SubagentProfile } from "./profiles.js";

export function routesFor(providerID: string, modelID: string) {
  return PROFILES.find(
    (profile) =>
      profile.virtual.providerID === providerID &&
      profile.virtual.id === modelID,
  )?.primary;
}

export function escalationFor(providerID: string): Model.Ref {
  return (
    PROFILES.find((profile) => profile.virtual.providerID === providerID)
      ?.escalation ?? PROFILES[0].escalation
  );
}

export function auxiliaryFor(providerID: string) {
  return (
    PROFILES.find((profile) => profile.virtual.providerID === providerID)
      ?.auxiliary ?? PROFILES[0].auxiliary
  );
}

export function subagentProfileFor(providerID: string): SubagentProfile {
  return (
    PROFILES.find((profile) => profile.virtual.providerID === providerID)
      ?.subagent ?? PROFILES[0].subagent
  );
}
