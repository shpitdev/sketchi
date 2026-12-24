import { NodeFileSystem, NodeRuntime, NodeStream } from "@effect/platform-node";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { Tar } from "effect/encoding";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { resolve } from "node:path";
import { createGunzip } from "node:zlib";

import { CONCEPT_ICONS } from "../src/concepts";
import { LucideIconNode } from "../src/lucide-recipes";

const icons: Record<string, typeof LucideIconNode> = {};
for (const { lucide } of CONCEPT_ICONS) {
	if (lucide) icons[lucide] = LucideIconNode;
}
const ConceptNodes = Schema.fromJsonString(Schema.Struct(icons));
const Pack = Schema.Struct({
	"package/icon-nodes.json": ConceptNodes,
	"package/LICENSE": Schema.NonEmptyString,
});

const refresh = Effect.gen(function* () {
	const response = yield* HttpClient.get(
		"https://registry.npmjs.org/lucide-static/-/lucide-static-1.74.0.tgz",
	).pipe(
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.provideService(FetchHttpClient.RequestInit, {
			integrity:
				"sha512-+USG34tDoFrWhZGLaF+KrjWPtB1yhGY1h/jRzxasEUP5v3SoE34DIBIiaCoHC4fqkJHegCoumEOF4YgV0jjZMA==",
		}),
	);
	const files = yield* response.stream.pipe(
		NodeStream.pipeThroughSimple(createGunzip),
		Stream.pipeThroughChannelOrFail(Tar.decode()),
		Stream.filter(({ header }) => Object.hasOwn(Pack.fields, header.path)),
		Stream.mapEffect(({ header, body }) =>
			body.pipe(
				Stream.decodeText,
				Stream.mkString,
				Effect.map((text) => [header.path, text] as const),
			),
		),
		Stream.runCollect,
	);
	const pack = yield* Schema.decodeUnknownEffect(Pack)(Object.fromEntries(files));
	const geometry = yield* Schema.encodeEffect(ConceptNodes)(pack["package/icon-nodes.json"]);
	const fs = yield* FileSystem.FileSystem;
	const directory = resolve(import.meta.dirname, "../pipeline-output/lucide");
	yield* fs.makeDirectory(directory, { recursive: true });
	yield* fs.writeFileString(resolve(directory, "LICENSE"), pack["package/LICENSE"]);
	yield* fs.writeFileString(resolve(directory, "icon-nodes.json"), `${geometry}\n`);
});

NodeRuntime.runMain(refresh.pipe(Effect.provide([NodeFileSystem.layer, FetchHttpClient.layer])));
