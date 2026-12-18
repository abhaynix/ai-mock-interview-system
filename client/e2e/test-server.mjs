import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Run in test mode against the built client/dist and seeded in-memory Prisma store
process.env.NODE_ENV = "test";
process.env.PORT = process.env.E2E_PORT || "4173";
process.env.CLIENT_URL = `http://127.0.0.1:${process.env.PORT}`;
process.env.JWT_SECRET = process.env.JWT_SECRET || "e2e-test-jwt-secret-change-not-needed";
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
delete process.env.FIREBASE_PROJECT_ID;
delete process.env.FIREBASE_CLIENT_EMAIL;
delete process.env.FIREBASE_PRIVATE_KEY;

const serverRoot = path.resolve(__dirname, "../../server");
const { connectDB } = await import(path.join(serverRoot, "config/prisma.js"));
const { createApp } = await import(path.join(serverRoot, "app.js"));

await connectDB();
const app = createApp();
const port = Number(process.env.PORT);

app.listen(port, "127.0.0.1", () => {
  console.log(`E2E test server listening on http://127.0.0.1:${port}`);
});
