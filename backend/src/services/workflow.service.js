import mongoose from "mongoose";
import { createHash } from "node:crypto";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";
import Workspace from "../models/Workspace.js";
import WorkspaceMember from "../models/WorkspaceMember.js";
import Project from "../models/Project.js";
import ProjectMember from "../models/ProjectMember.js";
import Notification from "../models/Notification.js";
import Activity from "../models/Activity.js";
import { ApiError } from "../utils/ApiError.js";
import { isAllowedActionType, isAllowedConditionField, isValidTriggerType, isValidWorkflowEvent } from "../config/workflow-registry.js";
import { addWorkflowJob } from "../queues/workflow.queue.js";
import { validateWorkflowGraph } from "./workflow-execution.service.js";

function assertGraphValidForExecution(workflow) {
  if (!workflow.graph?.nodes?.length) return;
  const validation = validateWorkflowGraph(workflow.graph);
  if (!validation.valid) throw new ApiError(400, "Workflow graph is invalid", validation.errors);
}

function stableValue(value) {
  if (value instanceof Date) return value.toISOString();
  if (value?._bsontype === "ObjectId") return value.toString();
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function getWorkflowDefinitionHash(workflow) {
  const definition = workflow.graph?.nodes?.length
    ? { graph: workflow.graph, executionSettings: workflow.executionSettings || {} }
    : { trigger: workflow.trigger, conditions: workflow.conditions || [], actions: workflow.actions || [], executionSettings: workflow.executionSettings || {} };
  return createHash("sha256").update(JSON.stringify(stableValue(definition))).digest("hex");
}

const AUTOMATIC_WORKFLOW_EVENTS = new Set([
  "project.created",
  "project.updated",
  "task.created",
  "task.status_changed",
  "task.assigned"
]);

function isObjectId(value) {
  return mongoose.isValidObjectId(value);
}

export async function dispatchWorkflowEvent({ event, entityId, workspaceId, projectId, actorId, occurredAt, data = {} }) {
  if (!AUTOMATIC_WORKFLOW_EVENTS.has(event) || !isObjectId(entityId) || !isObjectId(workspaceId) || !isObjectId(projectId)) {
    return { queued: 0, skipped: true };
  }

  const safeData = {};
  for (const key of ["title", "description", "status", "previousStatus", "priority", "assigneeId", "previousAssignee", "projectName", "projectSlug"]) {
    const value = data[key];
    if (["string", "number", "boolean"].includes(typeof value) || value === null) safeData[key] = value;
  }
  const occurred = occurredAt instanceof Date ? occurredAt : new Date(occurredAt || Date.now());
  if (Number.isNaN(occurred.getTime())) return { queued: 0, skipped: true };

  const payload = {
    event,
    type: event.startsWith("task.") ? "task" : "project",
    entityId: String(entityId),
    ...(event.startsWith("task.") ? { taskId: String(entityId) } : { projectId: String(entityId) }),
    workspaceId: String(workspaceId),
    projectId: String(projectId),
    occurredAt: occurred.toISOString(),
    ...safeData
  };
  const eventKey = createHash("sha256").update(`${event}:${entityId}:${occurred.toISOString()}:${JSON.stringify(stableValue(safeData))}`).digest("hex");
  let candidates;
  try {
    candidates = await Workflow.find({
      workspace: workspaceId,
      status: "active",
      "trigger.type": "internal",
      "trigger.event": event,
      "trigger.enabled": true,
      $or: [{ project: null }, { project: projectId }]
    }).select("_id workspace project createdBy trigger executionSettings graph conditions actions status").lean();
  } catch (error) {
    console.error(`[workflow] failed to look up workflows for ${event}: ${error.message || error}`);
    return { queued: 0, skipped: false, error: true };
  }

  let queued = 0;
  for (const workflow of candidates) {
    try {
      assertGraphValidForExecution(workflow);
      const scopedEventKey = createHash("sha256").update(`${workflow._id}:${eventKey}`).digest("hex");
      const run = await WorkflowRun.create({
        workflow: workflow._id,
        workspace: workflow.workspace,
        project: workflow.project || projectId,
        triggeredBy: isObjectId(actorId) ? actorId : workflow.createdBy,
        triggerType: "internal",
        triggerPayload: payload,
        status: "pending",
        startedAt: occurred,
        idempotencyKey: `event:${scopedEventKey}`,
        eventKey: scopedEventKey,
        workflowDefinitionHash: getWorkflowDefinitionHash(workflow)
      });

      try {
        await addWorkflowJob(run._id, {
          workflowId: workflow._id,
          workspaceId: workflow.workspace,
          userId: run.triggeredBy,
          runId: run._id,
          payload,
          triggerType: "internal"
        });
        queued += 1;
      } catch (error) {
        const completedAt = new Date();
        await WorkflowRun.updateOne({ _id: run._id, status: "pending" }, {
          $set: { status: "failed", completedAt, duration: Math.max(0, completedAt - occurred), error: `Workflow queue unavailable: ${error.message || "queue error"}` }
        });
        await Workflow.findByIdAndUpdate(workflow._id, { $set: { lastRunAt: completedAt }, $inc: { totalRuns: 1, failedRuns: 1 } });
      }
    } catch (error) {
      if (error?.code !== 11000) {
        console.error(`[workflow] failed to dispatch ${event} for workflow ${workflow._id}: ${error.message || error}`);
      }
    }
  }

  return { queued, skipped: false };
}

function normalizeQueryValue(value, fallback = undefined) {
  if (value === undefined || value === null || value === "") return fallback;
  return value;
}

export async function getAccessibleWorkspaceIdsForUser(userId) {
  const ownedWorkspaces = await Workspace.find({ owner: userId }, { _id: 1 }).lean();
  const workspaceMemberships = await WorkspaceMember.find({ user: userId, status: "active" }, { workspace: 1 }).lean();
  const ids = [...ownedWorkspaces, ...workspaceMemberships].map((row) => row._id || row.workspace).filter(Boolean);
  return [...new Set(ids.map((id) => id.toString()))].map((id) => new mongoose.Types.ObjectId(id));
}

export async function getWorkspaceRoleForUser(userId, workspaceId) {
  const workspace = await Workspace.findById(workspaceId).lean();
  if (!workspace) return null;
  if (String(workspace.owner) === String(userId)) return "owner";
  const membership = await WorkspaceMember.findOne({ workspace: workspaceId, user: userId, status: "active" }).lean();
  return membership?.role || null;
}

export async function assertWorkspaceAccess(userId, workspaceId) {
  if (!mongoose.isValidObjectId(workspaceId)) {
    throw new ApiError(400, "Invalid workspace id");
  }

  const workspace = await Workspace.findById(workspaceId).lean();
  if (!workspace) {
    throw new ApiError(404, "Workspace not found");
  }

  const role = await getWorkspaceRoleForUser(userId, workspaceId);
  if (!role) {
    throw new ApiError(403, "You do not have access to this workspace");
  }

  return { workspace, role };
}

export async function getProjectAccessForUser(userId, projectId) {
  if (!mongoose.isValidObjectId(projectId)) {
    throw new ApiError(400, "Invalid project id");
  }

  const project = await Project.findById(projectId).lean();
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const workspaceRole = await getWorkspaceRoleForUser(userId, project.workspace);
  if (!workspaceRole) {
    throw new ApiError(403, "You do not have access to this project");
  }

  const projectMember = await ProjectMember.findOne({ project: projectId, user: userId }).lean();
  const isOwner = String(project.owner) === String(userId);

  return { project, workspaceRole, projectRole: projectMember?.role || (isOwner ? "owner" : null) };
}

function toWorkflowResponse(document) {
  if (!document) return null;
  const workflow = document.toObject ? document.toObject() : { ...document };

  if (workflow.workspace && typeof workflow.workspace === "object") {
    workflow.workspace = {
      _id: workflow.workspace._id,
      name: workflow.workspace.name,
      slug: workflow.workspace.slug || ""
    };
  }

  if (workflow.project && typeof workflow.project === "object") {
    workflow.project = {
      _id: workflow.project._id,
      name: workflow.project.name,
      slug: workflow.project.slug || ""
    };
  }

  if (workflow.createdBy && typeof workflow.createdBy === "object") {
    workflow.createdBy = {
      _id: workflow.createdBy._id,
      name: workflow.createdBy.name,
      avatar: workflow.createdBy.avatar || ""
    };
  }

  if (workflow.updatedBy && typeof workflow.updatedBy === "object") {
    workflow.updatedBy = {
      _id: workflow.updatedBy._id,
      name: workflow.updatedBy.name,
      avatar: workflow.updatedBy.avatar || ""
    };
  }

  return workflow;
}

export function validateWorkflowDefinition(workflow) {
  if (!workflow) throw new ApiError(404, "Workflow not found");

  if (!workflow.name || String(workflow.name).trim().length < 2) {
    throw new ApiError(400, "Workflow name is required");
  }

  if (!workflow.trigger || !workflow.trigger.event) {
    throw new ApiError(400, "Workflow trigger is required");
  }

  if (!isValidTriggerType(workflow.trigger.type)) {
    throw new ApiError(400, "Unsupported workflow trigger type");
  }

  if (!isValidWorkflowEvent(workflow.trigger.type, workflow.trigger.event)) {
    throw new ApiError(400, "Trigger event is not valid for this trigger type");
  }

  const conditionErrors = (workflow.conditions || []).map((condition, index) => {
    if (!condition || !isAllowedConditionField(condition.field)) {
      return `Condition ${index + 1} has an unsupported field`;
    }
    if (!condition.operator) {
      return `Condition ${index + 1} is missing an operator`;
    }
    return null;
  }).filter(Boolean);

  if (conditionErrors.length > 0) {
    throw new ApiError(400, conditionErrors[0]);
  }

  const actionErrors = (workflow.actions || []).map((action, index) => {
    if (!action || !action.name) return `Action ${index + 1} is missing a name`;
    if (!isAllowedActionType(action.type)) return `Action ${index + 1} uses an unsupported action type`;
    return null;
  }).filter(Boolean);

  if (actionErrors.length > 0) {
    throw new ApiError(400, actionErrors[0]);
  }
}

async function assertWorkflowPermission(userId, workflow, action = "view") {
  if (!workflow) throw new ApiError(404, "Workflow not found");

  const workspaceRole = await getWorkspaceRoleForUser(userId, workflow.workspace?._id || workflow.workspace);
  if (!workspaceRole) {
    throw new ApiError(403, "You do not have access to this workflow");
  }

  const canManage = ["owner", "admin"].includes(workspaceRole);
  if (["publish", "pause", "resume", "archive", "delete", "run"].includes(action) && !canManage) {
    throw new ApiError(403, "You do not have permission to manage this workflow");
  }

  return workspaceRole;
}

export async function listWorkflowsForUser(user, filters = {}) {
  const workspaceIds = await getAccessibleWorkspaceIdsForUser(user._id);
  const query = {
    workspace: { $in: workspaceIds.length ? workspaceIds : [new mongoose.Types.ObjectId("000000000000000000000000")] },
    ...(filters.workspace ? { workspace: filters.workspace } : {}),
    ...(filters.project ? { project: filters.project } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.search ? {
      $or: [
        { name: { $regex: filters.search, $options: "i" } },
        { description: { $regex: filters.search, $options: "i" } }
      ]
    } : {}),
  };

  const page = Number(filters.page || 1);
  const limit = Number(filters.limit || 20);
  const sort = { updatedAt: -1 };

  const [workflows, total] = await Promise.all([
    Workflow.find(query)
      .populate("workspace", "_id name slug")
      .populate("project", "_id name slug")
      .populate("createdBy", "_id name avatar")
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Workflow.countDocuments(query)
  ]);

  return {
    workflows: workflows.map((workflow) => toWorkflowResponse(workflow)),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit))
  };
}

