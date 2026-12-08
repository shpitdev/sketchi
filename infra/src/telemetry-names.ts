export function telemetryNames(stage: string) {
	const stream = `sketchi_telemetry_spans_${stage}`;
	return {
		bucket: `sketchi-telemetry-${stage}`,
		stream,
		sink: `${stream}_catalog`,
		pipeline: `${stream}_to_catalog`,
	};
}
