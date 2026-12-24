import { useStudioChat } from "@/features/chat/chat-client";

import { DrawingEditor } from "@sketchi/editor-surface";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type ChatMessage } from "@/features/chat/chat-message";
import { Icon } from "@sketchi/ui/components/icon";
import { useRef, useState, type ReactNode } from "react";

import {
	Conversation,
	ConversationContent,
	ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { usePreloadMarkdown } from "@/components/ai-elements/markdown";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { StudioHeader } from "@/components/studio-header";
import { TooltipProvider } from "@sketchi/ui/components/tooltip";
import { StudioComposer, StudioIntro, StudioStarters } from "@/features/chat/surface";
import {
	drawsOwnTitle,
	isDiagramToolPart,
	sceneDrawing,
	type StudioBuildState,
} from "@/features/chat/build-result";
import { conversationTurns, turnsLeadingTo } from "@/features/chat/conversation-turns";
import { DrawingProgress, FailedDrawingNote, VersionCard } from "@/features/chat/drawing-status";
import { DrawingActions } from "@/features/chat/drawing-actions";
import { Button } from "@sketchi/ui/components/button";
import { cn } from "@sketchi/ui/lib/utils";

export const Route = createFileRoute("/")({
	component: StudioRoute,
});

function AssistantParts({
	build,
	message,
	onShowVersion,
}: {
	build: StudioBuildState;
	message: ChatMessage;
	onShowVersion: (id: string) => void;
}): ReactNode[] {
	return message.parts.map((part, index) => {
		const key = `${message.id}-${index}`;
		if (part.type === "text" && part.text.trim().length > 0)
			return <MessageResponse key={key}>{part.text}</MessageResponse>;
		if (part.type === "reasoning" && part.text.trim().length > 0)
			return (
				<Reasoning
					className="w-full"
					defaultOpen={false}
					isStreaming={part.state === "streaming"}
					key={key}
				>
					<ReasoningTrigger />
					<ReasoningContent>{part.text}</ReasoningContent>
				</Reasoning>
			);
		if (!isDiagramToolPart(part)) return null;
		const version = build.versions.get(part.toolCallId);
		if (version)
			return (
				<VersionCard
					isShown={version === build.shown}
					key={key}
					onShow={() => onShowVersion(version.id)}
					version={version}
				/>
			);
		const failure = build.failures.get(part.toolCallId);
		if (failure) return <FailedDrawingNote failure={failure} key={key} />;
		return part.toolCallId === build.activePart?.toolCallId && build.activeNoun ? (
			<DrawingProgress
				incomingParts={build.incomingParts}
				isChange={build.current !== undefined}
				key={key}
				noun={build.activeNoun}
			/>
		) : null;
	});
}

function userText(message: ChatMessage): string {
	return message.parts
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("")
		.trim();
}

function LooseParts({ names }: { names: readonly string[] }) {
	return (
		<ul aria-label="Parts being drawn" className="studio__loose-parts">
			{names.map((name, index) => (
				// The last name is still being written, so only its place identifies a card.
				<li key={index}>{name}</li>
			))}
		</ul>
	);
}

/** One sheet of paper: the first screen writes on it, and every drawing lands on it. */
function DrawingSheet({
	build,
	pending,
	onShowCurrent,
	onStop,
}: {
	build: StudioBuildState;
	pending: boolean;
	onShowCurrent: () => void;
	onStop: () => void;
}) {
	const { current, incomingParts, shown } = build;
	return (
		<section
			aria-busy={pending}
			aria-label="Diagram"
			className="studio__stage"
			id="playground-diagram"
		>
			<div className="studio__sheet sk-paper">
				{shown || pending ? (
					<header className="studio__sheet-head">
						{shown ? (
							<h2
								className={drawsOwnTitle(shown.scene) ? "sr-only" : undefined}
								title={shown.title}
							>
								{shown.title}
							</h2>
						) : null}
						{shown && shown !== current ? (
							<p className="studio__sheet-older">
								Version {shown.number}. Your next change starts from here.
								<Button onClick={onShowCurrent} size="sm" variant="link">
									Back to version {current?.number}
								</Button>
							</p>
						) : null}
						{shown ? <DrawingActions artifact={shown.artifact} /> : null}
						{pending ? (
							<div className="studio__sheet-stop">
								<Button onClick={onStop} size="sm" variant="outline">
									<Icon name="square" aria-hidden="true" /> Stop
								</Button>
							</div>
						) : null}
					</header>
				) : null}
				{shown ? (
					<DrawingEditor
						followsScene
						title={shown.title}
						scene={sceneDrawing(shown.scene)}
						viewModeEnabled={true}
						zenModeEnabled={true}
					/>
				) : null}
				{incomingParts.length > 0 ? <LooseParts names={incomingParts} /> : null}
			</div>
		</section>
	);
}

function StudioRoute() {
	const [mobilePanel, setMobilePanel] = useState<"chat" | "diagram">("chat");
	const composerRef = useRef<HTMLTextAreaElement>(null);
	const { build, busy, continued, error, messages, showVersion, status, stop, submit } =
		useStudioChat();

	const preloadMarkdown = usePreloadMarkdown();
	const send = (message: string | { retry: true }) => {
		const request = typeof message === "string" ? message.trim() : message;
		if (request && !busy) {
			submit(request);
			preloadMarkdown();
		}
	};

	const handleSubmit = (message: { text?: string }) => {
		if (busy) stop();
		else if (message.text) send(message.text);
	};

	const isEmpty = messages.length === 0;
	const showOnCanvas = (id: string) => {
		showVersion(id === build.current?.id ? undefined : id);
		setMobilePanel("diagram");
	};
	const turns = conversationTurns(messages);
	const latestTurn = turns.at(-1);
	const followed = new Set(turnsLeadingTo(turns, continued, latestTurn?.id).map(({ id }) => id));
	const isSilent =
		busy &&
		!latestTurn?.messages
			.slice(1)
			.some(({ parts }) => parts.some((part) => part.type !== "text" || part.text.trim() !== ""));
	const versionBehind = (turn: string) => {
		const from = continued.get(turn);
		return [...build.versions.values()].find((version) => version.turn === from);
	};

	return (
		<TooltipProvider delayDuration={300}>
			<main
				className={cn("studio", isEmpty ? "studio--empty" : "studio--build")}
				data-mobile-panel={mobilePanel}
			>
				<StudioHeader>
					<Link className="studio-header__link" to="/projects">
						Projects
					</Link>
				</StudioHeader>

				{!isEmpty ? (
					<div aria-label="Workspace view" className="studio__view-switch" role="group">
						<button
							aria-controls="playground-conversation"
							aria-pressed={mobilePanel === "chat"}
							onClick={() => setMobilePanel("chat")}
							type="button"
						>
							<Icon name="message-square" aria-hidden="true" size={16} /> Conversation
						</button>
						<button
							aria-controls="playground-diagram"
							aria-pressed={mobilePanel === "diagram"}
							onClick={() => setMobilePanel("diagram")}
							type="button"
						>
							<Icon name="panels-top-left" aria-hidden="true" size={16} /> Diagram
							{build.shown ? (
								<span className="studio__ready-dot">
									<span className="sr-only">Ready</span>
								</span>
							) : null}
						</button>
					</div>
				) : null}

				<div className="studio__body">
					<DrawingSheet
						build={build}
						pending={busy}
						onShowCurrent={() => showVersion(undefined)}
						onStop={() => stop()}
					/>

					<section
						aria-label="Conversation"
						className={cn("studio__chat", isEmpty && "sk-paper")}
						id="playground-conversation"
					>
						{/* The composer keeps one position in this list, so sending the first
						    prompt swaps the content around it without remounting the field. */}
						{isEmpty ? (
							<StudioIntro />
						) : (
							<Conversation className="studio__conversation">
								<ConversationContent>
									{turns.map((turn) => {
										const [asked, ...replies] = turn.messages;
										const from = versionBehind(turn.id);
										return (
											<div
												className="studio__turn"
												data-set-aside={!followed.has(turn.id) || undefined}
												key={turn.id}
											>
												{asked ? (
													<Message from="user">
														<MessageContent>
															{from ? (
																<span className="studio__asked-from">
																	From version {from.number}
																</span>
															) : null}
															{userText(asked)}
														</MessageContent>
													</Message>
												) : null}
												{replies.length > 0 ? (
													<Message from="assistant">
														<MessageContent className="w-full">
															{replies.map((message) => (
																<AssistantParts
																	build={build}
																	key={message.id}
																	message={message}
																	onShowVersion={showOnCanvas}
																/>
															))}
														</MessageContent>
													</Message>
												) : null}
											</div>
										);
									})}
									{isSilent ? (
										<Message from="assistant" key="pending">
											<MessageContent>
												<span className="studio__thinking">Sketching…</span>
											</MessageContent>
										</Message>
									) : null}
								</ConversationContent>
								<ConversationScrollButton aria-label="Scroll to latest message" />
							</Conversation>
						)}

						<div className={error ? "studio__error" : undefined}>
							<p aria-atomic="true" role="alert">
								{error ?? null}
							</p>
							{error ? (
								<Button onClick={() => send({ retry: true })} size="sm" variant="outline">
									Try again
								</Button>
							) : null}
						</div>

						<StudioComposer
							buildMode={build.shown !== undefined}
							composerRef={composerRef}
							onSubmit={handleSubmit}
							status={status}
						/>
						{isEmpty ? <StudioStarters onSelect={send} /> : null}
					</section>
				</div>
			</main>
		</TooltipProvider>
	);
}