export async function createWorkflowForUser(user, input = {}) {
  const workspaceId = normalizeQueryValue(input.workspace) || await getAccessibleWorkspaceIdsForUser(user._id).then((ids) => ids[0]);
  if (!workspaceId) {
    throw new ApiError(400, "Workspace id is required");
  }

  const { workspace, role } = await assertWorkspaceAccess(user._id, workspaceId);
  if (!role || !["owner", "admin", "member"].includes(role)) {
    throw new ApiError(403, "You do not have permission to create workflows");
  }

  if (input.project) {
    const projectAccess = await getProjectAccessForUser(user._id, input.project);
    if (String(projectAccess.project.workspace) !== String(workspace._id)) {
      throw new ApiError(400, "Project does not belong to this workspace");
    }
  }

  const payload = {
    name: String(input.name || "").trim(),
    description: String(input.description || "").trim(),
    workspace: workspace._id,
    project: input.project || null,
    createdBy: user._id,
    updatedBy: user._id,
    status: input.status || "draft",
    trigger: {
      type: input.trigger?.type || "manual",
      event: input.trigger?.event || "workflow.manual_triggered",
      configuration: input.trigger?.configuration || {},
      enabled: input.trigger?.enabled ?? true
    },
    conditions: Array.isArray(input.conditions) ? input.conditions : [],
    actions: Array.isArray(input.actions) ? input.actions : [],
    graph: input.graph || { version: 1, nodes: [], edges: [] },
    executionSettings: input.executionSettings || { timeoutMs: 60000, maxActions: 10, stopOnFailure: true }
  };

  validateWorkflowDefinition(payload);
  if (payload.status === "active") assertGraphValidForExecution(payload);

  const workflow = await Workflow.create(payload);
  return toWorkflowResponse(await workflow.populate([
    { path: "workspace", select: "_id name slug" },
    { path: "project", select: "_id name slug" },
    { path: "createdBy", select: "_id name avatar" }
  ]));
}

