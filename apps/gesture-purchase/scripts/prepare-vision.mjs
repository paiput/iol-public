import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const directory = new URL("../public/vision/", import.meta.url);
const model = new URL("gesture_recognizer.task", directory);
const checksum = "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482";
const isValid = (data) => createHash("sha256").update(data).digest("hex") === checksum;

await mkdir(directory, { recursive: true });
await copyFile(new URL(import.meta.resolve("@fontsource/barlow/LICENSE")), new URL("../barlow-license.txt", directory));
for (const variant of ["internal", "nosimd_internal"]) {
  for (const extension of ["js", "wasm"]) {
    const name = `vision_wasm_${variant}.${extension}`;
    await copyFile(new URL(import.meta.resolve(`@mediapipe/tasks-vision/${name}`)), new URL(name, directory));
  }
}

if (!(await readFile(model).then(isValid, () => false))) {
  const response = await fetch(
    "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
  );
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (!isValid(data)) throw new Error("Unexpected gesture model checksum");
  await writeFile(model, data);
}
