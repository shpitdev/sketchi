import { Result } from "effect";
import { parseWireframeDiagram } from "./validation";
import { wireframeDiagramType } from "./wireframe-schemas";

export const wireframeFixture = parseWireframeDiagram({
	id: "mobile-login",
	title: "Mobile login",
	type: wireframeDiagramType,
	screens: [
		{
			id: "login",
			name: "Login",
			device: "mobile",
			children: [
				{ type: "image", label: "Logo", aspect: "square" },
				{ type: "heading", text: "Welcome back" },
				{ type: "text", text: "Sign in to see your orders and saved items." },
				{ type: "input", label: "Email", placeholder: "you@example.com" },
				{ type: "input", label: "Password", placeholder: "••••••••" },
				{ type: "checkbox", label: "Remember me", checked: true },
				{ type: "button", text: "Sign in", variant: "primary" },
				{ type: "link", text: "Forgot password?" },
				{ type: "divider" },
				{
					type: "row",
					align: "center",
					children: [
						{ type: "text", text: "New here?" },
						{ type: "link", text: "Create an account" },
					],
				},
			],
		},
	],
}).pipe(Result.getOrThrow);
