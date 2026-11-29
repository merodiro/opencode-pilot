# OpenCode Auto Router

Version 0.1.0 — testing release. Routes each turn to a model by difficulty, then replays the rest of that turn at the same effort.

## Install

```jsonc
{
  "plugins": ["@merodiro/opencode-pilot@latest"],
}
```

Or from a checkout, with no other configuration:

```jsonc
{
  "plugins": ["./plugins/jev-router"],
}
```

The plugin registers its own virtual models and picks the session default, so there is no model bookkeeping to add. Providers that are not available on your account are skipped instead of failing setup.

Select **`opencode-go/jev-auto`** for the full Go router, **`opencode/jev-lite`** for the free lite router, or **`claude-agent/jev-claude`** for the Claude Pro router. Subagents inherit the parent's router and are routed through that profile's cheaper subagent table (see [Subagents](#subagents)). The session keeps the virtual model while each request is resolved to a real model.

The route tables below name specific models on purpose: they were tuned against a 2026-11-26 snapshot. If you use different providers, change the tables in `src/policy/profiles.ts`; nothing else depends on them. Thresholds and limits live in `src/policy/config.ts`.

## Routes

### `jev-auto` — Go

| Request                                        | Model                              | Why                                                                                                                                                |
| ---------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quick question or tiny change                  | `hy4-flash-free`                   | Free, fast, 1M context, zero-retention. Default effort, since quick turns that edit finish here.                                                   |
| Standard planning                              | `muse-spark-1.3-contributor`       | Index 36.6 at about $0.021/task in the 2026-11-26 snapshot; 1M context.                                                                            |
| Complex planning                               | `muse-spark-1.3-contributor#xhigh` | Top effort the model exposes; complex turns are rare enough to spend it.                                                                           |
| Implementation after the first successful edit | `muse-spark-1.3-contributor`       | Same model and effort as standard planning, so the tool loop keeps the turn's prompt cache.                                                        |
| Implementation on a complex turn               | `muse-spark-1.3-contributor#xhigh` | The first edit is not where a hard task gets easier; keeps the planned effort.                                                                     |
| Repeated tool failures                         | `deepseek-v4.1-flash#max`          | Escalate to a different family (32.4 Index, zero-retention, not region-gated) so a Muse rate limit, block or outage is escaped instead of retried. |
| Titles and transient generation                | `hy4-flash-free#none`              | Free and fast.                                                                                                                                     |
| Compaction                                     | `hungerg-free`                     | Free, heavier, and 1M context.                                                                                                                     |

Planning runs on Muse Spark 1.3 Contributor: 36.6 Index at ~$0.021/task against DeepSeek's 28.7 at ~$0.018 and 32.4 at ~$0.024. That is roughly 28% more capability for ~17% more cost per task, and its output tokens cost a third as much ($0.20 vs $0.60 per 1M). The tradeoffs are deliberate: the contributor tier trains Meta models on your prompts and completions, is not zero-retention, and is region-gated by Meta's Geographic Use Policy, so the workspace must allow paid endpoints that train on request data (Settings › Privacy). Implementation stays on the same Muse ref as standard planning. Prompt caches belong to one model, so switching families at the first edit used to re-read the whole conversation uncached at the largest context of the turn, and moved the tool loop from Muse's $0.002 cached input to DeepSeek's $0.13. The ref carries no effort suffix because on Go an effort-only change has been reported to miss the cache ([#55156](https://github.com/anomalyco/opencode/issues/55156), disputed in [#63935](https://github.com/anomalyco/opencode/issues/63935)). DeepSeek `#max` stays as the escalation target, so a Muse block, rate limit or outage still has a second family to escape to. Throughput is not a routing input: snapshot tok/s figures are benchmark-harness numbers and do not reflect Go serving speed. `#xhigh` is the top effort the model exposes; the snapshot only measures its default, so complex carries the unmeasured extra-effort step.

DeepSeek's Go price doubles on weekdays from 01:00–04:00 and 06:00–10:00 UTC, which now affects only escalation and Go subagents. Muse and the free models have flat pricing.

### `jev-lite` — free

| Request                                        | Model                           |
| ---------------------------------------------- | ------------------------------- |
| Quick question or tiny change                  | `hy4-flash-free`                |
| Standard planning                              | `hy4-flash-free#high`           |
| Complex planning                               | `seaglass-alpha-free#max`       |
| Implementation after the first successful edit | `hy4-flash-free#high`           |
| Implementation on a complex turn               | `seaglass-alpha-free#max`       |
| Repeated tool failures                         | `deepseek-v4.1-flash-free#max`  |
| Titles and transient generation                | `hy4-flash-free#none`           |
| Compaction                                     | `deepseek-v4.1-flash-free#high` |

Complex free turns run on Seaglass Alpha Free: a stealth model with a 1M context window and a `#max` effort tier, so complex planning and the implementation loop that follows it keep the same budget as the paid router's Muse `#xhigh` without paying. It has no AA Intelligence Index score yet and, during its free period, retained data may be used to improve the model. It is a deliberate trial. Escalation leaves that family for DeepSeek V4.1 Flash Free `#max`, which is the strongest measured free model (32.4 Index), zero-retention, and the same destination used for compaction; the two free profiles therefore fall back to each other when one model is rate-limited.

### `jev-claude` — Claude Pro

| Request                                        | Model           |
| ---------------------------------------------- | --------------- |
| Quick question or tiny change                  | `haiku#low`     |
| Standard planning                              | `sonnet#medium` |
| Complex planning                               | `opus#medium`   |
| Implementation after the first successful edit | `sonnet#medium` |
| Implementation on a complex turn               | `opus#medium`   |
| Repeated tool failures                         | `opus#high`     |
| Titles and transient generation                | `haiku#low`     |
| Compaction                                     | `sonnet#medium` |

This profile uses the `claude-agent` provider and never selects Fable. Opus is reserved for complex work at medium effort to conserve Pro usage. Escalation raises Opus to `high` effort, so a struggling complex turn is not re-sent to the same `opus#medium` that was already failing.

### Subagents

Subagents are not pinned. One with no configured model inherits the parent session's model, and the router detects the child session (it has a `parentID`) and routes it through the parent profile's subagent table instead of the parent's. Each table sits about one tier below its parent, so fan-out does not drain the parent's quota while delegated work keeps a capable model. Escalation is per route and always leaves the struggling model.

| Request           | `jev-auto` child                                               | `jev-claude` child                        | `jev-lite` child               |
| ----------------- | -------------------------------------------------------------- | ----------------------------------------- | ------------------------------ |
| `explore`/quick   | `hy4-flash-free`                                               | `haiku#low`                               | `hy4-flash-free`               |
| Standard          | `deepseek-v4.1-flash#high`                                     | `sonnet#low`                              | `hy4-flash-free#high`          |
| Complex           | `muse-spark-1.3-contributor`                                   | `sonnet#medium`                           | `seaglass-alpha-free#max`      |
| Escalation        | quick→DeepSeek `#high`, standard→Muse, complex→DeepSeek `#max` | quick→`sonnet#medium`, else `sonnet#high` | `deepseek-v4.1-flash-free#max` |
| Title, compaction | parent profile's auxiliary routes                              | parent profile's auxiliary routes         | `hy4-flash-free`               |

Claude children never use Opus. A subagent that pins its own model keeps it. To keep one subagent free in a paid session, pin a real free model such as `opencode/hy4-flash-free#high`; that pin is not routed and does not escalate.

On the free routers all destinations are free. `explore` skips classification entirely because its job is read-only search. Other subagents are classified once per task; the route is cached for the rest of the child session's tool loop. When the child shows repeated tool failures, or a model request fails outright (a per-model free-tier rate limit is the usual cause), the rest of that turn switches families to `opencode/deepseek-v4.1-flash-free#max` instead of retrying the model that is failing. DeepSeek free has 200k context and supports `max` effort. A failed response moves the rest of that turn to DeepSeek; each new turn reclassifies instead of inheriting the previous turn's failure.

The built-in `plan` agent stays on a planning route: `quick` is promoted to `standard`, and writing plan files under `~/.opencode/plan/` does not switch the session to the implementation route.

`opencode/jev-1.13-free` classifies each new user turn as `quick`, `standard`, or `complex`. If it fails (rate limit, outage, missing provider), `opencode-go/jev-1.14` from the Go subscription is tried next; it is zero-retention and non-training, but region-gated and counts against Go usage. Only when both fail does the turn use `standard`. The classifier receives the latest request, up to three recent user requests, invoked skill descriptions, and the previous route. `quick` requires at least `0.7` probability and a `0.15` margin over `standard`. The bar was lowered from `0.85`/`0.2` after the decision log showed 88 turns in the 0.6–0.85 band where quick was the right call: "commit the changes", "remove .claude", "how does it integrate with shadcn?". Standard was paying planning cost for work quick finished in one or two tool calls. A real skill invocation (`@some-skill`) never routes to `quick`; a plain `@file` or `@package` mention does not block it, because file-scoped lookups are exactly the quick case. If the skill list cannot be read while the prompt has a mention, the router treats it as a possible skill and blocks `quick`. Uncertain results and Jev failures use `standard`. A completed edit/write/patch switches the rest of that turn to the implementation route, but keeps the effort classification earned: a complex turn stays on its complex model through its tool loop instead of dropping to the implementation tier, and a quick turn finishes on its quick model instead of paying a cold switch to the paid model for a task judged tiny. The phase is stored with OpenCode's plugin storage, so it survives plugin reloads and compaction. A new user message starts a new classification. Only sessions selecting `opencode-go/jev-auto`, `opencode/jev-lite`, or `claude-agent/jev-claude` are affected.

Two overrides sit on top of the classification:

- **`ultrathink`** anywhere in the prompt (as a whole word) pins the turn to `complex` with no classifier call. It is the escape hatch when you already know the task is hard and don't want to pay the classification latency.
- **High stakes bump.** A parallel `high_stakes` predicate asks whether a mistake is expensive or hard to undo (production, deployment, security, auth, payments, data loss, migrations, destructive operations). At `0.7` or above the route moves up one tier: `quick` becomes `standard`, and `standard` reaches `complex` only when the complexity score is at least `0.25`; otherwise it stays `standard`. The log showed risky-but-simple turns ("allow global access to work trees", 0.8 stakes with 0.16 complex probability) landing on the most expensive tier for a config edit. `complex` is already the top, so it does not move. A reversible question stays cheap; irreversible work never runs on the quick tier.

### Cache hold: no downgrade while warm

Prompt caches belong to one model, and session exports showed model switches between turns as the largest source of uncached input: a turn classified `quick` ran on the free model, then the next turn paid a cold re-read on the paid one. Changing only the effort on Go (for example DeepSeek `#high` ↔ `#max`) missed the cache just the same.

So a new turn that classifies lower than the previous turn's route keeps the previous route while the session is warm: its last conversation request ran less than 30 minutes ago (`WARM_MS`, matching OpenCode's default cache-warming duration). `standard` does not drop to `quick`, and `complex` does not drop to `standard`. Moving up is never held. Compaction and manual model selection end the warm window, because the conversation is no longer a cached prefix of the same model. Held turns are logged with `held: true`.

### Struggle triage: retry or escalate

Two failures in a row (a failed tool call or a failed model request), or three across a turn, mark the turn as struggling on the primary routers. Instead of escalating every struggle, Jev decides what the failures mean:

- **Retry.** Timeouts, network blips, rate limits, flaky commands or tests, missing binaries, sandbox or permission hiccups, lint noise, and typos in a command or path stay on the implementation route. The turn keeps its route and retries, up to two retries per turn. Failures after each retry are triaged again; no new failure means the retry stands.
- **Escalate.** A wrong approach, a cross-cutting or architectural change, concurrency or security, a migration, a hard logic bug that survived edits, or failures that keep landing at the same point move the rest of the turn to the hard model and report the `escalated` tier.

Repeated model request failures escalate directly: a provider outage or a per-model rate limit is escaped by switching to the hard model's family, not by retrying the unhealthy endpoint. On the Go router that destination is DeepSeek V4.1 Flash `#max`, not the Muse complex route, so a Muse block or rate limit does not trap the turn. On the free routers it is DeepSeek V4.1 Flash Free `#max`, not the Seaglass complex route. On the Claude router it is `opus#high`. The retry cap, the `escalated` flag, and the failure count when the last retry was granted are stored, so they survive compaction and plugin reloads. Subagents have no implementation phase and no triage; the classified route holds for the child session unless failures escalate it to that route's escalation target.

The free models are limited-time offerings and can be rate-limited. The lite router and its subagents stay on free models; both escape a rate-limited model by switching families to DeepSeek V4.1 Flash Free when a turn or child struggles. The Go router's escalation target, DeepSeek V4.1 Flash `#max`, scores below Muse (32.4 vs 36.6), so on a complex turn it is an escape from an unhealthy or blocked Muse endpoint rather than a capability upgrade. The Go router does not swap to a model outside Go on a runtime quota rejection.

## Seeing the active route

- **TUI:** the prompt footer status shows `jev→ <provider>/<model>#<variant>` for the last resolved model and clears when you select another model.
- **Desktop:** a session-scoped composer pill shows `<tier>: <model>` and hides when you select another model. `escalated` means struggle moved that turn to the hard model; on Go that is DeepSeek `#max`, on the free routers the DeepSeek free family switch, and on Claude `opus#high`.
- **API:** `POST /api/rpc/jev-router.status/get` with body `{"input":{"sessionID":"ses_..."}}` returns that session's route. Omitting `sessionID` returns the most recently reported route. Manually selecting another model records a `manual` route and hides the router pill.

## Decision log

Each state change appends a record to a per-session log (last 60 kept), so routing can be reviewed after the fact:

```bash
curl -s localhost:PORT/api/rpc/jev-router.status/decisions \
  -d '{"input":{"sessionID":"ses_..."}}'
```

Each record holds `ts`, `userMessageID`, `routerVersion`, `agent`, `kind` (`primary` or `subagent`), `phase`, `route`, `probabilities`, `mentions`, `invokedSkills`, `skillListAvailable`, `previousRoute`, `resolvedModel` (provider/model#variant), `tier`, `escalated`, `edited`, `keyword` and `stakes` when one of the overrides fired, `retries` once failure triage granted one, `held` when the cache hold kept a lower classification at the previous route, and `degraded` when a classifier fallback was used. `explore` subagents are logged too, with an empty `userMessageID`, so the log shows every path taken.

`routerVersion` is a fingerprint of the thresholds, failure limits, and log policy version that produced the decision. Group by it before drawing conclusions: records from different versions are not comparable, and route-table changes show up in `resolvedModel` instead. The log is analysis-only; if storage rejects a write, routing is unaffected.

The UI parts read the same server-side state; they load from `src/tui.tsx` and the prebuilt `dist/gui-experimental.cjs` (rebuild with `mise run build` — or `vpr build` — from this directory after GUI edits; toolchain comes from `mise.toml`).

## Development

```text
src/
  index.ts             server part: model registration, resolve hook, RPC
  rpc.ts               JevStatus RPC contract, shared by every part
  tui.tsx              TUI part: prompt footer status
  gui.tsx              GUI part: desktop composer pill, built to dist/
  types.ts             shared types
  policy/              what the router decides with
    config.ts          thresholds, limits, classifier list, ROUTER_VERSION
    profiles.ts        virtual model profiles (route tables, escalation, subagent configs)
    routes.ts          lookup helpers over profiles (routesFor, escalationFor, etc.)
  routing/             how a request becomes a route
    classify.ts        turn classification and failure triage (Jev decisions)
    primary.ts         per-request routing for primary sessions
    subagent.ts        per-request routing for child sessions
  session/             reading the session and persisting router state
    messages.ts        edits and failures read out of the session
    state.ts           per-turn router state in plugin storage
    decisions.ts       the per-session decision log
```

The files at the root of `src/` are the plugin parts that `package.json` exports and the build entry point; the folders are internals of the server part.

Tooling is [Vite+](https://viteplus.dev) (`vp`), installed through `mise.toml`; its config is in `vite.config.ts`.

| Command                                             | What it does                       |
| --------------------------------------------------- | ---------------------------------- |
| `vp check`                                          | Format check, lint, and type-check |
| `vp check --fix`                                    | Apply formatting and lint fixes    |
| `vp check --no-fmt --no-lint` (`npm run typecheck`) | Type-check only                    |
| `vp pack` (`npm run build`)                         | Build `dist/gui-experimental.cjs`  |

The same tasks exist as `mise run check`, `mise run typecheck`, and `mise run build`. CI runs `vp check` and `vp pack`.

## Data sources

- <https://xhang1108.github.io/opencode-cost-per-intelligence/data/merged.json> (2026-11-26 snapshot)
- <https://opencode.ai/inference/go/v1/models>
- <https://opencode.ai/inference/v1/models>
- <https://opencode.ai/docs/console/go>
- <https://opencode.ai/docs/console/models#jev>

Hy4 Flash Free and HungerG Free have no AA Intelligence Index score in the snapshot; their placement is based on their stated capabilities and cost rather than benchmark rank. Muse Spark 1.3 Contributor scores 36.6 at roughly $0.021/task, but it trains on request data and is region-gated. DeepSeek V4.1 Flash remains the zero-retention pick and the manual fallback if Muse is unavailable or its terms are not acceptable: `#high` scores 28.7 at roughly $0.018/task and `#max` 32.4 at roughly $0.024/task, both ahead of GLM-5.3's 31.6 at roughly $0.100/task. Kimi K3.1 Pro is the manual quality ceiling at 46.6 when a single task matters more than cost.
