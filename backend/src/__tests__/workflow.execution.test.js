import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";
import Notification from "../models/Notification.js";
import { executeWorkflowAction, executeWorkflowGraph, executeWorkflowJob, executeWorkflowRun, validateWorkflowGraph } from "../services/workflow-execution.service.js";
import { createWorkflowForUser, getWorkflowForUser, runWorkflowForUser, transitionWorkflowStatusForUser } from "../services/workflow.service.js";

const node = (id, kind, config = {}) => ({
  id,
  type: "workflow",
  position: { x: 0, y: 0 },
  data: { kind, config, label: id, executionStatus: "idle" }
});
const edge = (id, source, target, branch) => ({
  id, source, target,
  ...(branch && branch !== "default" ? { sourceHandle: branch } : {}),
  type: "smoothstep",
  data: { branch: branch || "default" }
});
const trigger = () => node("trigger", "trigger", { triggerType: "manual", event: "workflow.manual_triggered", configuration: {} });
const triggerNode = (id) => ({ ...trigger(), id });
const condition = (id = "condition") => node(id, "condition", { field: "status", operator: "equals", value: "true", logic: "AND" });
const action = (id, actionType = "create_notification") => node(id, "action", { actionType, name: id, configuration: {} });

describe("workflow graph validation and execution", () => {
  it("accepts a connected trigger-to-action graph", () => {
    const graph = { nodes: [trigger(), action("notify")], edges: [edge("e1", "trigger", "notify")] };
    expect(validateWorkflowGraph(graph)).toEqual({ valid: true, errors: [] });
  });

  it("returns structured errors for missing triggers, invalid nodes, edges, and configuration", () => {
    const graph = { nodes: [node("unknown", "other"), { ...node("missing-config", "action"), data: { kind: "action" } }], edges: [edge("orphan", "unknown", "absent")] };
    const result = validateWorkflowGraph(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.map((entry) => entry.code)).toEqual(expect.arrayContaining([
      "missing_trigger", "invalid_node_type", "missing_configuration", "invalid_edge_target", "unconnected_node"
    ]));
    expect(result.errors.find((entry) => entry.code === "invalid_edge_target").edgeId).toBe("orphan");
  });

  it("rejects an empty graph and invalid condition configuration", () => {
    const emptyResult = validateWorkflowGraph({ nodes: [], edges: [] });
    expect(emptyResult.errors.map((entry) => entry.code)).toEqual(expect.arrayContaining(["missing_nodes", "missing_trigger"]));

    const invalidCondition = node("condition", "condition", { field: "unsupported", operator: "approx", logic: "AND" });
    const invalidGraph = { nodes: [trigger(), invalidCondition, action("yes"), action("no")], edges: [
      edge("e1", "trigger", "condition"), edge("e2", "condition", "yes", "true"), edge("e3", "condition", "no", "false")
    ] };
    const errors = validateWorkflowGraph(invalidGraph).errors;
    expect(errors.some((entry) => entry.code === "invalid_condition_field" && entry.nodeId === "condition")).toBe(true);
    expect(errors.some((entry) => entry.code === "invalid_condition_operator" && entry.nodeId === "condition")).toBe(true);
    expect(errors.some((entry) => entry.code === "missing_configuration" && entry.nodeId === "condition")).toBe(true);
  });

  it("detects circular dependencies and unreachable nodes", () => {
    const graph = { nodes: [trigger(), action("a"), action("b"), action("orphan")], edges: [
      edge("e1", "trigger", "a"), edge("e2", "a", "b"), edge("e3", "b", "a")
    ] };
    const errors = validateWorkflowGraph(graph).errors;
    expect(errors.some((entry) => entry.code === "circular_dependency")).toBe(true);
    expect(errors.some((entry) => entry.code === "unreachable_node" && entry.nodeId === "orphan")).toBe(true);
  });

  it("rejects multiple triggers and invalid condition branch handles", () => {
    const graph = { nodes: [trigger(), triggerNode("trigger-two"), condition(), action("yes")], edges: [
      edge("e1", "trigger", "condition"), edge("e2", "condition", "yes", "other")
    ] };
    const errors = validateWorkflowGraph(graph).errors;
    expect(errors.some((entry) => entry.code === "multiple_triggers" && entry.nodeId === "trigger-two")).toBe(true);
    expect(errors.some((entry) => entry.code === "invalid_condition_branch" && entry.edgeId === "e2")).toBe(true);
    expect(errors.some((entry) => entry.code === "invalid_condition_branch" && entry.edgeId === "e2")).toBe(true);
  });

  it("accepts a condition with one connected branch and executes only that branch", async () => {
    const graph = { nodes: [trigger(), condition(), action("notify")], edges: [
      edge("e1", "trigger", "condition"), edge("true-edge", "condition", "notify", "true")
    ] };
    expect(validateWorkflowGraph(graph)).toEqual({ valid: true, errors: [] });

    const executed = [];
    const passed = await executeWorkflowGraph({ graph, payload: { status: "true" }, executeAction: async ({ action: current }) => {
      executed.push(current.name); return { status: "success", result: { done: current.name } };
    } });
    expect(passed.status).toBe("success");
    expect(executed).toEqual(["notify"]);

    executed.length = 0;
    const notPassed = await executeWorkflowGraph({ graph, payload: { status: "false" }, executeAction: async ({ action: current }) => {
      executed.push(current.name); return { status: "success", result: {} };
    } });
    expect(notPassed.status).toBe("success");
    expect(executed).toEqual([]);
  });

  it("rejects a condition with no outgoing branch", () => {
    const graph = { nodes: [trigger(), condition()], edges: [edge("e1", "trigger", "condition")] };
    expect(validateWorkflowGraph(graph).errors).toContainEqual(expect.objectContaining({ code: "unconnected_condition", nodeId: "condition" }));
  });

  it("runs action nodes sequentially and records each node result", async () => {
    const graph = { nodes: [trigger(), action("first"), action("second")], edges: [edge("e1", "trigger", "first"), edge("e2", "first", "second")] };
    const order = [];
    const result = await executeWorkflowGraph({ graph, payload: { value: 4 }, executeAction: async ({ action: current, input }) => {
      order.push(current.name);
      return { status: "success", result: { sequence: order.length, passedValue: input.value } };
    } });
    expect(order).toEqual(["first", "second"]);
    expect(result.status).toBe("success");
    expect(result.nodeExecutions.every((entry) => entry.status === "success" && entry.startedAt && entry.completedAt)).toBe(true);
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "second").input.parents.first.sequence).toBe(1);
  });

  it("executes only the selected TRUE branch and marks the other branch skipped", async () => {
    const graph = { nodes: [trigger(), condition(), action("yes"), action("no")], edges: [
      edge("e1", "trigger", "condition"), edge("yes-edge", "condition", "yes", "true"), edge("no-edge", "condition", "no", "false")
    ] };
    const executed = [];
    const result = await executeWorkflowGraph({ graph, payload: { status: true }, executeAction: async ({ action: current }) => {
      executed.push(current.name); return { status: "success", result: { done: current.name } };
    } });
    expect(executed).toEqual(["yes"]);
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "no").status).toBe("skipped");
  });

  it("executes only the selected FALSE branch", async () => {
    const graph = { nodes: [trigger(), condition(), action("yes"), action("no")], edges: [
      edge("e1", "trigger", "condition"), edge("yes-edge", "condition", "yes", "true"), edge("no-edge", "condition", "no", "false")
    ] };
    const executed = [];
    const result = await executeWorkflowGraph({ graph, payload: { status: false }, executeAction: async ({ action: current }) => {
      executed.push(current.name); return { status: "success", result: { done: current.name } };
    } });
    expect(executed).toEqual(["no"]);
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "yes").status).toBe("skipped");
  });

  it("fails a node and does not report success", async () => {
    const graph = { nodes: [trigger(), action("broken"), action("downstream")], edges: [edge("e1", "trigger", "broken"), edge("e2", "broken", "downstream")] };
    const result = await executeWorkflowGraph({ graph, executeAction: async () => ({ status: "failed", error: "action failed" }) });
    expect(result.status).toBe("failed");
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "broken").error).toBe("action failed");
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "downstream").status).toBe("skipped");
  });

  it("enforces per-node execution timeout", async () => {
    const graph = { nodes: [trigger(), action("slow")], edges: [edge("e1", "trigger", "slow")] };
    const result = await executeWorkflowGraph({ graph, nodeTimeoutMs: 10, timeoutMs: 100, executeAction: () => new Promise((resolve) => setTimeout(() => resolve({ status: "success", result: {} }), 50)) });
    expect(result.status).toBe("failed");
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "slow").error).toMatch(/timed out/i);
  });

  it("marks every remaining node skipped after a workflow timeout", async () => {
    const graph = { nodes: [trigger(), action("first"), action("second"), action("third")], edges: [
      edge("e1", "trigger", "first"), edge("e2", "first", "second"), edge("e3", "second", "third")
    ] };
    const result = await executeWorkflowGraph({ graph, timeoutMs: 5, nodeTimeoutMs: 100, executeAction: async () => new Promise((resolve) => setTimeout(() => resolve({ status: "success", result: {} }), 20)) });
    expect(result.status).toBe("failed");
    expect(result.nodeExecutions).toHaveLength(graph.nodes.length);
    expect(result.nodeExecutions.some((entry) => entry.status === "failed")).toBe(true);
    expect(result.nodeExecutions.find((entry) => entry.nodeId === "third").status).toBe("skipped");
  });

  it("resumes successful nodes without executing them again after a retry", async () => {
    const graph = { nodes: [trigger(), action("first"), action("second")], edges: [edge("e1", "trigger", "first"), edge("e2", "first", "second")] };
    let firstCalls = 0; let secondCalls = 0;
    const initial = await executeWorkflowGraph({ graph, executeAction: async ({ action: current }) => {
      if (current.name === "first") { firstCalls += 1; return { status: "success", result: { saved: true } }; }
      secondCalls += 1; return { status: "failed", error: "temporary error" };
    } });
    const retried = await executeWorkflowGraph({ graph, previousExecutions: initial.nodeExecutions, executeAction: async ({ action: current }) => {
      if (current.name === "first") firstCalls += 1;
      else secondCalls += 1;
      return { status: "success", result: { recovered: true } };
    } });
    expect(retried.status).toBe("success");
    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(2);
  });
});

