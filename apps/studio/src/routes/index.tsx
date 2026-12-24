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
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { StudioHeader } from "@/components/studio-header";
import { TooltipProvider } from "@sketchi/ui/components/tooltip";
import {
	ArtifactActions,
	StudioComposer,
	StudioIntro,
	StudioStarters,
} from "@/features/chat/surface";
import {
	isDiagramToolPart,
	sceneDrawing,
	type StudioBuildState,
} from "@/features/chat/build-result";
import { conversationTurns, turnsLeadingTo } from "@/features/chat/conversation-turns";
import { DrawingProgress, FailedDrawingNote, VersionCard } from "@/features/chat/drawing-status";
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

function StagePlaceholder({
	hasFailed,
	incomingParts,
	pending,
	onCompose,
}: {
	hasFailed: boolean;
	incomingParts: readonly string[];
	pending: boolean;
	onCompose: () => void;
}) {
	return (
		<div aria-busy={pending} className="studio__stage-placeholder">
			{hasFailed && !pending ? (
				<p className="studio__stage-placeholder-text">
					This one couldn’t be drawn. Ask for a change or try another request.
				</p>
			) : null}
			{!pending ? <StageReplyButton onCompose={onCompose} /> : null}
			{incomingParts.length > 0 ? (
				<div className="studio__ghosts">
					{incomingParts.map((label) => (
						<span className="studio__ghost" key={label}>
							{label}
						</span>
					))}
				</div>
			) : null}
		</div>
	);
}

function StageReplyButton({ onCompose }: { onCompose: () => void }) {
	return (
		<button className="studio__artifact-link" onClick={onCompose} type="button">
			<Icon name="message-square" aria-hidden="true" size={16} /> Reply in conversation
		</button>
	);
}

function DiagramStage({
	build,
	pending,
	onCompose,
	onShowCurrent,
	onStop,
}: {
	build: StudioBuildState;
	pending: boolean;
	onCompose: () => void;
	onShowCurrent: () => void;
	onStop: () => void;
}) {
	const { activePart, current, failures, incomingParts, shown } = build;
	return (
		<section aria-label="Diagram" className="studio__stage" id="playground-diagram">
			<header className="studio__stage-head">
				{shown ? (
					<h2 className="studio__stage-title" title={shown.title}>
						{shown.title}
					</h2>
				) : null}
				{shown && shown !== current ? (
					<p className="studio__stage-older">
						Version {shown.number}. Your next change starts from here.
						<button className="studio__artifact-link" onClick={onShowCurrent} type="button">
							Back to version {current?.number}
						</button>
					</p>
				) : null}
				{pending ? (
					<button
						className="studio__artifact-link studio__stage-stop"
						onClick={onStop}
						type="button"
					>
						<Icon name="square" aria-hidden="true" size={14} /> Stop
					</button>
				) : null}
			</header>
			<div className="studio__stage-card">
				{shown ? (
					<DrawingEditor
						revision={shown.artifact.artifactId}
						title={shown.title}
						scene={sceneDrawing(shown.scene)}
						viewModeEnabled={true}
						zenModeEnabled={true}
					/>
				) : (
					<StagePlaceholder
						hasFailed={failures.size > 0}
						incomingParts={incomingParts}
						pending={pending}
						onCompose={onCompose}
					/>
				)}
				{activePart && shown ? (
					<div className="studio__stage-status">
						<span className="studio__stage-dot" />
						{incomingParts.at(-1) ?? "Changing the drawing"}
					</div>
				) : null}
			</div>
			<div className="studio__stage-footer">
				{shown ? <ArtifactActions artifact={shown.artifact} /> : null}
			</div>
		</section>
	);
}

function StudioRoute() {
	const [mobilePanel, setMobilePanel] = useState<"chat" | "diagram">("chat");
	const composerRef = useRef<HTMLTextAreaElement>(null);
	const { build, busy, continued, error, messages, showVersion, status, stop, submit } =
		useStudioChat();

	const send = (text: string) => {
		const trimmed = text.trim();
		if (trimmed && !busy) submit(trimmed);
	};

	const handleSubmit = (message: { text?: string }) => {
		if (busy) stop();
		else if (message.text) send(message.text);
	};

	const focusComposer = () => {
		setMobilePanel("chat");
		requestAnimationFrame(() => composerRef.current?.focus());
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

				<p aria-atomic="true" className={error ? "studio__error" : "sr-only"} role="alert">
					{error ?? null}
				</p>
				{error ? (
					<button
						className="studio__artifact-link"
						onClick={() => submit({ retry: true })}
						type="button"
					>
						Try again
					</button>
				) : null}

				<div className="studio__body">
					{!isEmpty ? (
						<DiagramStage
							key="stage"
							build={build}
							pending={busy}
							onCompose={focusComposer}
							onShowCurrent={() => showVersion(undefined)}
							onStop={() => stop()}
						/>
					) : null}

					<section
						aria-label="Conversation"
						className="studio__chat"
						id="playground-conversation"
						key="chat"
					>
						{/* The composer keeps one position in this list, so sending the first
						    prompt swaps the content around it without remounting the field. */}
						{isEmpty ? (
							<>
								<StudioIntro />
								<StudioStarters onSelect={send} />
							</>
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

						<StudioComposer
							buildMode={build.shown !== undefined}
							composerRef={composerRef}
							onSubmit={handleSubmit}
							status={status}
						/>
					</section>
				</div>
			</main>
		</TooltipProvider>
	);
}
