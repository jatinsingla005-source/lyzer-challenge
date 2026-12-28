import { Overlay, type OverlayProps } from "./overlay";

/** Opens at the right edge, so the page it explains stays partly in view. */
export function SidePanel(props: OverlayProps) {
  return <Overlay {...props} position="inset-y-0 right-0 w-full max-w-xl" />;
}