describe("workflow run persistence and authorization", () => {
  let mongo;
  let owner;
  let workspace;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { dbName: "devflowai-workflow-execution-test" });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Workspace.deleteMany({}), Workflow.deleteMany({}), WorkflowRun.deleteMany({}), Notification.deleteMany({})]);
    owner = await User.create({ name: "Workflow Owner", email: "wf-owner@example.com", password: "StrongPass123!", isVerified: true });
    workspace = await Workspace.create({ name: "Workflow Workspace", slug: "workflow-workspace", owner: owner._id });
  });

  it("executes legacy linear workflows without a saved graph", async () => {
    const workflow = await Workflow.create({
      name: "Legacy workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" }, conditions: [],
      actions: [{ name: "Notify", type: "create_notification", configuration: { title: "Legacy action" }, enabled: true }],
      graph: { version: 1, nodes: [], edges: [] }
    });
    const run = await WorkflowRun.create({ workflow: workflow._id, workspace: workspace._id, triggeredBy: owner._id, status: "running", startedAt: new Date() });
    const result = await executeWorkflowRun({ workflow, user: owner, run, payload: {}, triggerType: "manual" });
    expect(result.run.status).toBe("success");
    expect((await WorkflowRun.findById(run._id)).status).toBe("success");
  });

  it("persists actual graph node execution records on the existing workflow run", async () => {
    const workflow = await Workflow.create({
      name: "Graph workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" }, conditions: [], actions: [],
      graph: { version: 1, nodes: [
        trigger(),
        { ...action("notify"), data: { ...action("notify").data, config: { actionType: "create_notification", name: "Notify", configuration: { title: "Graph node ran" } } } }
      ], edges: [edge("trigger-notify", "trigger", "notify")] }
    });
    const run = await WorkflowRun.create({ workflow: workflow._id, workspace: workspace._id, triggeredBy: owner._id, status: "pending", triggerPayload: { source: "test" } });
    const job = { data: { workflowId: workflow._id.toString(), runId: run._id.toString(), userId: owner._id.toString(), payload: { source: "test" }, triggerType: "manual" }, attemptsMade: 0 };
    const result = await executeWorkflowJob(job);
    const savedRun = await WorkflowRun.findById(run._id).lean();
    expect(result.run.status).toBe("success");
    expect(savedRun.nodeExecutions.map((entry) => entry.status)).toEqual(["success", "success"]);
    expect(savedRun.nodeExecutions.find((entry) => entry.nodeId === "notify").output.notificationId).toBeTruthy();
    expect((await executeWorkflowJob(job)).skipped).toBe(true);
  });

  it("saves, reloads, publishes, and executes a task status graph with an unconnected FALSE branch", async () => {
    const graph = { version: 1, nodes: [
      node("trigger", "trigger", { triggerType: "internal", event: "task.status_changed", configuration: {} }),
      node("condition", "condition", { field: "status", operator: "equals", value: "done", logic: "AND" }),
      node("notify", "action", { actionType: "create_notification", name: "Task Completed", configuration: {
        title: "Task Completed", message: "Your task has been completed successfully!", targetUrl: "/dashboard/tasks"
      } })
    ], edges: [edge("trigger-condition", "trigger", "condition"), edge("condition-notify", "condition", "notify", "true")] };
    const created = await createWorkflowForUser(owner, {
      name: "Task completion notification", workspace: workspace._id, status: "draft",
      trigger: { type: "internal", event: "task.status_changed", enabled: true },
      actions: [{ name: "Task Completed", type: "create_notification", configuration: { title: "Task Completed" } }], graph
    });
    const reloaded = await getWorkflowForUser(owner._id, created._id);
    expect(reloaded.graph.edges).toEqual(graph.edges);
    const published = await transitionWorkflowStatusForUser(owner, created._id, "active");
    expect(published.status).toBe("active");

    const run = await WorkflowRun.create({ workflow: created._id, workspace: workspace._id, triggeredBy: owner._id, status: "pending", triggerPayload: { status: "done" } });
    const result = await executeWorkflowJob({ data: {
      workflowId: created._id.toString(), workspaceId: workspace._id.toString(), userId: owner._id.toString(),
      runId: run._id.toString(), payload: { status: "done" }, triggerType: "internal"
    }, attemptsMade: 0 });
    expect(result.run.status).toBe("success");
    expect((await WorkflowRun.findById(run._id)).nodeExecutions.find((entry) => entry.nodeId === "notify").output.notificationId).toBeTruthy();
  });

  it("deduplicates side effects when the same run node is retried", async () => {
    const workflow = await Workflow.create({ name: "Idempotent workflow", workspace: workspace._id, createdBy: owner._id, trigger: { type: "manual", event: "workflow.manual_triggered" } });
    const options = {
      user: owner,
      workflow,
      action: { name: "Notify", type: "create_notification", configuration: { title: "Once" } },
      payload: {},
      idempotencyKey: `${workflow._id}:same-run:notify`
    };
    const first = await executeWorkflowAction(options);
    const second = await executeWorkflowAction(options);
    expect(first.status).toBe("success");
    expect(second.result.reused).toBe(true);
    expect(await Notification.countDocuments({ "metadata.workflowNodeExecutionKey": options.idempotencyKey })).toBe(1);
  });

  it("rejects a run request from a user without workspace access", async () => {
    const outsider = await User.create({ name: "Workflow Outsider", email: "wf-outsider@example.com", password: "StrongPass123!", isVerified: true });
    const workflow = await Workflow.create({
      name: "Private workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" }, actions: [], graph: { version: 1, nodes: [], edges: [] }
    });
    await expect(runWorkflowForUser(outsider, workflow._id, {})).rejects.toMatchObject({ statusCode: 403 });
  });
});
