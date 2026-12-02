import mongoose from "mongoose";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";
import Notification from "../models/Notification.js";
import Activity from "../models/Activity.js";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import WorkspaceMember from "../models/WorkspaceMember.js";
import Project from "../models/Project.js";
import ProjectMember from "../models/ProjectMember.js";
import Task from "../models/Task.js";
import { ApiError } from "../utils/ApiError.js";
import { ALLOWED_CONDITION_FIELDS, ALLOWED_ACTION_TYPES, isValidTriggerType, isValidWorkflowEvent } from "../config/workflow-registry.js";

const CONDITION_OPERATORS = new Set(["equals", "not_equals", "contains", "does_not_contain", "greater_than", "less_than", "exists", "does_not_exist"]);
const NODE_KINDS = new Set(["trigger", "condition", "action"]);

function nodeKind(node) {
  return node?.data?.kind || node?.kind || "";
}

function edgeBranch(edge) {
  return String(edge?.sourceHandle || edge?.data?.branch || "default").toLowerCase();
}

export function validateWorkflowGraph(graph) {
  const errors = [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const add = (code, message, context = {}) => errors.push({ code, message, ...context });
  const nodeMap = new Map();

  if (!nodes.length) add("missing_nodes", "The workflow graph has no nodes.");
  if (nodes.length > 100) add("node_limit_exceeded", "A workflow graph can contain at most 100 nodes.");
  if (edges.length > 200) add("edge_limit_exceeded", "A workflow graph can contain at most 200 connections.");
  nodes.forEach((node, index) => {
    const nodeId = node?.id ? String(node.id) : undefined;
    if (!nodeId) { add("invalid_node_id", `Node ${index + 1} is missing an id.`, { nodeIndex: index }); return; }
    if (nodeMap.has(nodeId)) add("duplicate_node_id", `Node id ${nodeId} is duplicated.`, { nodeId });
    else nodeMap.set(nodeId, node);
    const kind = nodeKind(node);
    if (!NODE_KINDS.has(kind)) add("invalid_node_type", `Node ${nodeId} has unsupported type "${kind || "missing"}".`, { nodeId });
    if (node.type !== "workflow" && node.type !== kind) add("invalid_node_type", `Node ${nodeId} has an invalid graph type.`, { nodeId });
    const config = node?.data?.config ?? node?.config;
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      add("missing_configuration", `Node ${nodeId} needs a configuration object.`, { nodeId });
      return;
    }
    if (kind === "trigger") {
      if (!isValidTriggerType(config.triggerType) || !isValidWorkflowEvent(config.triggerType, config.event)) {
        add("invalid_trigger", `Trigger node ${nodeId} has an unsupported trigger type or event.`, { nodeId });
      }
      if (config.configuration !== undefined && (!config.configuration || typeof config.configuration !== "object" || Array.isArray(config.configuration))) {
        add("invalid_configuration", `Trigger node ${nodeId} configuration must be an object.`, { nodeId });
      }
    }
    if (kind === "condition") {
      if (!ALLOWED_CONDITION_FIELDS.includes(config.field)) add("invalid_condition_field", `Condition node ${nodeId} uses an unsupported field.`, { nodeId });
      if (!CONDITION_OPERATORS.has(config.operator)) add("invalid_condition_operator", `Condition node ${nodeId} uses an unsupported operator.`, { nodeId });
      if (!["exists", "does_not_exist"].includes(config.operator) && !Object.hasOwn(config, "value")) add("missing_configuration", `Condition node ${nodeId} needs a comparison value.`, { nodeId });
    }
    if (kind === "action") {
      if (!ALLOWED_ACTION_TYPES.includes(config.actionType)) add("invalid_action", `Action node ${nodeId} uses an unsupported action type.`, { nodeId });
      if (config.configuration !== undefined && (!config.configuration || typeof config.configuration !== "object" || Array.isArray(config.configuration))) {
        add("invalid_configuration", `Action node ${nodeId} configuration must be an object.`, { nodeId });
      }
    }
    if (!node?.position || !Number.isFinite(Number(node.position.x)) || !Number.isFinite(Number(node.position.y))) {
      add("invalid_node_position", `Node ${nodeId} has an invalid position.`, { nodeId });
    }
  });

  const triggers = nodes.filter((node) => nodeKind(node) === "trigger");
  if (!triggers.length) add("missing_trigger", "A workflow graph needs one trigger node.");
  if (triggers.length > 1) triggers.slice(1).forEach((node) => add("multiple_triggers", "A workflow graph can have only one trigger node.", { nodeId: node.id }));

  const edgeIds = new Set();
  const edgeSignatures = new Set();
  const incoming = new Map(nodes.map((node) => [String(node.id), []]));
  const outgoing = new Map(nodes.map((node) => [String(node.id), []]));
  edges.forEach((edge, index) => {
    const edgeId = edge?.id ? String(edge.id) : undefined;
    if (!edgeId) add("invalid_edge_id", `Connection ${index + 1} is missing an id.`, { edgeIndex: index });
    else if (edgeIds.has(edgeId)) add("duplicate_edge_id", `Connection id ${edgeId} is duplicated.`, { edgeId });
    else edgeIds.add(edgeId);
    const sourceId = String(edge?.source || "");
    const targetId = String(edge?.target || "");
    const signature = `${sourceId}:${targetId}:${edgeBranch(edge)}`;
    if (edgeSignatures.has(signature)) add("duplicate_connection", `A duplicate connection exists from ${sourceId} to ${targetId}.`, { edgeId });
    edgeSignatures.add(signature);
    const source = nodeMap.get(sourceId);
    const target = nodeMap.get(targetId);
    if (!source) add("invalid_edge_source", `Connection ${edgeId || index + 1} points to a missing source node.`, { edgeId });
    if (!target) add("invalid_edge_target", `Connection ${edgeId || index + 1} points to a missing target node.`, { edgeId });
    if (!source || !target) return;
    if (sourceId === targetId) add("self_connection", `Connection ${edgeId || index + 1} cannot connect a node to itself.`, { edgeId });
    if (nodeKind(target) === "trigger") add("connection_to_trigger", `Connection ${edgeId || index + 1} cannot target the trigger node.`, { nodeId: targetId, edgeId });
    const branch = edgeBranch(edge);
    if (nodeKind(source) === "condition" && !["true", "false"].includes(branch)) {
      add("invalid_condition_branch", `Connection ${edgeId || index + 1} from condition ${sourceId} must use a TRUE or FALSE branch.`, { nodeId: sourceId, edgeId });
    }
    if (nodeKind(source) !== "condition" && branch !== "default") {
      add("invalid_branch_source", `Connection ${edgeId || index + 1} uses a branch handle on a non-condition node.`, { nodeId: sourceId, edgeId });
    }
    incoming.get(targetId).push(edge);
    outgoing.get(sourceId).push(edge);
  });

  nodes.forEach((node) => {
    const id = String(node.id);
    const kind = nodeKind(node);
    if (kind !== "trigger" && !incoming.get(id)?.length) add("unconnected_node", `Node ${id} has no incoming connection.`, { nodeId: id });
    if (kind === "trigger" && nodes.length > 1 && !outgoing.get(id)?.length) add("unconnected_trigger", `Trigger node ${id} is not connected to the workflow.`, { nodeId: id });
    if (kind === "condition") {
      const branches = new Set((outgoing.get(id) || []).map(edgeBranch));
      if (!branches.has("true") && !branches.has("false")) add("unconnected_condition", `Condition node ${id} needs at least one TRUE or FALSE connection.`, { nodeId: id });
    }
  });

  const indegree = new Map(nodes.map((node) => [String(node.id), (incoming.get(String(node.id)) || []).length]));
  const ready = nodes.filter((node) => indegree.get(String(node.id)) === 0).map((node) => String(node.id));
  let sortedCount = 0;
  while (ready.length) {
    const id = ready.shift(); sortedCount += 1;
    for (const edge of outgoing.get(id) || []) {
      const targetId = String(edge.target);
      indegree.set(targetId, indegree.get(targetId) - 1);
      if (indegree.get(targetId) === 0) ready.push(targetId);
    }
  }
  if (sortedCount !== nodes.length) {
    nodes.filter((node) => indegree.get(String(node.id)) > 0).forEach((node) => add("circular_dependency", `Node ${node.id} is part of a circular dependency.`, { nodeId: node.id }));
  }

  const reachable = new Set();
  const queue = triggers.slice(0, 1).map((node) => String(node.id));
  while (queue.length) {
    const id = queue.shift();
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const edge of outgoing.get(id) || []) queue.push(String(edge.target));
  }
  nodes.filter((node) => !reachable.has(String(node.id))).forEach((node) => add("unreachable_node", `Node ${node.id} cannot be reached from the trigger.`, { nodeId: node.id }));

  return { valid: errors.length === 0, errors };
}

