const minimumOpenEyeRatio = 0.12;
const blinkEyeRatioThreshold = 0.78;

export type BlinkState = {
  openEyeRatio: number | null;
  eyesClosed: boolean;
};

export function advanceBlinkState(state: BlinkState, eyes: [number, number]) {
  const averageEyeRatio = (eyes[0] + eyes[1]) / 2;
  let openEyeRatio = state.openEyeRatio;
  let eyesClosed = state.eyesClosed;
  let blinkDetected = false;

  if (eyesClosed) {
    if (
      openEyeRatio !== null &&
      eyes.every((ratio) => ratio > openEyeRatio * blinkEyeRatioThreshold)
    ) {
      eyesClosed = false;
      blinkDetected = true;
    }
  } else {
    if (averageEyeRatio >= minimumOpenEyeRatio) {
      openEyeRatio = Math.max(openEyeRatio ?? 0, averageEyeRatio);
    }
    if (
      openEyeRatio !== null &&
      eyes.every((ratio) => ratio < openEyeRatio * blinkEyeRatioThreshold)
    ) {
      eyesClosed = true;
    }
  }

  return {
    state: { openEyeRatio, eyesClosed },
    blinkDetected,
  };
}
