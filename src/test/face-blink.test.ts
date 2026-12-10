import { describe, expect, it } from "vitest";
import { advanceBlinkState, type BlinkState } from "../lib/face-blink";

describe("face enrollment blink detection", () => {
  it("detects open, closed, and reopened eyes as one blink", () => {
    const open = advanceBlinkState({ openEyeRatio: null, eyesClosed: false }, [0.3, 0.3]);
    expect(open.state.openEyeRatio).toBe(0.3);
    expect(open.blinkDetected).toBe(false);

    const closed = advanceBlinkState(open.state, [0.2, 0.2]);
    expect(closed.state.eyesClosed).toBe(true);

    const reopened = advanceBlinkState(closed.state, [0.3, 0.3]);
    expect(reopened.blinkDetected).toBe(true);
    expect(reopened.state.eyesClosed).toBe(false);
  });

  it("does not calibrate a closed-eye frame as the open-eye baseline", () => {
    const state: BlinkState = { openEyeRatio: null, eyesClosed: false };
    const update = advanceBlinkState(state, [0.05, 0.05]);

    expect(update.state.openEyeRatio).toBeNull();
    expect(update.state.eyesClosed).toBe(false);
    expect(update.blinkDetected).toBe(false);
  });

  it("requires both eyes to close and reopen", () => {
    const state: BlinkState = { openEyeRatio: 0.3, eyesClosed: false };
    const wink = advanceBlinkState(state, [0.1, 0.3]);

    expect(wink.state.eyesClosed).toBe(false);
    expect(wink.blinkDetected).toBe(false);
  });
});
