import { docs as timelineFamilyDocs } from "./docs";
import * as timelineFamily from "./document";
import { timelineBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidTimelineMarker, renderTimelineDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const timelineDescriptor = family({
	operation: "buildTimeline",
	path: "/api/v1/timelines/build",
	canvasRoles: { "timeline-marker": (_scene, node) => isStructurallyValidTimelineMarker(node) },
	build: timelineBuild,
	...canonicalFamily({
		type: "timeline",
		diagram: timelineFamily.TimelineDiagram,
		validate: timelineFamily.validateTimelineDiagram,
		render: alwaysRenders(renderTimelineDiagram),
		counts: timelineFamily.counts,
		validationError: timelineFamily.TimelineValidationError,
		toSpec: withoutTag,
	}),
	docs: timelineFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["events"]),
});
