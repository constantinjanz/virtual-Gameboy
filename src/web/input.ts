import { JOYPAD_BUTTON } from "../core/joypad";
import type { JoypadButton } from "../core/joypad";

export type KeyboardBindings = Readonly<Record<string, JoypadButton>>;

export const DEFAULT_KEYBOARD_BINDINGS: KeyboardBindings = {
  ArrowRight: JOYPAD_BUTTON.RIGHT,
  ArrowLeft: JOYPAD_BUTTON.LEFT,
  ArrowUp: JOYPAD_BUTTON.UP,
  ArrowDown: JOYPAD_BUTTON.DOWN,
  KeyZ: JOYPAD_BUTTON.B,
  KeyX: JOYPAD_BUTTON.A,
  Enter: JOYPAD_BUTTON.START,
  ShiftLeft: JOYPAD_BUTTON.SELECT,
  ShiftRight: JOYPAD_BUTTON.SELECT,
};

export interface KeyboardInput {
  readonly state: number;
  releaseAll(): void;
  dispose(): void;
}

export function attachKeyboardInput(
  target: Window,
  onStateChange: (pressedButtons: number) => void,
  bindings: KeyboardBindings = DEFAULT_KEYBOARD_BINDINGS,
): KeyboardInput {
  const pressedCodes = new Set<string>();
  let state = 0;
  let disposed = false;

  const emitState = (): void => {
    let nextState = 0;
    for (const code of pressedCodes) {
      nextState |= bindings[code] ?? 0;
    }
    if (nextState === state) {
      return;
    }
    state = nextState;
    onStateChange(state);
  };

  const releaseAll = (): void => {
    if (pressedCodes.size === 0) {
      return;
    }
    pressedCodes.clear();
    emitState();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (bindings[event.code] === undefined) {
      return;
    }
    if (pressedCodes.has(event.code)) {
      event.preventDefault();
      return;
    }
    if (event.repeat) {
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || isInteractiveControl(event.target)) {
      return;
    }
    event.preventDefault();
    pressedCodes.add(event.code);
    emitState();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (!pressedCodes.delete(event.code)) {
      return;
    }
    event.preventDefault();
    emitState();
  };

  const onVisibilityChange = (): void => {
    if (target.document.visibilityState === "hidden") {
      releaseAll();
    }
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    releaseAll();
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("keyup", onKeyUp);
    target.removeEventListener("blur", releaseAll);
    target.document.removeEventListener("visibilitychange", onVisibilityChange);
  };

  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", releaseAll);
  target.document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    get state(): number {
      return state;
    },
    releaseAll,
    dispose,
  };
}

function isInteractiveControl(eventTarget: EventTarget | null): boolean {
  if (!isElement(eventTarget)) {
    return false;
  }

  const tagName = eventTarget.tagName.toLowerCase();
  if (tagName === "input") {
    return true;
  }
  return (
    tagName === "textarea" ||
    tagName === "select" ||
    (eventTarget as HTMLElement).isContentEditable
  );
}

function isElement(eventTarget: EventTarget | null): eventTarget is Element {
  return eventTarget !== null && "nodeType" in eventTarget && eventTarget.nodeType === 1;
}