export async function getWorkflowForUser(userId, workflowId) {
  if (!mongoose.isValidObjectId(workflowId)) {
    throw new ApiError(400, "Invalid workflow id");
  }

  const workflow = await Workflow.findById(workflowId)
    .populate("workspace", "_id name slug")
    .populate("project", "_id name slug")
    .populate("createdBy", "_id name avatar")
    .populate("updatedBy", "_id name avatar")
    .lean();

  if (!workflow) {
    throw new ApiError(404, "Workflow not found");
  }

  const workspaceIds = await getAccessibleWorkspaceIdsForUser(userId);
  if (!workspaceIds.some((id) => id.toString() === workflow.workspace?._id?.toString())) {
    throw new ApiError(403, "You do not have access to this workflow");
  }

  return toWorkflowResponse(workflow);
}

export async function updateWorkflowForUser(user, workflowId, input = {}) {
  const workflow = await Workflow.findById(workflowId);
  if (!workflow) {
    throw new ApiError(404, "Workflow not found");
  }

  const workspaceRole = await assertWorkflowPermission(user._id, workflow, "publish");
  if (!workspaceRole || !["owner", "admin"].includes(workspaceRole)) {
    throw new ApiError(403, "You do not have permission to update this workflow");
  }

  const nextData = { ...workflow.toObject() };
  if (input.name !== undefined) nextData.name = String(input.name).trim();
  if (input.description !== undefined) nextData.description = String(input.description).trim();
  if (input.project !== undefined) {
    if (input.project) {
      const projectAccess = await getProjectAccessForUser(user._id, input.project);
      if (String(projectAccess.project.workspace) !== String(workflow.workspace)) {
        throw new ApiError(400, "Project does not belong to this workspace");
      }
    }
    nextData.project = input.project || null;
  }
  if (input.status !== undefined) nextData.status = input.status;
  if (input.trigger !== undefined) nextData.trigger = {
    type: input.trigger.type || workflow.trigger.type,
    event: input.trigger.event || workflow.trigger.event,
    configuration: input.trigger.configuration || workflow.trigger.configuration || {},
    enabled: input.trigger.enabled ?? workflow.trigger.enabled
  };
  if (input.conditions !== undefined) nextData.conditions = input.conditions;
  if (input.actions !== undefined) nextData.actions = input.actions;
  if (input.graph !== undefined) nextData.graph = input.graph;
  if (input.executionSettings !== undefined) nextData.executionSettings = input.executionSettings;

  validateWorkflowDefinition(nextData);
  if (nextData.status === "active") assertGraphValidForExecution(nextData);

  workflow.set({ ...nextData, updatedBy: user._id });
  await workflow.save();

  return toWorkflowResponse(await Workflow.findById(workflow._id).populate("workspace", "_id name slug").populate("project", "_id name slug").populate("createdBy", "_id name avatar").populate("updatedBy", "_id name avatar"));
}

