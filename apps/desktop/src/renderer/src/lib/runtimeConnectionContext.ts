import { createContext, useContext } from "react";
import type { queueKeys } from "./runtimeConnection";

/** A conversation's queues and turn tail share its host-scoped runtime observation. */
export const RuntimeConnectionContext = createContext<keyof typeof queueKeys | null>(null);
export const useRuntimeProblem = () => useContext(RuntimeConnectionContext);
