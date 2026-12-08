import { DurableObject } from "cloudflare:workers";

import { type ClientLimitDecision, takeClientRequest } from "./client-limit";

export class ClientRateLimit extends DurableObject {
	async take(limit: number, windowMs: number): Promise<ClientLimitDecision> {
		// @effect-diagnostics-next-line globalDate:off -- The Durable Object records the wall clock used by its persisted rate-limit window and alarm.
		const now = Date.now();
		const decision = await takeClientRequest(this.ctx.storage, limit, windowMs, now);
		if (decision.allowed) await this.ctx.storage.setAlarm(now + windowMs);
		return decision;
	}

	async alarm(): Promise<void> {
		await this.ctx.storage.deleteAll();
	}
}
