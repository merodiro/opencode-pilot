import { Model, Plugin, Provider } from "@opencode/plugin";
import { JevStatus, type JevRoute } from "./rpc.js";
import {
  auxiliaryFor,
  escalationFor,
  routesFor,
  subagentProfileFor,
} from "./policy/routes.js";
import { loggedDecisions } from "./session/decisions.js";
import { latestKey } from "./session/state.js";
import { routePrimary } from "./routing/primary.js";
import { routeSubagent } from "./routing/subagent.js";
import { PROFILES } from "./policy/profiles.js";

export default Plugin.define({
  id: "opencode-pilot",
  async setup(ctx) {
    const latest = new Map<string, JevRoute>();

    // Editors cannot create a provider, only models under one that is already
    // available. `list()` only returns models from available providers, which
    // makes it the availability check (provider templates are not enough). If a
    // provider is not available (for example Claude Pro without a
    // subscription), registration is skipped instead of failing setup.
    await ctx.model.transform((editor) => {
      for (const profile of PROFILES) {
        const { virtual } = profile;
        if (editor.list(virtual.providerID).length === 0) continue;
        editor.update(virtual.providerID, virtual.id, (model) => {
          Object.assign(
            model,
            Model.Info.default(
              Provider.ID.make(virtual.providerID),
              Model.ID.make(virtual.id),
            ),
          );
          model.modelID = Model.ID.make(virtual.modelID);
          model.name = virtual.name;
          model.settings = { ...virtual.settings } as typeof model.settings;
          model.capabilities = {
            ...model.capabilities,
            tools: true,
            input: [
              "text",
              "image",
              ...(virtual.providerID === "claude-agent" ? ["pdf"] : []),
            ],
            output: ["text"],
          };
          model.limit = { context: virtual.context, output: 65_536 };
        });
      }
      const defaultProfile = PROFILES.find((profile) => profile.isDefault);
      if (defaultProfile) {
        editor.default.set(
          defaultProfile.virtual.providerID,
          defaultProfile.virtual.id,
        );
      }
    });

    // Subagents are not pinned. A subagent with no configured model inherits
    // the parent session's model, so children of a router session reach the
    // resolve hook below and are routed through that profile's subagent table.
    // A subagent that pins its own model keeps it.
    // A session's parent never changes, so the lookup is cached for its lifetime.
    const children = new Map<string, boolean>();
    const isChild = async (sessionID: string): Promise<boolean> => {
      const cached = children.get(sessionID);
      if (cached !== undefined) return cached;
      try {
        const info = await ctx.session.get({ sessionID });
        const child = info.parentID !== undefined;
        children.set(sessionID, child);
        return child;
      } catch {
        // Unknown: treat as primary for this request and look it up again next time.
        return false;
      }
    };

    const registration = await ctx.rpc.register(JevStatus, {
      get: async (input) => {
        const sessionID =
          typeof input === "object" &&
          input !== null &&
          "sessionID" in input &&
          typeof input.sessionID === "string"
            ? input.sessionID
            : undefined;
        const key = sessionID ? latestKey(sessionID) : "jev-router:latest";
        const current = await ctx.storage.get(key).catch(() => undefined);
        return { route: (current as JevRoute | undefined) ?? null };
      },
      decisions: async (input) => {
        const sessionID =
          typeof input === "object" && input !== null && "sessionID" in input
            ? input.sessionID
            : undefined;
        if (typeof sessionID !== "string" || !sessionID)
          return { decisions: [] };
        const current = await ctx.storage
          .get(`jev-router:log:${sessionID}`)
          .catch(() => undefined);
        return {
          decisions: loggedDecisions(current) as unknown as Record<
            string,
            unknown
          >[],
        };
      },
    });

    const report = async (
      model: { id: string },
      tier: JevRoute["tier"],
      sessionID: string,
    ) => {
      const route: JevRoute = {
        sessionID,
        model: model.id,
        tier,
        updated: Date.now(),
      };
      latest.set(sessionID, route);
      await ctx.storage
        .set(latestKey(sessionID), { ...route })
        .catch(() => undefined);
      await ctx.storage
        .set("jev-router:latest", { ...route })
        .catch(() => undefined);
      await registration.events
        .emit("changed", { ...route })
        .catch(() => undefined);
    };

    const hookProviders = [
      ...new Set(PROFILES.map((profile) => profile.virtual.providerID)),
    ];
    for (const providerID of hookProviders) {
      await ctx.session.hook(
        "experimental.model.resolve",
        async (event) => {
          const routes = routesFor(event.model.providerID, event.model.id);
          if (!routes) return;

          // A child of a router session inherited the router model. Route it
          // through the profile's cheaper subagent table, not the parent's.
          if (await isChild(event.sessionID)) {
            const profile = subagentProfileFor(event.model.providerID);
            if (event.kind !== "primary") {
              event.model = profile.auxiliary[event.kind];
              await report(event.model, "auxiliary", event.sessionID);
              return;
            }
            event.model = await routeSubagent(
              ctx,
              event.sessionID,
              event.agent,
              profile,
              (model, tier) => report(model, tier, event.sessionID),
            );
            return;
          }

          const auxiliary = auxiliaryFor(event.model.providerID);

          if (event.kind === "title") {
            event.model = auxiliary.title;
            await report(event.model, "auxiliary", event.sessionID);
            return;
          }
          if (event.kind === "compaction") {
            event.model = auxiliary.compaction;
            await report(event.model, "auxiliary", event.sessionID);
            return;
          }
          if (event.kind === "generate") {
            event.model = auxiliary.generate;
            await report(event.model, "auxiliary", event.sessionID);
            return;
          }

          event.model = await routePrimary(
            ctx,
            event.sessionID,
            event.agent,
            routes,
            escalationFor(providerID),
            (model, tier) => report(model, tier, event.sessionID),
          );
        },
        { providerID },
      );
    }

    const controller = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.model.selected"],
          signal: controller.signal,
        })) {
          if (event.type !== "session.model.selected") continue;
          const { sessionID, model } = event.data;
          if (routesFor(model.providerID, model.id)) continue;
          await report(model, "manual", sessionID);
        }
      } catch {
        // The event stream is best-effort; routing does not depend on it.
      }
    })();

    return () => controller.abort();
  },
});
