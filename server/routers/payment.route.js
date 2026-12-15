import express from "express";
import {
  getPaymentPacks,
  createPaymentOrder,
  verifyPayment,
} from "../controllers/payment.controller.js";
import isAuth from "../middleware/isAuth.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";

const paymentRouter = express.Router();

paymentRouter.get("/packs", sessionLimiter, getPaymentPacks);
paymentRouter.post("/create-order", sessionLimiter, isAuth, createPaymentOrder);
paymentRouter.post("/verify", sessionLimiter, isAuth, verifyPayment);

export default paymentRouter;