export function evaluateConditions(conditions, payload) {
  const prepared = Array.isArray(conditions) ? conditions : [];
  if (!prepared.length) {
    return { passed: true, results: [], reason: "No conditions configured" };
  }

  const results = [];
  let passed = true;
  let lastLogic = "AND";

  for (const condition of prepared) {
    const actual = payload?.[condition.field] ?? payload?.[condition.field.toLowerCase()] ?? payload?.[condition.field]?.value ?? (condition.field === "status" ? payload?.status : undefined);
    const comparisonResult = compareCondition(actual, condition.operator, condition.value);
    results.push({
      field: condition.field,
      operator: condition.operator,
      passed: comparisonResult.passed,
      expected: condition.value,
      actual,
      reason: comparisonResult.reason
    });
    if (condition.logic && condition.logic === "OR") {
      lastLogic = "OR";
    }
    if (lastLogic === "AND" && !comparisonResult.passed) {
      passed = false;
    }
    if (lastLogic === "OR" && comparisonResult.passed) {
      passed = true;
    }
  }

  return {
    passed,
    results,
    reason: passed ? "All configured conditions passed" : "One or more configured conditions failed"
  };
}

export function compareCondition(actual, operator, expected) {
  const safeExpected = expected;
  switch (operator) {
    case "equals":
      return { passed: String(actual) === String(safeExpected), reason: `Expected ${safeExpected} but got ${actual}` };
    case "not_equals":
      return { passed: String(actual) !== String(safeExpected), reason: `Expected value not equal to ${safeExpected}` };
    case "contains":
      return { passed: String(actual ?? "").includes(String(safeExpected)), reason: `Value does not contain ${safeExpected}` };
    case "does_not_contain":
      return { passed: !String(actual ?? "").includes(String(safeExpected)), reason: `Value unexpectedly contains ${safeExpected}` };
    case "greater_than":
      return { passed: Number(actual) > Number(safeExpected), reason: `${actual} is not greater than ${safeExpected}` };
    case "less_than":
      return { passed: Number(actual) < Number(safeExpected), reason: `${actual} is not less than ${safeExpected}` };
    case "exists":
      return { passed: actual !== undefined && actual !== null && actual !== "", reason: "Field is missing" };
    case "does_not_exist":
      return { passed: actual === undefined || actual === null || actual === "", reason: "Field should not exist" };
    default:
      return { passed: false, reason: "Unsupported operator" };
  }
}

