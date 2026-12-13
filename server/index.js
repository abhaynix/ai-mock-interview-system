// Vercel Express service entrypoint (referenced by vercel.json services.server.entrypoint).
// Exports an Express app instance directly instead of calling app.listen().
import "./config/loadEnv.js";
import { connectDB } from "./config/prisma.js";
import { createApp } from "./app.js";

let dbInitPromise = null;

function ensureDb() {
  if (!dbInitPromise) {
    dbInitPromise = connectDB().catch((error) => {
      dbInitPromise = null;
      throw error;
    });
  }
  return dbInitPromise;
}

const app = createApp({ ensureDb });

export default app;
