import { z } from "zod";

const objectId = z.string().trim().regex(/^[a-fA-F0-9]{24}$/, "Invalid workspace id");

export const workspaceChatParamsSchema = z.object({
  params: z.object({ workspaceId: objectId })
});

export const listWorkspaceMessagesSchema = z.object({
  params: z.object({ workspaceId: objectId }),
  query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(100) })
});

export const createWorkspaceMessageSchema = z.object({
  params: z.object({ workspaceId: objectId }),
  body: z.object({ content: z.string().trim().min(1).max(4000) }).strict()
});