async function assertWorkflowActorAccess(userId, workspaceId, projectId) {
  if (!userId || !workspaceId || !mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(workspaceId)) {
    throw new ApiError(400, "Workflow action has invalid actor or workspace context");
  }
  const workspace = await Workspace.findById(workspaceId).select("owner").lean();
  if (!workspace) throw new ApiError(404, "Workflow workspace no longer exists");
  if (projectId) {
    if (!mongoose.isValidObjectId(projectId)) throw new ApiError(400, "Workflow action project id is invalid");
    const project = await Project.findOne({ _id: projectId, workspace: workspaceId }).select("owner").lean();
    const projectAccess = project && (String(project.owner) === String(userId) || Boolean(await ProjectMember.exists({ project: projectId, user: userId })));
    if (projectAccess) return;
    if (!project) throw new ApiError(400, "Workflow action project is outside the workflow workspace");
    throw new ApiError(403, "Workflow action actor is not a member of this project");
  }

  const workspaceAccess = String(workspace.owner) === String(userId) || Boolean(await WorkspaceMember.exists({ workspace: workspaceId, user: userId, status: "active" }));
  if (workspaceAccess) return;
  throw new ApiError(403, "Workflow action actor is no longer a member of this workspace or project");
}

async function resolveWorkflowNotificationRecipient(recipientId, workspaceId, projectId) {
  if (!mongoose.isValidObjectId(recipientId)) throw new ApiError(400, "Notification recipient id is invalid");
  const recipient = await User.findById(recipientId).select("_id").lean();
  if (!recipient) throw new ApiError(404, "Notification recipient does not exist");

  if (projectId) {
    const project = await Project.findOne({ _id: projectId, workspace: workspaceId }).select("owner").lean();
    if (!project) throw new ApiError(400, "Notification project is outside the workflow workspace");
    const projectAccess = String(project.owner) === String(recipientId) || Boolean(await ProjectMember.exists({ project: projectId, user: recipientId }));
    if (!projectAccess) throw new ApiError(403, "Notification recipient must be a member of the workflow project");
    return recipient._id;
  }

  const workspace = await Workspace.findById(workspaceId).select("owner").lean();
  if (!workspace) throw new ApiError(404, "Workflow workspace no longer exists");
  const workspaceAccess = String(workspace.owner) === String(recipientId) || Boolean(await WorkspaceMember.exists({ workspace: workspaceId, user: recipientId, status: "active" }));
  if (!workspaceAccess) throw new ApiError(403, "Notification recipient must be an active workspace member");
  return recipient._id;
}

