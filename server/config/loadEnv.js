// Side-effect module: must be the FIRST import of server.js.
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { assertEnv } from "./env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(serverDir, "..");

for (const envPath of [
  path.join(serverDir, ".env"),
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
]) {
  dotenv.config({ path: envPath });
}

try {
  assertEnv();
} catch (error) {
  console.error(`\n${error.message}\n\nSee server/.env.example for the full list of variables.\n`);
  process.exit(1);
}
