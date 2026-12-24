import { Array, Option, Record, String } from "effect"
import type { SVGProps } from "react"

import arrowDown from "../../icons/arrow-down.svg?raw"
import bookOpen from "../../icons/book-open.svg?raw"
import brain from "../../icons/brain.svg?raw"
import caseSensitive from "../../icons/case-sensitive.svg?raw"
import check from "../../icons/check.svg?raw"
import checkCircle from "../../icons/check-circle.svg?raw"
import chevronDown from "../../icons/chevron-down.svg?raw"
import chevronRight from "../../icons/chevron-right.svg?raw"
import circle from "../../icons/circle.svg?raw"
import clock from "../../icons/clock.svg?raw"
import command from "../../icons/command.svg?raw"
import copy from "../../icons/copy.svg?raw"
import cornerDownLeft from "../../icons/corner-down-left.svg?raw"
import download from "../../icons/download.svg?raw"
import drawing from "../../icons/drawing.svg?raw"
import edit from "../../icons/edit.svg?raw"
import info from "../../icons/info.svg?raw"
import loader from "../../icons/loader.svg?raw"
import maximize from "../../icons/maximize.svg?raw"
import menu from "../../icons/menu.svg?raw"
import messageSquare from "../../icons/message-square.svg?raw"
import moon from "../../icons/moon.svg?raw"
import open from "../../icons/open.svg?raw"
import panelsTopLeft from "../../icons/panels-top-left.svg?raw"
import project from "../../icons/project.svg?raw"
import review from "../../icons/review.svg?raw"
import rotateCcw from "../../icons/rotate-ccw.svg?raw"
import save from "../../icons/save.svg?raw"
import scene from "../../icons/scene.svg?raw"
import search from "../../icons/search.svg?raw"
import shapes from "../../icons/shapes.svg?raw"
import square from "../../icons/square.svg?raw"
import sun from "../../icons/sun.svg?raw"
import upload from "../../icons/upload.svg?raw"
import wrench from "../../icons/wrench.svg?raw"
import x from "../../icons/x.svg?raw"
import xCircle from "../../icons/x-circle.svg?raw"
import zoomIn from "../../icons/zoom-in.svg?raw"
import zoomOut from "../../icons/zoom-out.svg?raw"

// Only each file's path `d` attributes are drawn, so an icon in packages/ui/icons
// must be paths only, on the 24 by 24 grid.
const sources = {
  "arrow-down": arrowDown,
  "book-open": bookOpen,
  brain: brain,
  "case-sensitive": caseSensitive,
  check: check,
  "check-circle": checkCircle,
  "chevron-down": chevronDown,
  "chevron-right": chevronRight,
  circle: circle,
  clock: clock,
  command: command,
  copy: copy,
  "corner-down-left": cornerDownLeft,
  download: download,
  drawing: drawing,
  edit: edit,
  info: info,
  loader: loader,
  maximize: maximize,
  menu: menu,
  "message-square": messageSquare,
  moon: moon,
  open: open,
  "panels-top-left": panelsTopLeft,
  project: project,
  review: review,
  "rotate-ccw": rotateCcw,
  save: save,
  scene: scene,
  search: search,
  shapes: shapes,
  square: square,
  sun: sun,
  upload: upload,
  wrench: wrench,
  x: x,
  "x-circle": xCircle,
  "zoom-in": zoomIn,
  "zoom-out": zoomOut,
}

export type IconName = keyof typeof sources

const paths = Record.map(sources, (source) =>
  Option.getOrElse(String.match(source, /(?<= d=")[^"]+/g), () => [])
)

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  name: IconName
  size?: number | string
}

function Icon({ name, size = 24, ...props }: IconProps) {
  return (
    <svg
      aria-hidden={props["aria-label"] === undefined ? true : undefined}
      data-icon={name}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.6}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {Array.map(paths[name], (d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  )
}

export { Icon }
