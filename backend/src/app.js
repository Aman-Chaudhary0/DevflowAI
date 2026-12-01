import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import passport from "passport";
import { configurePassport } from "./config/passport.js";
import { getRedisHealth } from "./config/redis.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import authRoutes from "./routes/auth.routes.js";
import contactRoutes from "./routes/contact.routes.js";
import feedbackRoutes from "./routes/feedback.routes.js";
import projectRoutes, { dashboardRouter } from "./routes/project.routes.js";
import fileRoutes from "./routes/files.routes.js";
import taskRoutes from "./routes/task.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import invitationRoutes from "./routes/invitation.routes.js";
import githubRoutes from "./routes/github.routes.js";
import aiChatRoutes from "./routes/ai-chat.routes.js";
import aiToolsRoutes from "./routes/ai-tools.routes.js";
import aiHistoryRoutes from "./routes/ai-history.routes.js";
import editorRoutes from "./routes/editor.routes.js";
import snippetRoutes from "./routes/snippet.routes.js";
import playgroundRoutes from "./routes/playground.routes.js";
import workflowRoutes from "./routes/workflow.routes.js";
import deploymentRoutes from "./routes/deployment.routes.js";
import domainRoutes from "./routes/domain.routes.js";
import apiKeyRoutes from "./routes/api-key.routes.js";
import integrationRoutes from "./routes/integration.routes.js";
import billingRoutes from "./routes/billing.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import workspaceChatRoutes from "./routes/workspace-chat.routes.js";
import { ApiResponse } from "./utils/ApiResponse.js";

export const app = express();

const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

configurePassport(passport);

app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: frontendUrl,
    credentials: true
  })
);
app.use(compression());
app.use(express.json({
  limit: "1mb",
  verify: (req, _res, buffer) => {
    if (req.originalUrl === "/api/billing/webhook") req.rawBody = Buffer.from(buffer);
  }
}));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser());
app.use(passport.initialize());

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
} else {
  app.use(morgan("combined"));
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many contact messages. Please try again later." }
});

app.get("/health", (_req, res) => {
  const redis = getRedisHealth();
  res.status(200).json(new ApiResponse(200, {
    status: "ok",
    redis,
    queue: { available: redis.status === "connected" }
  }, "Backend is healthy"));
});

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/contact", contactLimiter, contactRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/invitations", invitationRoutes);
app.use("/api/github", githubRoutes);
app.use("/api/ai", aiChatRoutes);
app.use("/api/ai", aiHistoryRoutes);
app.use("/api/ai/tools", aiToolsRoutes);
app.use("/api/editor", editorRoutes);
app.use("/api/snippets", snippetRoutes);
app.use("/api/playgrounds", playgroundRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/workflows", workflowRoutes);
app.use("/api/deployments", deploymentRoutes);
app.use("/api/domains", domainRoutes);
app.use("/api/api-keys", apiKeyRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/team-chat", workspaceChatRoutes);
app.use(notFoundHandler);
app.use(errorHandler);
