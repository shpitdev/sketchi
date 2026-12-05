import { assert, describe, it } from "@effect/vitest";

import {
	CliBuildError,
	CliExportError,
	CliFilesystemError,
	CliGenerationError,
	CliInputError,
	CliShareError,
	CliStorageError,
	CliValidationError,
	exitCodeForFailure,
} from "../src/errors";

describe("output envelopes and exits", () => {
	it("keeps the documented exit mapping stable", () => {
		const failures = [
			CliInputError.make({
				code: "interactive_stdin",
				message: "m",
				hint: "h",
			}),
			CliInputError.make({ code: "invalid_json", message: "m", hint: "h" }),
			CliValidationError.make({ message: "m", hint: "h", details: [] }),
			CliBuildError.make({
				status: "failed",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliStorageError.make({
				code: "diagram_not_found",
				message: "m",
				hint: "h",
			}),
			CliStorageError.make({
				code: "diagram_already_exists",
				message: "m",
				hint: "h",
			}),
			CliFilesystemError.make({
				cause: null,
				operation: "read",
				path: "p",
				message: "m",
			}),
			CliExportError.make({
				code: "format_unavailable",
				format: "png",
				message: "m",
				hint: "h",
			}),
			CliGenerationError.make({
				code: "invalid_generated_document",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliShareError.make({
				code: "invalid_share_link",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliShareError.make({
				code: "share_transport_failed",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliGenerationError.make({
				code: "provider_failure",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliGenerationError.make({
				code: "generation_timeout",
				message: "m",
				hint: "h",
				details: [],
			}),
			CliGenerationError.make({
				code: "malformed_output",
				message: "m",
				hint: "h",
				details: [],
			}),
		];

		assert.deepStrictEqual(
			failures.map(exitCodeForFailure),
			[2, 3, 3, 4, 5, 6, 7, 8, 3, 3, 13, 10, 11, 12],
		);
	});
});
