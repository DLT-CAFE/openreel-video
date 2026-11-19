// DLT Cafe: J/K/L shuttle, as in Premiere, Resolve and Final Cut.
//   L  play forward; press again for 2x, then 4x
//   J  play backward; press again for 2x, then 4x (picture only, no sound)
//   K  stop (and back to normal speed)
// Reverse play scrubs the playhead with requestAnimationFrame, since the engine
// only plays forward.
import { useTimelineStore } from "../../stores/timeline-store";

const SPEEDS = [1, 2, 4];
let reverseSpeed = 0;
let raf = 0;
let last = 0;

function stopReverse(): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  reverseSpeed = 0;
}

function tick(now: number): void {
  const t = useTimelineStore.getState();
  const dt = last ? (now - last) / 1000 : 0;
  last = now;
  const next = Math.max(0, t.playheadPosition - dt * reverseSpeed);
  t.seekTo(next);
  if (next <= 0) {
    stopReverse();
    return;
  }
  raf = requestAnimationFrame(tick);
}

const faster = (cur: number) => SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(cur) + 1)] ?? SPEEDS[0];

export function shuttleForward(): void {
  const t = useTimelineStore.getState();
  if (reverseSpeed) {
    stopReverse();
    t.setPlaybackRate(1);
    t.play();
    return;
  }
  if (t.playbackState === "playing") t.setPlaybackRate(faster(t.playbackRate));
  else {
    t.setPlaybackRate(1);
    t.play();
  }
}

export function shuttleReverse(): void {
  const t = useTimelineStore.getState();
  if (t.playbackState === "playing") t.pause();
  t.setPlaybackRate(1);
  reverseSpeed = reverseSpeed ? faster(reverseSpeed) : 1;
  if (!raf) {
    last = 0;
    raf = requestAnimationFrame(tick);
  }
}

export function shuttleStop(): void {
  stopReverse();
  const t = useTimelineStore.getState();
  t.pause();
  t.setPlaybackRate(1);
}

/** Any other transport command ends reverse play. */
export const endReverse = stopReverse;
export const isReversing = (): boolean => reverseSpeed > 0;