export async function executeWorkflowAction({ user, workflow, action, payload, idempotencyKey }) {
  const startedAt = new Date();
  try {
    const workspaceId = workflow.workspace?._id || workflow.workspace;
    const eventProjectId = payload?.projectId || payload?.project?._id || payload?.project || null;
    const projectId = workflow.project?._id || workflow.project || eventProjectId;
    if (workflow.project && eventProjectId && String(workflow.project?._id || workflow.project) !== String(eventProjectId)) {
      throw new ApiError(400, "Workflow event project does not match the workflow project");
    }
    await assertWorkflowActorAccess(user?._id, workspaceId, projectId);

    if (action.type === "create_notification") {
      if (idempotencyKey) {
        const existing = await Notification.findOne({ "metadata.workflowNodeExecutionKey": idempotencyKey }).lean();
        if (existing) return { status: "success", startedAt, completedAt: new Date(), result: { notificationId: existing._id.toString(), reused: true }, error: "" };
      }
      const recipient = await resolveWorkflowNotificationRecipient(action.configuration?.recipient || user._id, workspaceId, projectId);
      const notification = await Notification.create({
        recipient,
        actor: user._id,
        workspace: workspaceId,
        project: projectId,
        type: "system",
        title: action.configuration?.title || `Workflow: ${workflow.name}`,
        message: action.configuration?.message || `${workflow.name} has been executed successfully`,
        targetUrl: action.configuration?.targetUrl || "/dashboard/workflows",
        metadata: { workflowId: workflow._id.toString(), ...(idempotencyKey ? { workflowNodeExecutionKey: idempotencyKey } : {}) }
      });

      return {
        status: "success",
        startedAt,
        completedAt: new Date(),
        result: { notificationId: notification._id.toString() },
        error: ""
      };
    }

    if (action.type === "create_activity") {
      if (idempotencyKey) {
        const existing = await Activity.findOne({ "metadata.workflowNodeExecutionKey": idempotencyKey }).lean();
        if (existing) return { status: "success", startedAt, completedAt: new Date(), result: { activityId: existing._id.toString(), reused: true }, error: "" };
      }
      const activityEntityType = payload?.taskId || payload?.type === "task"
        ? "task"
        : payload?.projectId || payload?.type === "project"
          ? "project"
          : "workflow";
      const activityEntityId = activityEntityType === "task"
        ? String(payload.taskId || payload.entityId)
        : activityEntityType === "project"
          ? String(payload.projectId || payload.entityId)
          : String(workflow._id);
      if (activityEntityType === "task") {
        const task = await Task.findOne({ _id: activityEntityId, workspace: workspaceId, project: projectId }).select("_id").lean();
        if (!task) throw new ApiError(400, "Workflow activity task is outside the workflow project");
      } else if (activityEntityType === "project") {
        const targetProject = await Project.findOne({ _id: activityEntityId, workspace: workspaceId }).select("_id").lean();
        if (!targetProject) throw new ApiError(400, "Workflow activity project is outside the workflow workspace");
      }
      const activity = await Activity.create({
        actor: user._id,
        workspace: workspaceId,
        project: projectId,
        entityType: activityEntityType,
        entityId: activityEntityId,
        action: action.configuration?.action || "workflow_executed",
        metadata: { workflowId: workflow._id.toString(), trigger: workflow.trigger?.type || "manual", ...(idempotencyKey ? { workflowNodeExecutionKey: idempotencyKey } : {}) }
      });

      return {
        status: "success",
        startedAt,
        completedAt: new Date(),
        result: { activityId: activity._id.toString() },
        error: ""
      };
    }

    if (action.type === "slack_notification") {
      throw new ApiError(501, action.configuration?.webhookUrl ? "Slack delivery is not implemented yet" : "Slack webhook is not configured");
    }

    if (action.type === "github_issue") {
      throw new ApiError(501, action.configuration?.repo ? "GitHub issue creation is not implemented yet" : "GitHub issue action is not configured");
    }

    if (action.type === "ai_review") {
      throw new ApiError(501, action.configuration?.model ? "AI review action is not implemented yet" : "AI review action is not configured");
    }

    if (action.type === "ai_documentation") {
      throw new ApiError(501, action.configuration?.source ? "Documentation generation is not implemented yet" : "Documentation generation is not configured");
    }

    throw new ApiError(400, "Unsupported action type");
  } catch (error) {
    return {
      status: "failed",
      startedAt,
      completedAt: new Date(),
      result: {},
      error: error instanceof Error ? error.message : "Action execution failed"
    };
  }
}

