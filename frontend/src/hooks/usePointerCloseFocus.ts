import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

type CloseFocusHandlers = {
  onPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerDownOutside?: (event: CustomEvent<{ originalEvent: globalThis.PointerEvent }>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Radix returns focus to the trigger when a menu or popover closes, and Chrome often
 * paints that as keyboard focus even after a click. When the close came from the pointer,
 * re-focus the trigger without the ring; keyboard closes keep it.
 */
export function usePointerCloseFocus({
  onPointerDown,
  onPointerDownOutside,
  onKeyDown,
  onCloseAutoFocus,
}: CloseFocusHandlers): Required<CloseFocusHandlers> {
  const closedByPointer = useRef(false);

  return {
    onPointerDown: (event) => {
      closedByPointer.current = true;
      onPointerDown?.(event);
    },
    onPointerDownOutside: (event) => {
      closedByPointer.current = true;
      onPointerDownOutside?.(event);
    },
    onKeyDown: (event) => {
      closedByPointer.current = false;
      onKeyDown?.(event);
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      if (!closedByPointer.current || event.defaultPrevented) return;
      // Radix moves focus synchronously after this handler; fix it up before the next paint.
      queueMicrotask(() => {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement) || !focused.matches(":focus-visible")) return;
        focused.blur();
        // shortcut: focusVisible is missing from TS's DOM lib; browsers without it keep the ring.
        focused.focus({ focusVisible: false } as FocusOptions & { focusVisible: boolean });
      });
    },
  };
}
