import { docs as wireframeFamilyDocs } from "./docs";
import { WireframeDiagram } from "./document/wireframe-schemas";
import { WireframeValidationError, validateWireframeDiagram } from "./document/validation";
import { counts as wireframeCounts } from "./document/diagram-counts";
import { wireframeBuild, wireframeScene } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const wireframeDescriptor = family({
	operation: "buildWireframe",
	path: "/api/v1/wireframes/build",
	canvasRoles: {
		"wireframe-widget": (_scene, node) => !node.icon,
		"wireframe-region": (_scene, node) => !node.icon,
	},
	build: wireframeBuild,
	...canonicalFamily({
		type: "wireframe",
		diagram: WireframeDiagram,
		validate: validateWireframeDiagram,
		render: alwaysRenders(wireframeScene),
		counts: wireframeCounts,
		validationError: WireframeValidationError,
		toSpec: withoutTag,
	}),
	docs: wireframeFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["screens"]),
});