export async function deleteWorkflowForUser(user, workflowId) {
  const workflow = await Workflow.findById(workflowId);
  if (!workflow) throw new ApiError(404, "Workflow not found");
  const workspaceRole = await assertWorkflowPermission(user._id, workflow, "delete");
  if (!["owner", "admin"].includes(workspaceRole)) throw new ApiError(403, "Only workspace owners or admins can delete workflows");
  await WorkflowRun.deleteMany({ workflow: workflow._id });
  await workflow.deleteOne();
  return { deleted: true, workflowId: workflow._id.toString() };
}

export async function transitionWorkflowStatusForUser(user, workflowId, status) {
  const workflow = await Workflow.findById(workflowId);
  if (!workflow) throw new ApiError(404, "Workflow not found");
  await assertWorkflowPermission(user._id, workflow, status === "active" ? "publish" : status === "paused" ? "pause" : status === "archived" ? "archive" : "resume");

  if (!workflow.status || !["draft", "active", "paused", "archived"].includes(status)) {
    throw new ApiError(400, "Invalid workflow status");
  }

  if (status === "active") assertGraphValidForExecution(workflow);

  workflow.status = status;
  workflow.updatedBy = user._id;
  await workflow.save();
  return toWorkflowResponse(await Workflow.findById(workflow._id).populate("workspace", "_id name slug").populate("project", "_id name slug").populate("createdBy", "_id name avatar").populate("updatedBy", "_id name avatar"));
}

