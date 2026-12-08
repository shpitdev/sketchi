import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";

/** @public The inferred error types of exported Effects name this branded class. */
export class OpsError extends Schema.TaggedError<OpsError, { readonly brand: unique symbol }>()(
	"OpsError",
	{
		message: Schema.String,
	},
) {}

export function opsError(message: string) {
	return new OpsError({ message });
}

export interface RunOptions {
	readonly cwd?: string;
	readonly env?: Record<string, string | undefined>;
}

const KILL = { killSignal: "SIGTERM", forceKillAfter: "10 seconds" } as const;

function command(file: string, args: readonly string[], options: RunOptions) {
	return ChildProcess.make(file, args, {
		...KILL,
		...(options.cwd ? { cwd: options.cwd } : {}),
		...(options.env ? { env: options.env } : {}),
		extendEnv: true,
	});
}

const decoder = () => {
	const text = new TextDecoder();
	return (chunks: Iterable<Uint8Array>) => {
		let out = "";
		for (const chunk of chunks) out += text.decode(chunk, { stream: true });
		return out + text.decode();
	};
};

export const capture = Effect.fn("ops.process.capture")(function* (
	file: string,
	args: readonly string[],
	options: RunOptions = {},
) {
	return yield* Effect.scoped(
		Effect.gen(function* () {
			const handle = yield* command(file, args, options);
			const [stdout, stderr, code] = yield* Effect.all(
				[Stream.runCollect(handle.stdout), Stream.runCollect(handle.stderr), handle.exitCode],
				{ concurrency: "unbounded" },
			);
			return { code: Number(code), stdout: decoder()(stdout), stderr: decoder()(stderr) };
		}),
	);
});

export const output = Effect.fn("ops.process.output")(function* (
	file: string,
	args: readonly string[],
	options: RunOptions = {},
) {
	const result = yield* capture(file, args, options).pipe(
		Effect.mapError((error) => opsError(`${file} ${args.join(" ")}: ${error.message}`)),
	);
	if (result.code !== 0) {
		return yield* opsError(
			`${file} ${args.join(" ")} failed with exit status ${result.code}${result.stderr.trim() ? `:\n${result.stderr.trim()}` : "."}`,
		);
	}
	return result.stdout;
});

/** A command that cannot start exits 127 with the reason in its log. */
export const runToLog = Effect.fn("ops.process.runToLog")(function* (
	file: string,
	args: readonly string[],
	logFile: string,
	options: RunOptions = {},
) {
	const fs = yield* FileSystem.FileSystem;
	return yield* Effect.scoped(
		Effect.gen(function* () {
			const handle = yield* command(file, args, options);
			const [, code] = yield* Effect.all(
				[Stream.run(handle.all, fs.sink(logFile)), handle.exitCode],
				{ concurrency: "unbounded" },
			);
			return Number(code);
		}),
	).pipe(
		Effect.catchTag("PlatformError", (error) =>
			fs.writeFileString(logFile, `${error.message}\n`).pipe(Effect.orDie, Effect.as(127)),
		),
	);
});
