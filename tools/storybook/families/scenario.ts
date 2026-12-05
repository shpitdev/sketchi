/** The expected diagram of the scenario with this id; an unknown id fails the story file. */
export function scenarioDiagram<Diagram>(
	scenarios: readonly { readonly id: string; readonly expectedDiagram: Diagram }[],
	id: string,
): Diagram {
	const scenario = scenarios.find((entry) => entry.id === id);
	if (!scenario) throw new Error(`Unknown scenario ${id}`);
	return scenario.expectedDiagram;
}
