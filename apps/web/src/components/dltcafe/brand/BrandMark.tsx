// DLT Cafe: the Cafe Content mark: a white bolt on the app's green tile.
// Same art as the app icon (apps/desktop/build/icon.svg) and favicon.
import type { JSX } from "react";
import { useId } from "react";

export function BrandMark({ size = 24, className, title }: { size?: number; className?: string; title?: string }): JSX.Element {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#047857" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="5.5" fill={`url(#${id})`} />
      <path transform="translate(12 12) scale(0.7) translate(-12 -12)" d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" fill="#fff" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
