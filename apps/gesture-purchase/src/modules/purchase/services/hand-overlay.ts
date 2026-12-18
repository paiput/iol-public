import type { GestureRecognizerResult } from "@mediapipe/tasks-vision";

export function createHandOverlay(
  canvas: HTMLCanvasElement,
  { DrawingUtils, GestureRecognizer }: typeof import("@mediapipe/tasks-vision"),
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const drawing = new DrawingUtils(context);
  const styles = getComputedStyle(canvas);
  const accent = styles.getPropertyValue("--accent").trim();
  const outline = styles.getPropertyValue("--text").trim();
  const surface = styles.getPropertyValue("--surface").trim();

  function draw(video: HTMLVideoElement, hands: GestureRecognizerResult["landmarks"]) {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    context?.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width, canvas.height) / 480;
    for (const hand of hands) {
      drawing.drawConnectors(hand, GestureRecognizer.HAND_CONNECTIONS, { color: accent, lineWidth: 3 * scale });
      drawing.drawLandmarks(hand, {
        color: outline, lineWidth: 2 * scale,
        fillColor: ({ index }) => index === 4 ? accent : surface,
        radius: ({ index }) => (index === 4 ? 7 : 4) * scale,
      });
    }
  }

  function close() {
    context?.clearRect(0, 0, canvas.width, canvas.height);
    drawing.close();
  }

  return { draw, close };
}