function workflowTimeout(promise, timeoutMs, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
  ]).finally(() => clearTimeout(timer));
}

function sortedGraphNodes(graph) {
  const byId = new Map(graph.nodes.map((node) => [String(node.id), node]));
  const incomingCount = new Map(graph.nodes.map((node) => [String(node.id), 0]));
  const outgoing = new Map(graph.nodes.map((node) => [String(node.id), []]));
  graph.edges.forEach((edge) => {
    const source = String(edge.source); const target = String(edge.target);
    if (!outgoing.has(source) || !incomingCount.has(target)) return;
    outgoing.get(source).push(edge); incomingCount.set(target, incomingCount.get(target) + 1);
  });
  const ready = graph.nodes.filter((node) => incomingCount.get(String(node.id)) === 0);
  const result = [];
  while (ready.length) {
    const node = ready.shift(); result.push(node);
    for (const edge of outgoing.get(String(node.id)) || []) {
      const targetId = String(edge.target);
      incomingCount.set(targetId, incomingCount.get(targetId) - 1);
      if (incomingCount.get(targetId) === 0 && byId.has(targetId)) ready.push(byId.get(targetId));
    }
  }
  return result;
}

function copyValue(value) {
  if (value === undefined) return undefined;
  try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); }
}

export async function executeWorkflowGraph({
  graph,
  payload = {},
  executeAction,
  previousExecutions = [],
  timeoutMs = 60000,
  nodeTimeoutMs = 300000,
  maxActions = 100,
  stopOnFailure = true,
  onNodeExecution = async () => {}
}) {
  const validation = validateWorkflowGraph(graph);
  if (!validation.valid) return { status: "failed", error: "Workflow graph validation failed", validationErrors: validation.errors, nodeExecutions: [], logs: [] };

  const startedAt = Date.now();
  const nodes = sortedGraphNodes(graph);
  const edges = graph.edges;
  const incoming = new Map(nodes.map((node) => [String(node.id), edges.filter((edge) => String(edge.target) === String(node.id))]));
  const outgoing = new Map(nodes.map((node) => [String(node.id), edges.filter((edge) => String(edge.source) === String(node.id))]));
  const activeEdges = new Set();
  const outputs = Object.create(null);
  const records = new Map(previousExecutions.map((entry) => [String(entry.nodeId), copyValue(entry)]));
  const logs = [];
  let runStatus = "success";
  let runError = "";
  let timedOut = false;
  const actionLimit = Math.max(1, Number(maxActions || 100));
  let actionCount = 0;

  const saveRecord = async (record) => {
    records.set(String(record.nodeId), record);
    await onNodeExecution(copyValue(record));
  };

  for (const node of nodes) {
    const nodeId = String(node.id);
    const kind = nodeKind(node);
    const config = node.data.config;
    const dependencies = incoming.get(nodeId) || [];
    const canRun = kind === "trigger" || dependencies.some((edge) => activeEdges.has(String(edge.id)));
    const previous = records.get(nodeId);

    if (timedOut || !canRun || runStatus === "failed" && stopOnFailure) {
      if (!previous || !["success", "failed", "skipped"].includes(previous.status)) {
        const now = new Date();
        await saveRecord({ nodeId, nodeType: kind, status: "skipped", input: null, output: null, error: "This node was not selected for execution.", startedAt: now, completedAt: now, duration: 0 });
      }
      continue;
    }

    if (Date.now() - startedAt >= timeoutMs) {
      runStatus = "failed"; runError = `Workflow timed out after ${timeoutMs}ms`;
      timedOut = true;
      const now = new Date();
      await saveRecord({ nodeId, nodeType: kind, status: "failed", input: null, output: null, error: runError, startedAt: now, completedAt: now, duration: 0 });
      continue;
    }

    const input = {
      ...copyValue(payload),
      payload: copyValue(payload),
      trigger: copyValue(payload),
      nodes: copyValue(outputs),
      parents: Object.fromEntries(dependencies.filter((edge) => activeEdges.has(String(edge.id))).map((edge) => [String(edge.source), copyValue(outputs[String(edge.source)])]))
    };

    if (previous?.status === "success") {
      outputs[nodeId] = copyValue(previous.output);
      if (kind === "condition") {
        const selected = previous.output?.passed ? "true" : "false";
        for (const edge of outgoing.get(nodeId) || []) if (edgeBranch(edge) === selected) activeEdges.add(String(edge.id));
      } else {
        for (const edge of outgoing.get(nodeId) || []) activeEdges.add(String(edge.id));
      }
      continue;
    }

    const nodeStarted = new Date();
    const running = { nodeId, nodeType: kind, status: "running", input, output: null, error: "", startedAt: nodeStarted, completedAt: null, duration: 0 };
    await saveRecord(running);
    logs.push({ timestamp: nodeStarted, step: `node.${kind}.started`, message: `${nodeId} started`, status: "info", nodeId });

    try {
      let output;
      if (kind === "trigger") {
        output = { payload: copyValue(payload), event: config.event, triggerType: config.triggerType };
      } else if (kind === "condition") {
        const condition = evaluateConditions([{ field: config.field, operator: config.operator, value: config.value, logic: config.logic || "AND" }], input);
        output = { passed: condition.passed, results: condition.results, reason: condition.reason };
      } else {
        actionCount += 1;
        if (actionCount > actionLimit) throw new Error(`Workflow action limit of ${actionLimit} exceeded`);
        const action = { name: config.name || config.actionType, type: config.actionType, configuration: config.configuration || {}, enabled: true, timeout: config.timeout || nodeTimeoutMs };
        const result = await workflowTimeout(Promise.resolve().then(() => executeAction({ action, input, node, payload })), Math.min(nodeTimeoutMs, Number(action.timeout) || nodeTimeoutMs), `Node ${nodeId} timed out`);
        if (!result || result.status !== "success") throw new Error(result?.error || `Action ${action.name} failed`);
        output = result.result ?? result;
      }

      const completedAt = new Date();
      const succeeded = { ...running, status: "success", output: copyValue(output), error: "", completedAt, duration: completedAt - nodeStarted };
      outputs[nodeId] = copyValue(output);
      await saveRecord(succeeded);
      logs.push({ timestamp: completedAt, step: `node.${kind}.completed`, message: `${nodeId} completed`, status: "success", nodeId });
      if (kind === "condition") {
        const selected = output.passed ? "true" : "false";
        for (const edge of outgoing.get(nodeId) || []) if (edgeBranch(edge) === selected) activeEdges.add(String(edge.id));
      } else {
        for (const edge of outgoing.get(nodeId) || []) activeEdges.add(String(edge.id));
      }
    } catch (error) {
      const completedAt = new Date();
      runStatus = "failed";
      runError = error?.message || `Node ${nodeId} failed`;
      const failed = { ...running, status: "failed", output: null, error: runError, completedAt, duration: completedAt - nodeStarted };
      await saveRecord(failed);
      logs.push({ timestamp: completedAt, step: `node.${kind}.failed`, message: runError, status: "failed", nodeId });
      if (!stopOnFailure) {
        outputs[nodeId] = { error: runError, failedNodeId: nodeId };
        for (const edge of outgoing.get(nodeId) || []) activeEdges.add(String(edge.id));
      }
    }
  }

  return {
    status: runStatus,
    error: runError,
    nodeExecutions: [...records.values()],
    logs,
    outputs
  };
}

