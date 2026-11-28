import type { Context } from "@opencode/plugin/promise/plugin";

export type PlanningRoute = "quick" | "standard" | "complex";

export type Route = PlanningRoute | "implementation";

export type Messages = Awaited<ReturnType<Context["session"]["context"]>>;
