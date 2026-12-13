import mongoose from "mongoose";
import dotenv from "dotenv";
import logger from "./logger.js";

dotenv.config();

let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  // Mongoose reconnects on its own; these make the outage visible in the logs
  // (and /api/health reports 503 for as long as it lasts).
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  mongoose.connection.on("error", (error) => logger.error({ err: error }, "MongoDB connection error"));
};

const connectDB = async () => {
  attachConnectionListeners();

  try {
    await mongoose.connect(process.env.MONGODB_URL, {
      maxPoolSize: 20,
      // Fail within seconds (not Mongoose's 30s default) when the DB is
      // unreachable, so a bad MONGODB_URL surfaces at boot
      serverSelectionTimeoutMS: Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS) || 5000,
    });
    logger.info("MongoDB connected");
  } catch (error) {
    logger.error({ err: error }, "MongoDB connection failed");
    throw error;
  }
};

export default connectDB;