export async function listWorkflowRunsForUser(userId, workflowId, query = {}) {
  const workflow = await getWorkflowForUser(userId, workflowId);
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);

  const [runs, total] = await Promise.all([
    WorkflowRun.find({ workflow: workflow._id })
      .populate("triggeredBy", "_id name avatar")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WorkflowRun.countDocuments({ workflow: workflow._id })
  ]);

  return {
    runs: runs.map((run) => ({
      ...run,
      workflow: workflow._id.toString(),
      triggeredBy: run.triggeredBy ? {
        _id: run.triggeredBy._id,
        name: run.triggeredBy.name,
        avatar: run.triggeredBy.avatar || ""
      } : null
    })),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit))
  };
}

export async function getWorkflowRunForUser(userId, workflowId, runId) {
  const workflow = await getWorkflowForUser(userId, workflowId);
  if (!mongoose.isValidObjectId(runId)) {
    throw new ApiError(400, "Invalid run id");
  }

  const run = await WorkflowRun.findOne({ _id: runId, workflow: workflow._id })
    .populate("triggeredBy", "_id name avatar")
    .lean();

  if (!run) {
    throw new ApiError(404, "Workflow run not found");
  }

  return {
    ...run,
    workflow: workflow._id.toString(),
    triggeredBy: run.triggeredBy ? {
      _id: run.triggeredBy._id,
      name: run.triggeredBy.name,
      avatar: run.triggeredBy.avatar || ""
    } : null
  };
}

