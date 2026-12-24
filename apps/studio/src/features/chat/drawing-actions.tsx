import { useAtom } from "@effect/atom-react";
import { Button } from "@sketchi/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@sketchi/ui/components/dropdown-menu";
import { Icon } from "@sketchi/ui/components/icon";
import { Link, useRouter } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";

import type { ArtifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { shareLink } from "@/features/artifacts/share-link";
import { svgDownload } from "@/features/artifacts/svg-download";
import { resourceError } from "@/features/projects/client";

export interface ReadyStudioArtifact {
	artifactId: string;
	urls: ArtifactFileUrls;
}

export function DrawingActions({ artifact }: { artifact: ReadyStudioArtifact }) {
	const { artifactId, urls } = artifact;
	const [svg, downloadSvg] = useAtom(svgDownload);
	const [shared, copyLink] = useAtom(shareLink);
	const path = useRouter().buildLocation({
		params: { artifactId },
		to: "/artifacts/$artifactId",
	}).href;
	return (
		<div className="studio__actions">
			<p className="studio__actions-note" role="status">
				{AsyncResult.isFailure(svg)
					? resourceError(svg, "The SVG could not be made. Try again.")
					: AsyncResult.isFailure(shared)
						? resourceError(shared, "The link could not be copied.")
						: AsyncResult.isSuccess(shared) && shared.value === path
							? "Link copied. Anyone with it can view this version."
							: null}
			</p>
			<Button asChild size="sm">
				<Link params={{ artifactId }} to="/artifacts/$artifactId/edit">
					<Icon aria-hidden="true" name="edit" /> Edit
				</Link>
			</Button>
			<Button onClick={() => copyLink(path)} size="sm" variant="outline">
				<Icon aria-hidden="true" name="copy" /> Share
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button disabled={svg.waiting} size="sm" variant="outline">
						<Icon aria-hidden="true" name="download" /> Download
						<Icon aria-hidden="true" name="chevron-down" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem onSelect={() => downloadSvg(artifactId)}>SVG image</DropdownMenuItem>
					<DropdownMenuItem asChild>
						<a download={`${artifactId}.excalidraw`} href={urls.drawing}>
							Excalidraw file
						</a>
					</DropdownMenuItem>
					<DropdownMenuItem asChild>
						<a download={`${artifactId}.json`} href={urls.scene}>
							JSON
						</a>
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
