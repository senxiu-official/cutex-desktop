import { createContext } from "react";
import type { SessionDelivery } from "@cutex-desktop/protocol";

export const ResumeWithAgent = createContext(false);

export function deliveryPaused(delivery: SessionDelivery | null | undefined): boolean {
  return delivery?.state === "held" && (delivery.reason === "paused" || delivery.reason === "stopHold");
}
