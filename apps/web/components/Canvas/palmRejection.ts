/**
 * Palm rejection (spec §8.6): once a pen is seen, touches on the canvas stop drawing.
 *
 * tldraw's pen mode already ignores touch while it is on, but it only turns itself on
 * for direct-display pens. We switch it on for *any* pen pointer, so a palm resting on
 * a tablet never draws once the student has used a stylus. Two-finger pinch still zooms.
 * O(1) per pointerdown.
 */
export function attachPalmRejection(target: EventTarget, enterPenMode: () => void): () => void {
  let penSeen = false;
  const onPointerDown = (e: Event) => {
    if (!penSeen && (e as PointerEvent).pointerType === "pen") {
      penSeen = true;
      enterPenMode();
    }
  };
  target.addEventListener("pointerdown", onPointerDown, { capture: true });
  return () => target.removeEventListener("pointerdown", onPointerDown, { capture: true });
}
