"use client";

import { createContext, useContext, useEffect, useId, useMemo, useState, type RefObject } from "react";

/**
 * Room for popovers inside a modal (RecordModal, ActionDialog). A dropdown or calendar opened near
 * the bottom of a modal used to hang past the end of its scrolling body, so
 * the options sat below the fold and had to be scrolled to. Instead, the
 * popover reserves the extra height it needs and the modal grows (animated)
 * to fit it, then shrinks back when it closes.
 */
export type ModalRoom = { reserve: (key: string, px: number) => void };

export const ModalRoomContext = createContext<ModalRoom | null>(null);

/**
 * For a modal: the room to provide to its popovers, and the extra bottom
 * padding to animate its scrolling body by (the largest request). Wrap the
 * body in <ModalRoomContext.Provider value={room}>, mark it data-modal-body,
 * and animate paddingBottom to MODAL_BODY_PAD + extra.
 */
export function useModalRoomHost() {
  const [reserved, setReserved] = useState<Record<string, number>>({});
  const room = useMemo<ModalRoom>(
    () => ({ reserve: (key, px) => setReserved((r) => ((r[key] ?? 0) === px ? r : { ...r, [key]: px })) }),
    [],
  );
  return { room, extra: Math.max(0, ...Object.values(reserved)) };
}

/** How the body grows and shrinks. */
export const ROOM_TRANSITION = { duration: 0.28, ease: [0.33, 1, 0.68, 1] as [number, number, number, number] };

/** The modal body's own bottom padding (py-5): the room is added on top of it. */
export const MODAL_BODY_PAD = 20;

/** Gap kept between the popover and the bottom edge of the modal body. */
const GAP = 12;

/**
 * While `open`, asks the surrounding modal to grow by however far the
 * popover reaches past the end of the form, then scrolls it into view.
 * Does nothing outside such a modal (page filters, settings).
 */
export function useModalRoom(open: boolean, anchorRef: RefObject<HTMLElement | null>, popRef: RefObject<HTMLElement | null>) {
  const room = useContext(ModalRoomContext);
  const key = useId();

  useEffect(() => {
    if (!room) return;
    if (!open) {
      room.reserve(key, 0);
      return;
    }
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    // Next frame: the popover is mounted and has its real height.
    const frame = requestAnimationFrame(() => {
      const anchor = anchorRef.current;
      const pop = popRef.current;
      const body = anchor?.closest<HTMLElement>("[data-modal-body]");
      if (!anchor || !pop || !body) return;
      const bodyTop = body.getBoundingClientRect().top - body.scrollTop;
      // Where the form's own fields end. The popover is absolutely positioned,
      // so it never counts towards its field's box.
      const contentEnd = Math.max(...Array.from(body.children).map((c) => c.getBoundingClientRect().bottom - bodyTop));
      const anchorBottom = anchor.getBoundingClientRect().bottom - bodyTop;
      // offsetTop/offsetHeight ignore the entrance animation's transform.
      const popBottom = anchorBottom + (pop.offsetTop - anchor.offsetHeight) + pop.offsetHeight;
      room.reserve(key, Math.max(0, Math.ceil(popBottom + GAP - (contentEnd + MODAL_BODY_PAD))));
      // Once the modal has grown, bring the whole list into view.
      scrollTimer = setTimeout(() => pop.scrollIntoView({ block: "nearest", behavior: "smooth" }), 300);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(scrollTimer);
      room.reserve(key, 0);
    };
  }, [open, room, key, anchorRef, popRef]);
}
