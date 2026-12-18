import { login } from "./modules/official/index.js";
try {
  await login();
  console.error("Official IOL authorization saved.");
} catch (error) {
  console.error("IOL authorization failed.", error instanceof Error ? error.name : "Unknown error");
  process.exitCode = 1;
}
