import { Overlay, type OverlayProps } from "./overlay";

export function Dialog(props: OverlayProps) {
  return (
    <Overlay
      {...props}
      position="top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-1/2 rounded-control"
    />
  );
}
