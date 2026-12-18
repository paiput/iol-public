import type { GestureRecognizer } from "@mediapipe/tasks-vision";
import { classify } from "./gestures";
import { createHandOverlay } from "./hand-overlay";

interface CameraOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  assets: URL;
  signal: AbortSignal;
  onFrame: (pose: ReturnType<typeof classify>, now: number, handCount: number) => void;
  onError: (message: string) => void;
}

export async function startCamera({ video, canvas, assets, signal, onFrame, onError }: CameraOptions) {
  if (!navigator.mediaDevices?.getUserMedia) {
    onError("La cámara necesita HTTPS o localhost y un navegador compatible.");
    return;
  }

  let stream: MediaStream | undefined;
  let recognizer: GestureRecognizer | undefined;
  let overlay: ReturnType<typeof createHandOverlay>;
  let animationFrame = 0;
  let lastTime = -1;
  let lastFrame = 0;

  function stop() {
    cancelAnimationFrame(animationFrame);
    stream?.getTracks().forEach((track) => track.stop());
    if (video.srcObject === stream) video.srcObject = null;
    overlay?.close();
    overlay = undefined;
    recognizer?.close();
    recognizer = undefined;
  }

  function detect(now: number) {
    if (signal.aborted || !recognizer) return;
    if (now - lastFrame >= 65 && video.currentTime !== lastTime && video.readyState >= 2) {
      lastTime = video.currentTime;
      lastFrame = now;
      try {
        const result = recognizer.recognizeForVideo(video, now);
        overlay?.draw(video, result.landmarks);
        onFrame(classify(result), now, result.landmarks.length);
      } catch {
        onError("No pudimos detectar los gestos. Probá de nuevo.");
        return;
      }
    }
    if (!signal.aborted) animationFrame = requestAnimationFrame(detect);
  }

  signal.addEventListener("abort", stop, { once: true });
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    if (signal.aborted) return stop();
    stream.getVideoTracks()[0].addEventListener("ended", () => onError("Se desconectó la cámara."), { signal });
    video.srcObject = stream;
    await video.play();
    const vision = await import("@mediapipe/tasks-vision");
    if (signal.aborted) return;
    const files = await vision.FilesetResolver.forVisionTasks(assets.href.replace(/\/$/, ""));
    if (signal.aborted) return;
    recognizer = await vision.GestureRecognizer.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL("gesture_recognizer.task", assets).href },
      runningMode: "VIDEO",
      numHands: 2,
    });
    if (signal.aborted) return stop();
    overlay = createHandOverlay(canvas, vision);
    animationFrame = requestAnimationFrame(detect);
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      onError("Habilitá el permiso de cámara en el navegador para usar gestos.");
    } else {
      onError(stream ? "No pudimos iniciar el detector de gestos." : "No pudimos acceder a la cámara.");
    }
  }
}