async function executeLegacyWorkflowRun({ workflow, user, run, payload, manualTest, triggerType }) {
  const workflowDocument = await Workflow.findById(workflow._id || workflow.id || workflow._id);
  if (!workflowDocument) {
    throw new ApiError(404, "Workflow not found");
  }

  const conditionResult = evaluateConditions(workflowDocument.conditions || [], payload || {});
  const logs = [{ timestamp: new Date(), step: "workflow.started", message: `Workflow ${workflowDocument.name} started`, status: "info" }];

  let runStatus = "success";
  let runError = "";
  let actionResults = [];
  let actionIndex = 0;

  if (!conditionResult.passed) {
    runStatus = "failed";
    runError = conditionResult.reason || "Condition evaluation failed";
    logs.push({ timestamp: new Date(), step: "condition.failed", message: runError, status: "failed" });
  }

  if (conditionResult.passed) {
    for (const action of workflowDocument.actions || []) {
      if (!action.enabled) continue;
      const previousAction = run.retryOf ? run.actionResults?.[actionIndex] : null;
      if (previousAction?.status === "success") {
        const priorResult = previousAction.toObject ? previousAction.toObject() : previousAction;
        actionResults.push(priorResult);
        actionIndex += 1;
        continue;
      }
      try {
        const actionResult = await executeWorkflowAction({
          user,
          workflow: workflowDocument,
          action,
          payload,
          idempotencyKey: `${workflowDocument._id}:${run.retryOf || run._id}:legacy:${actionIndex}`
        });
        actionResults.push({
          actionName: action.name,
          actionType: action.type,
          status: actionResult.status,
          startedAt: actionResult.startedAt,
          completedAt: actionResult.completedAt,
          result: actionResult.result,
          error: actionResult.error || ""
        });
        logs.push({
          timestamp: new Date(),
          step: `action.${action.type}`,
          message: `${action.name} ${actionResult.status}`,
          status: actionResult.status === "success" ? "success" : "failed"
        });

        if (actionResult.status === "failed") {
          runStatus = "failed";
          runError = actionResult.error || `Action ${action.name} failed`;
          if (workflowDocument.executionSettings?.stopOnFailure !== false) break;
        }
        actionIndex += 1;
      } catch (error) {
        runStatus = "failed";
        runError = error.message || "Action execution failed";
        logs.push({ timestamp: new Date(), step: `action.${action.type}`, message: runError, status: "failed" });
        actionResults.push({
          actionName: action.name,
          actionType: action.type,
          status: "failed",
          startedAt: new Date(),
          completedAt: new Date(),
          result: {},
          error: runError
        });
        actionIndex += 1;
        if (workflowDocument.executionSettings?.stopOnFailure !== false) break;
      }
    }
  }

  const endTime = new Date();
  const duration = Math.max(0, endTime - new Date(run.startedAt || Date.now()));

  const nextRun = await WorkflowRun.findById(run._id);
  if (!nextRun) {
    throw new ApiError(404, "Workflow run not found");
  }

  nextRun.set({
    status: runStatus,
    completedAt: endTime,
    duration,
    conditionResults: conditionResult.results,
    actionResults,
    logs,
    error: runError,
    startedAt: nextRun.startedAt || new Date()
  });

  await nextRun.save();

  const currentWorkflow = await Workflow.findById(workflowDocument._id);
  if (!currentWorkflow) {
    throw new ApiError(404, "Workflow not found");
  }

  const statsUpdate = {
    $set: {
      lastRunAt: endTime,
      updatedBy: user._id
    },
    $inc: { totalRuns: 1 }
  };

  if (runStatus === "success") {
    statsUpdate.$inc.successfulRuns = 1;
  }
  if (runStatus === "failed") {
    statsUpdate.$inc.failedRuns = 1;
  }

  await Workflow.findByIdAndUpdate(workflowDocument._id, statsUpdate);

  return {
    run: {
      id: nextRun._id.toString(),
      status: runStatus,
      triggerType,
      startedAt: nextRun.startedAt,
      completedAt: endTime,
      duration,
      conditionResults: conditionResult.results,
      actionResults,
      logs,
      error: runError
    },
    workflow: {
      id: workflowDocument._id.toString(),
      name: workflowDocument.name,
      status: workflowDocument.status
    }
  };
}

