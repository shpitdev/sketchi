import { Option } from "effect";
import type { Markdown } from "effect/ui/html";

import { parseChatMarkdown } from "@/features/chat/chat-markdown";
import { codeActions, connectMarkdownActions, tableActions } from "@/features/chat/markdown-actions";

// An inline ref would reconnect on every render, closing an expanded table while a reply arrives.
const connectActions = (reply: HTMLDivElement) => connectMarkdownActions(reply);

export function MarkdownRenderer({ children }: { children: string }) {
  return (
    <div className="studio__markdown" ref={connectActions}>
      <Blocks nodes={parseChatMarkdown(children).blocks} />
    </div>
  );
}

function Blocks({ nodes }: { nodes: ReadonlyArray<Markdown.Block> }) {
  return nodes.map((node, index) => <Block key={index} node={node} />);
}

function Block({ node }: { node: Markdown.Block }) {
  switch (node._tag) {
    case "Heading": {
      const Tag = `h${node.level}` as const;
      return (
        <Tag>
          <Inlines nodes={node.content} />
        </Tag>
      );
    }
    case "Paragraph":
      return (
        <p>
          <Inlines nodes={node.content} />
        </p>
      );
    case "CodeBlock":
      return (
        <div className="studio__code">
          <span>{Option.getOrNull(node.language)}</span>
          <Actions labels={codeActions} />
          <pre>
            <code>{node.value}</code>
          </pre>
        </div>
      );
    case "List": {
      const items = node.items.map((item, index) => (
        <li key={index}>
          {Option.isSome(item.checked) ? (
            <input
              aria-label={item.checked.value ? "Done" : "To do"}
              checked={item.checked.value}
              disabled
              type="checkbox"
            />
          ) : null}
          <Blocks nodes={item.blocks} />
        </li>
      ));
      return node.isOrdered ? (
        <ol start={Option.getOrUndefined(node.startNumber)}>{items}</ol>
      ) : (
        <ul>{items}</ul>
      );
    }
    case "Blockquote":
      return (
        <blockquote>
          <Blocks nodes={node.blocks} />
        </blockquote>
      );
    case "ThematicBreak":
      return <hr />;
    case "Table":
      return (
        <div className="studio__table">
          <Actions labels={tableActions} />
          <div>
            <table>
              <thead>
                <TableRow cell="th" row={node.headerRow} table={node} />
              </thead>
              <tbody>
                {node.bodyRows.map((row, index) => (
                  <TableRow cell="td" key={index} row={row} table={node} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    case "Island":
      return null;
  }
}

function Actions({ labels }: { labels: Record<string, string> }) {
  return Object.entries(labels).map(([action, label]) => (
    <button aria-label={label} data-action={action} key={action} title={label} type="button" />
  ));
}

const textAlign = { None: undefined, Left: "left", Center: "center", Right: "right" } as const;

function TableRow({
  cell: Cell,
  row,
  table,
}: {
  cell: "th" | "td";
  row: Markdown.TableRow;
  table: Markdown.Table;
}) {
  return (
    <tr>
      {row.cells.map(({ content }, column) => (
        <Cell key={column} style={{ textAlign: textAlign[table.alignments[column] ?? "None"] }}>
          <Inlines nodes={content} />
        </Cell>
      ))}
    </tr>
  );
}

function Inlines({ nodes }: { nodes: ReadonlyArray<Markdown.Inline> }) {
  return nodes.map((node, index) => <Inline key={index} node={node} />);
}

function Inline({ node }: { node: Markdown.Inline }) {
  switch (node._tag) {
    case "Text":
      return node.value;
    case "InlineCode":
      return <code>{node.value}</code>;
    case "HardBreak":
      return <br />;
    case "Emphasis":
      return (
        <em>
          <Inlines nodes={node.content} />
        </em>
      );
    case "Strong":
      return (
        <strong>
          <Inlines nodes={node.content} />
        </strong>
      );
    case "Strikethrough":
      return (
        <del>
          <Inlines nodes={node.content} />
        </del>
      );
    case "Link":
      return (
        <a
          href={node.url}
          rel="noreferrer"
          target="_blank"
          title={Option.getOrUndefined(node.title)}
        >
          <Inlines nodes={node.content} />
        </a>
      );
    case "Image":
      return (
        <img alt={node.alt} src={node.url} title={Option.getOrUndefined(node.title)} />
      );
    case "InlineIsland":
      return null;
  }
}
