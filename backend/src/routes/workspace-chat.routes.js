import { Router } from "express";
import { createWorkspaceMessage, listWorkspaceMessages } from "../controllers/workspace-chat.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { createWorkspaceMessageSchema, listWorkspaceMessagesSchema } from "../validators/workspaceChat.validator.js";

const router = Router();
router.use(requireAuth);
router.get("/:workspaceId/messages", validate(listWorkspaceMessagesSchema), listWorkspaceMessages);
router.post("/:workspaceId/messages", validate(createWorkspaceMessageSchema), createWorkspaceMessage);

export default router;
