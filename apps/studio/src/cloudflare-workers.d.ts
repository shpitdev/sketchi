declare module "cloudflare:workers" {
	export const env: import("./server/studio-env.server").StudioEnv;

	export function waitUntil(promise: Promise<unknown>): void;

	/** The Durable Object storage calls Studio's objects make. */
	export interface DurableObjectStorage {
		get<T>(key: string): Promise<T | undefined>;
		put<T>(key: string, value: T): Promise<void>;
		list<T>(options?: { prefix?: string }): Promise<Map<string, T>>;
		delete(keys: string[]): Promise<number>;
		setAlarm(scheduledTime: number): Promise<void>;
		deleteAll(): Promise<void>;
	}

	export abstract class RpcTarget {}

	export abstract class DurableObject<Env = unknown> {
		protected readonly ctx: {
			waitUntil(promise: Promise<unknown>): void;
			readonly storage: DurableObjectStorage;
		};
		protected readonly env: Env;
		constructor(ctx: unknown, env: Env);
	}
}
