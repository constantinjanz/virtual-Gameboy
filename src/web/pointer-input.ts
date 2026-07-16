import { JOYPAD_BUTTON } from "../core/joypad";
import type { JoypadButton } from "../core/joypad";

export type PointerBindings = Readonly<Record<string, JoypadButton>>;

/** Maps the `data-button` value of an on-screen control to its joypad bit. */
export const DEFAULT_POINTER_BINDINGS: PointerBindings = {
  up: JOYPAD_BUTTON.UP,
  down: JOYPAD_BUTTON.DOWN,
  left: JOYPAD_BUTTON.LEFT,
  right: JOYPAD_BUTTON.RIGHT,
  a: JOYPAD_BUTTON.A,
  b: JOYPAD_BUTTON.B,
  start: JOYPAD_BUTTON.START,
  select: JOYPAD_BUTTON.SELECT,
};

export interface PointerInput {
  readonly state: number;
  releaseAll(): void;
  dispose(): void;
}

/**
 * Wires every `[data-button]` element under `root` to the joypad.
 *
 * Presses are captured to the originating element so that sliding a thumb off a
 * control still releases it, and so a second pointer cannot steal a held
 * button. The press class is applied synchronously in the pointerdown handler,
 * which keeps the visual press within the same frame as the input.
 */
export function attachPointerInput(
  root: ParentNode,
  onStateChange: (pressedButtons: number) => void,
  bindings: PointerBindings = DEFAULT_POINTER_BINDINGS,
): PointerInput {
  const controls = [...root.querySelectorAll<HTMLElement>("[data-button]")];
  const heldPointers = new Map<HTMLElement, number>();
  const disposers: Array<() => void> = [];
  let state = 0;
  let disposed = false;

  const emitState = (): void => {
    let nextState = 0;
    for (const control of heldPointers.keys()) {
      nextState |= bindings[control.dataset.button ?? ""] ?? 0;
    }
    if (nextState === state) {
      return;
    }
    state = nextState;
    onStateChange(state);
  };

  const press = (control: HTMLElement, pointerId: number): void => {
    if (heldPointers.has(control)) {
      return;
    }
    heldPointers.set(control, pointerId);
    control.dataset.pressed = "true";
    emitState();
  };

  const release = (control: HTMLElement): void => {
    if (!heldPointers.delete(control)) {
      return;
    }
    control.dataset.pressed = "false";
    emitState();
  };

  const releaseAll = (): void => {
    if (heldPointers.size === 0) {
      return;
    }
    for (const control of [...heldPointers.keys()]) {
      heldPointers.delete(control);
      control.dataset.pressed = "false";
    }
    emitState();
  };

  for (const control of controls) {
    if (bindings[control.dataset.button ?? ""] === undefined) {
      continue;
    }
    control.dataset.pressed = "false";

    const onPointerDown = (event: PointerEvent): void => {
      // Suppresses focus, text selection, and synthesized mouse events so a
      // press cannot double-fire or leave a lingering focus ring on touch.
      event.preventDefault();
      // Register the press before capturing. setPointerCapture throws for a
      // pointer the browser does not consider active, and capture is only an
      // enhancement — it keeps a thumb that slides off the control held. A
      // refusal must never cost us the press itself, which would silently break
      // holding one button while pressing another.
      press(control, event.pointerId);
      try {
        control.setPointerCapture(event.pointerId);
      } catch {
        // Pointer already gone, or capture unsupported; the press still stands
        // and pointerup/pointercancel will still release it.
      }
    };

    const onPointerEnd = (event: PointerEvent): void => {
      if (heldPointers.get(control) !== event.pointerId) {
        return;
      }
      release(control);
    };

    const onContextMenu = (event: Event): void => {
      event.preventDefault();
    };

    control.addEventListener("pointerdown", onPointerDown);
    control.addEventListener("pointerup", onPointerEnd);
    control.addEventListener("pointercancel", onPointerEnd);
    control.addEventListener("lostpointercapture", onPointerEnd);
    control.addEventListener("contextmenu", onContextMenu);
    disposers.push(() => {
      control.removeEventListener("pointerdown", onPointerDown);
      control.removeEventListener("pointerup", onPointerEnd);
      control.removeEventListener("pointercancel", onPointerEnd);
      control.removeEventListener("lostpointercapture", onPointerEnd);
      control.removeEventListener("contextmenu", onContextMenu);
    });
  }

  const onWindowBlur = (): void => {
    releaseAll();
  };
  const onVisibilityChange = (): void => {
    if (document.visibilityState === "hidden") {
      releaseAll();
    }
  };
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    releaseAll();
    for (const disposeControl of disposers) {
      disposeControl();
    }
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };

  return {
    get state(): number {
      return state;
    },
    releaseAll,
    dispose,
  };
}