export async function executeWorkflowRun({ workflow, user, run, payload, manualTest, triggerType }) {
  const workflowDocument = await Workflow.findById(workflow._id || workflow.id);
  if (!workflowDocument) throw new ApiError(404, "Workflow not found");
  const graph = workflowDocument.graph?.nodes?.length ? workflowDocument.graph : null;
  if (!graph) return executeLegacyWorkflowRun({ workflow: workflowDocument, user, run, payload, manualTest, triggerType });

  const settings = workflowDocument.executionSettings || {};
  const startedAt = new Date(run.startedAt || Date.now());
  const timeoutMs = Math.min(Math.max(Number(settings.timeoutMs) || 60000, 1000), 600000);
  const nodeTimeoutMs = Math.min(Math.max(Number(settings.nodeTimeoutMs) || 300000, 1000), timeoutMs);
  const result = await executeWorkflowGraph({
    graph,
    payload: payload || {},
    timeoutMs,
    nodeTimeoutMs,
    maxActions: settings.maxActions || 10,
    stopOnFailure: settings.stopOnFailure !== false,
    previousExecutions: run.nodeExecutions || [],
    executeAction: ({ action, input, node }) => executeWorkflowAction({ user, workflow: workflowDocument, action, payload: input, idempotencyKey: `${workflowDocument._id}:${run.retryOf || run._id}:${node.id}` }),
    onNodeExecution: async (nodeExecution) => {
      await WorkflowRun.updateOne(
        { _id: run._id, status: "running" },
        { $set: { "nodeExecutions.$[node]": nodeExecution } },
        { arrayFilters: [{ "node.nodeId": nodeExecution.nodeId }] }
      ).then(async (updated) => {
        if (!updated.modifiedCount) {
          await WorkflowRun.updateOne({ _id: run._id, status: "running", "nodeExecutions.nodeId": { $ne: nodeExecution.nodeId } }, { $push: { nodeExecutions: nodeExecution } });
        }
      });
    }
  });

  const completedAt = new Date();
  const status = result.status;
  const serializedError = result.validationErrors?.length
    ? `${result.error}: ${JSON.stringify(result.validationErrors)}`
    : result.error || "";
  const update = await WorkflowRun.updateOne(
    { _id: run._id, status: "running" },
    { $set: {
      status,
      completedAt,
      duration: Math.max(0, completedAt - startedAt),
      nodeExecutions: result.nodeExecutions,
      logs: result.logs,
      error: serializedError,
      startedAt
    } }
  );

  if (update.modifiedCount) {
    const statsUpdate = { $set: { lastRunAt: completedAt, updatedBy: user._id }, $inc: { totalRuns: 1 } };
    statsUpdate.$inc[status === "success" ? "successfulRuns" : "failedRuns"] = 1;
    await Workflow.findByIdAndUpdate(workflowDocument._id, statsUpdate);
  }

  return {
    run: {
      id: String(run._id), status, triggerType, startedAt, completedAt,
      duration: Math.max(0, completedAt - startedAt), nodeExecutions: result.nodeExecutions,
      logs: result.logs, error: serializedError
    },
    workflow: { id: String(workflowDocument._id), name: workflowDocument.name, status: workflowDocument.status }
  };
}