export async function runWorkflowForUser(user, workflowId, options = {}) {
  const workflow = await Workflow.findById(workflowId).lean();
  if (!workflow) throw new ApiError(404, "Workflow not found");
  await assertWorkflowPermission(user._id, workflow, "run");

  const accessible = await getAccessibleWorkspaceIdsForUser(user._id);
  if (!accessible.some((id) => id.toString() === workflow.workspace.toString())) {
    throw new ApiError(403, "You do not have access to this workflow");
  }

  const eligibleForManualTest = options.manualTest === true && ["draft", "active", "paused"].includes(workflow.status);
  if (workflow.status === "archived") {
    throw new ApiError(400, "Workflow is archived");
  }
  if (workflow.status === "paused" && !eligibleForManualTest) {
    throw new ApiError(409, "Workflow is paused");
  }
  if (workflow.status !== "active" && !eligibleForManualTest) {
    throw new ApiError(409, "Workflow is not active");
  }

  const triggerType = options.triggerType || "manual";
  const payload = options.payload || {};
  assertGraphValidForExecution(workflow);
  const idempotencyKey = options.idempotencyKey || `workflow:${workflow._id}:${user._id}:${Date.now()}`;
  const existingRun = await WorkflowRun.findOne({ workflow: workflow._id, status: { $in: ["pending", "running"] }, idempotencyKey }).lean();
  if (existingRun) {
    return { run: { id: existingRun._id.toString(), status: existingRun.status }, workflow: { id: workflow._id.toString(), name: workflow.name, status: workflow.status } };
  }

  const run = await WorkflowRun.create({
    workflow: workflow._id,
    workspace: workflow.workspace,
    project: workflow.project,
    triggeredBy: user._id,
    triggerType: triggerType,
    triggerPayload: payload,
    status: "pending",
    startedAt: new Date(),
    idempotencyKey,
    workflowDefinitionHash: getWorkflowDefinitionHash(workflow)
  });

  await addWorkflowJob(run._id, { workflowId: workflow._id, userId: user._id, runId: run._id, payload, triggerType });
  return { run: { id: run._id.toString(), status: "pending" }, workflow: { id: workflow._id.toString(), name: workflow.name, status: workflow.status } };
}

export async function retryWorkflowRunForUser(user, workflowId, runId) {
  const workflow = await getWorkflowForUser(user._id, workflowId);
  await assertWorkflowPermission(user._id, workflow, "run");
  const run = await WorkflowRun.findById(runId);
  if (!run || String(run.workflow) !== String(workflow._id)) {
    throw new ApiError(404, "Workflow run not found");
  }
  if (run.status !== "failed") {
    throw new ApiError(400, "Only failed runs can be retried");
  }

  const retryPrefix = `${run._id}:retry`;
  const pendingRetry = await WorkflowRun.findOne({
    workflow: workflow._id,
    idempotencyKey: { $regex: `^${retryPrefix}` },
    status: { $in: ["pending", "running"] }
  }).sort({ attemptNumber: -1 }).lean();
  if (pendingRetry) {
    return { run: { id: pendingRetry._id.toString(), status: pendingRetry.status }, workflow: { id: workflow._id.toString(), name: workflow.name, status: workflow.status } };
  }
  const priorRetry = await WorkflowRun.findOne({ workflow: workflow._id, idempotencyKey: { $regex: `^${retryPrefix}` } }).sort({ attemptNumber: -1 }).lean();
  const attemptNumber = Math.max(run.attemptNumber || 1, priorRetry?.attemptNumber || 1) + 1;
  const workflowDefinitionHash = getWorkflowDefinitionHash(workflow);
  const definitionUnchanged = Boolean(run.workflowDefinitionHash) && run.workflowDefinitionHash === workflowDefinitionHash;

  const retryRun = await WorkflowRun.create({
    workflow: workflow._id,
    workspace: workflow.workspace._id || workflow.workspace,
    project: workflow.project?._id || workflow.project || null,
    triggeredBy: user._id,
    triggerType: "retry",
    triggerPayload: run.triggerPayload || {},
    workflowDefinitionHash,
    retryOf: definitionUnchanged ? (run.retryOf || run._id) : null,
    nodeExecutions: definitionUnchanged ? (run.nodeExecutions || []).filter((node) => node.status === "success") : [],
    actionResults: definitionUnchanged ? (run.actionResults || []) : [],
    status: "pending",
    startedAt: new Date(),
    attemptNumber,
    idempotencyKey: `${retryPrefix}:${attemptNumber}`
  });

  await addWorkflowJob(retryRun._id, { workflowId: workflow._id, userId: user._id, runId: retryRun._id, payload: run.triggerPayload || {}, triggerType: "retry" });
  return { run: { id: retryRun._id.toString(), status: "pending" }, workflow: { id: workflow._id.toString(), name: workflow.name, status: workflow.status } };
}
