import { afterEach, expect, it, vi } from "vitest";
import { startCamera } from "./camera";

afterEach(() => vi.unstubAllGlobals());

it("stops a late camera grant when the dialog closed during the permission prompt", async () => {
  const stop = vi.fn();
  const play = vi.fn();
  const onError = vi.fn();
  const controller = new AbortController();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("document", { createElement: () => ({ play, srcObject: null }) });

  const opening = startCamera({
    assets: new URL("https://localhost/vision/"),
    video: document.createElement("video"),
    canvas: document.createElement("canvas"),
    signal: controller.signal,
    onFrame: vi.fn(),
    onError,
  });
  controller.abort();
  await opening;

  expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  expect(stop).toHaveBeenCalledOnce();
  expect(play).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
