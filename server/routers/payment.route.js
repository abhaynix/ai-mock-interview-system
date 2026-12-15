import express from "express";
import {
  getPaymentPacks,
  createPaymentOrder,
  verifyPayment,
} from "../controllers/payment.controller.js";
import isAuth from "../middleware/isAuth.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";

const paymentRouter = express.Router();

paymentRouter.get("/packs", getPaymentPacks);
paymentRouter.post("/create-order", isAuth, sessionLimiter, createPaymentOrder);
paymentRouter.post("/verify", isAuth, sessionLimiter, verifyPayment);

export default paymentRouter;
