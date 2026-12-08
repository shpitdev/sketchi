export interface ClientLimitDecision {
	readonly allowed: boolean;
	readonly retryAfterSeconds: number;
}

export interface ClientLimitStorage {
	get<T>(key: string): Promise<T | undefined>;
	put<T>(key: string, value: T): Promise<void>;
}

export interface ClientLimitNamespace {
	getByName(name: string): {
		take(limit: number, windowMs: number): Promise<ClientLimitDecision>;
	};
}

const REQUESTS = "requests";

/**
 * Workers' rate-limit binding is eventually consistent and was seen never to refuse; this counts
 * every request. A refused request is not counted, so a client that keeps retrying is let in as
 * soon as its oldest request ages out.
 */
export async function takeClientRequest(
	storage: ClientLimitStorage,
	limit: number,
	windowMs: number,
	now: number,
): Promise<ClientLimitDecision> {
	const recent = ((await storage.get<number[]>(REQUESTS)) ?? []).filter(
		(time) => time > now - windowMs && time <= now,
	);
	if (recent.length >= limit) {
		const oldest = Math.min(...recent);
		return {
			allowed: false,
			retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
		};
	}
	await storage.put(REQUESTS, [...recent, now]);
	return { allowed: true, retryAfterSeconds: 0 };
}

export function clientAddress(request: Request): string {
	return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

export function limitClient(
	namespace: ClientLimitNamespace,
	request: Request,
	limit: number,
	windowMs: number,
): Promise<ClientLimitDecision> {
	return namespace.getByName(`client:${clientAddress(request)}`).take(limit, windowMs);
}
