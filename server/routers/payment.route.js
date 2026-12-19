import express from "express";
import {
  getPaymentPacks,
  getPaymentHistory,
  createPaymentOrder,
  verifyPayment,
  recordPaymentEvent,
} from "../controllers/payment.controller.js";
import isAuth from "../middleware/isAuth.js";
import { sessionLimiter, readLimiter } from "../middleware/rateLimiter.js";

const paymentRouter = express.Router();

paymentRouter.get("/packs", readLimiter, getPaymentPacks);
paymentRouter.get("/history", readLimiter, isAuth, getPaymentHistory);
paymentRouter.post("/create-order", sessionLimiter, isAuth, createPaymentOrder);
paymentRouter.post("/verify", sessionLimiter, isAuth, verifyPayment);
paymentRouter.post("/event", sessionLimiter, isAuth, recordPaymentEvent);

export default paymentRouter;
