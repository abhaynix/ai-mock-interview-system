import express from "express";
import isAuth from "../middleware/isAuth.js";
import isAdmin from "../middleware/isAdmin.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";
import {
  getAdminOverview,
  getAdminUsers,
  updateAdminUser,
  adjustUserCredits,
  getAdminAuditLogs,
} from "../controllers/admin.controller.js";

const adminRouter = express.Router();

adminRouter.use(sessionLimiter, isAuth, isAdmin);

adminRouter.get("/overview", getAdminOverview);
adminRouter.get("/users", getAdminUsers);
adminRouter.patch("/users/:id", updateAdminUser);
adminRouter.post("/users/:id/credits", adjustUserCredits);
adminRouter.get("/audit-logs", getAdminAuditLogs);

export default adminRouter;
