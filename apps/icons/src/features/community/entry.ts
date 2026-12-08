import { type CommunityIconResult } from "@sketchi/community-icons/http-api";
import { String } from "effect";

export type CommunityIconEntry = Pick<
	CommunityIconResult,
	"slug" | "name" | "recipe" | "createdAt" | "url"
>;
export function bareSlug(slug: string): string {
	return String.replace(/^community\//u, "")(slug);
}
