import { cjk } from "@streamdown/cjk";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import "katex/dist/katex.min.css";
import { Streamdown, type StreamdownProps } from "streamdown";

import { studioStreamdownIcons } from "./streamdown-icons";

const plugins = { cjk, code, math };

export function MarkdownRenderer(props: StreamdownProps) {
  return <Streamdown icons={studioStreamdownIcons} plugins={plugins} {...props} />;
}
