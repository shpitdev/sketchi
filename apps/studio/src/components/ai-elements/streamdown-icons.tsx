import { Icon, type IconName } from "@sketchi/ui/components/icon";
import type { IconMap } from "streamdown";

const streamdownIcon = (name: IconName): IconMap[keyof IconMap] =>
  ({ size = 16, ...props }) => <Icon {...props} name={name} size={size} />;

export const studioStreamdownIcons: IconMap = {
  CheckIcon: streamdownIcon("check"),
  CopyIcon: streamdownIcon("copy"),
  DownloadIcon: streamdownIcon("download"),
  ExternalLinkIcon: streamdownIcon("open"),
  Loader2Icon: streamdownIcon("loader"),
  Maximize2Icon: streamdownIcon("maximize"),
  RotateCcwIcon: streamdownIcon("rotate-ccw"),
  XIcon: streamdownIcon("x"),
  ZoomInIcon: streamdownIcon("zoom-in"),
  ZoomOutIcon: streamdownIcon("zoom-out"),
};
