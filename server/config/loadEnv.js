// Side-effect module: must be the FIRST import of server.js.
//
// ES module imports are evaluated in order, before the importing file's body
// runs. Loading .env and validating here means a missing secret stops the
// process with one clear message, before any module that reads those values
// (Firebase Admin, JWT helpers, the AI client) is evaluated and before
// connectDB() / app.listen().
import dotenv from "dotenv";
import { assertEnv } from "./env.js";

dotenv.config();

try {
  assertEnv();
} catch (error) {
  console.error(`\n${error.message}\n\nSee server/.env.example for the full list of variables.\n`);
  process.exit(1);
}
