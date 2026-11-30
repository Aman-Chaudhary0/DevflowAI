import mongoose from "mongoose";

const workspaceMessageSchema = new mongoose.Schema({
  workspace: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  content: { type: String, required: true, trim: true, maxlength: 4000 }
}, { timestamps: true });

workspaceMessageSchema.index({ workspace: 1, createdAt: -1 });

export default mongoose.models.WorkspaceMessage || mongoose.model("WorkspaceMessage", workspaceMessageSchema);
