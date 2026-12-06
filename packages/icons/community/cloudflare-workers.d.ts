declare module "cloudflare:workers" {
	/** The Durable Object storage calls the client-limit object makes. */
	export interface DurableObjectStorage {
		get<T>(key: string): Promise<T | undefined>;
		put<T>(key: string, value: T): Promise<void>;
		setAlarm(scheduledTime: number): Promise<void>;
		deleteAll(): Promise<void>;
	}

	export abstract class DurableObject<Env = unknown> {
		protected readonly ctx: { readonly storage: DurableObjectStorage };
		protected readonly env: Env;
		constructor(ctx: unknown, env: Env);
	}
}
