import mongoose from "mongoose";
import Workspace from "../models/Workspace.js";
import WorkspaceMember from "../models/WorkspaceMember.js";
import WorkspaceMessage from "../models/WorkspaceMessage.js";
import { ApiError } from "../utils/ApiError.js";

async function assertWorkspaceMembership(userId, workspaceId) {
  if (!mongoose.isValidObjectId(workspaceId)) throw new ApiError(400, "Invalid workspace id");
  const workspace = await Workspace.findById(workspaceId).select("_id owner").lean();
  if (!workspace) throw new ApiError(404, "Workspace not found");
  if (String(workspace.owner) !== String(userId)) {
    const member = await WorkspaceMember.exists({ workspace: workspaceId, user: userId, status: "active" });
    if (!member) throw new ApiError(403, "You do not have access to this workspace chat");
  }
  return workspace;
}

export async function listWorkspaceMessagesForUser(userId, workspaceId, limit = 100) {
  await assertWorkspaceMembership(userId, workspaceId);
  const messages = await WorkspaceMessage.find({ workspace: workspaceId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate("sender", "_id name avatar")
    .lean();
  return messages.reverse();
}

export async function createWorkspaceMessageForUser(userId, workspaceId, content) {
  await assertWorkspaceMembership(userId, workspaceId);
  const message = await WorkspaceMessage.create({ workspace: workspaceId, sender: userId, content: String(content).trim() });
  return await WorkspaceMessage.findById(message._id).populate("sender", "_id name avatar").lean();
}
