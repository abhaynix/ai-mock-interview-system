import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(serverDir, "..");

// Load server/.env first, then fall back to root .env.local (written by `neon deploy` / `neon env pull`)
// and root .env. dotenv never overrides already-defined process.env variables.
for (const envPath of [
  path.join(serverDir, ".env"),
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
]) {
  dotenv.config({ path: envPath });
}