export async function executeWorkflowJob(job) {
  const { workflowId, runId, userId, triggerType, payload } = job.data || {};
  if (!workflowId || !runId) {
    throw new Error("Workflow job payload is missing workflowId or runId");
  }

  const existingRun = await WorkflowRun.findById(runId);
  if (!existingRun) {
    throw new Error(`Workflow run ${runId} not found`);
  }

  if (["success", "failed", "cancelled"].includes(existingRun.status)) {
    return { runId, status: existingRun.status, skipped: true };
  }

  const retryingJob = Number(job.attemptsMade) > 0;
  const claimStatuses = retryingJob ? ["pending", "running"] : ["pending"];
  const run = await WorkflowRun.findOneAndUpdate(
    { _id: runId, status: { $in: claimStatuses } },
    { $set: { status: "running", startedAt: existingRun.startedAt || new Date() } },
    { new: true }
  );
  if (!run) {
    const current = await WorkflowRun.findById(runId).lean();
    return { runId, status: current?.status || "unknown", skipped: true };
  }

  const workflow = await Workflow.findById(workflowId);
  if (!workflow) {
    throw new Error(`Workflow ${workflowId} not found`);
  }

  const effectiveUserId = userId || run.triggeredBy || workflow.createdBy;
  const executionUser = effectiveUserId ? { _id: effectiveUserId } : { _id: run.triggeredBy || workflow.createdBy };

  const result = await executeWorkflowRun({
    workflow,
    user: executionUser,
    run,
    payload: payload || run.triggerPayload || {},
    triggerType: triggerType || run.triggerType || "manual",
    manualTest: false
  });

  return result;
}
