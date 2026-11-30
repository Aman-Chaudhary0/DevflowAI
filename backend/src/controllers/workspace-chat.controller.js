import { createWorkspaceMessageForUser, listWorkspaceMessagesForUser } from "../services/workspace-chat.service.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const listWorkspaceMessages = asyncHandler(async (req, res) => {
  const messages = await listWorkspaceMessagesForUser(req.user._id, req.params.workspaceId, req.query.limit);
  res.status(200).json(new ApiResponse(200, { messages }, "Workspace chat messages fetched"));
});

export const createWorkspaceMessage = asyncHandler(async (req, res) => {
  const message = await createWorkspaceMessageForUser(req.user._id, req.params.workspaceId, req.body.content);
  const workspaceId = String(req.params.workspaceId);
  const payload = { workspaceId, message };
  req.app.get("io")?.to(`workspace:${workspaceId}`).emit("team.message", payload);
  res.status(201).json(new ApiResponse(201, { message }, "Workspace message sent"));
});
