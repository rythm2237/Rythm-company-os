import { AiGatewayError } from "@/lib/ai/gateway-errors";

const minuteMs = 60_000;

/** Local overload protection. Durable workspace credit reservations remain authoritative. */
export function createTenantRequestLimiter({
  requestsPerMinute = 60,
  concurrentRequests = 8,
  now = () => performance.now(),
} = {}) {
  const tenants = new Map<string, { started: number; count: number; active: number }>();
  let nextSweep = 0;

  return (organizationId: string) => {
    const time = now();
    if (time >= nextSweep) {
      for (const [id, state] of tenants) {
        if (!state.active && time - state.started >= minuteMs) tenants.delete(id);
      }
      nextSweep = time + minuteMs;
    }
    const state = tenants.get(organizationId) ?? { started: time, count: 0, active: 0 };
    if (time - state.started >= minuteMs) {
      state.started = time;
      state.count = 0;
    }
    if (state.active >= concurrentRequests || state.count >= requestsPerMinute) {
      throw new AiGatewayError("rate_limited", "The tenant AI request limit was reached.", true);
    }
    tenants.set(organizationId, state);
    state.count++;
    state.active++;
    return () => { state.active--; };
  };
}
