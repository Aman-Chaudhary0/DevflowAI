import { jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";
import Notification from "../models/Notification.js";

const addWorkflowJob = jest.fn(async () => ({ id: "workflow-retry-test-job" }));
jest.unstable_mockModule("../queues/workflow.queue.js", () => ({ addWorkflowJob }));
const {
  createWorkflowForUser,
  deleteWorkflowForUser,
  getWorkflowDefinitionHash,
  getWorkflowRunForUser,
  listWorkflowRunsForUser,
  retryWorkflowRunForUser,
  transitionWorkflowStatusForUser,
  updateWorkflowForUser
} = await import("../services/workflow.service.js");
const { executeWorkflowRun } = await import("../services/workflow-execution.service.js");

const triggerNode = {
  id: "trigger", type: "workflow", position: { x: 0, y: 0 },
  data: { kind: "trigger", config: { triggerType: "manual", event: "workflow.manual_triggered", configuration: {} } }
};
const actionNode = {
  id: "notify", type: "workflow", position: { x: 0, y: 100 },
  data: { kind: "action", config: { actionType: "create_notification", name: "Notify", configuration: {} } }
};
const completedNode = (nodeId, nodeType) => ({
  nodeId, nodeType, status: "success", input: {}, output: { reusedValue: nodeId }, error: "",
  startedAt: new Date("2026-01-01T00:00:00.000Z"), completedAt: new Date("2026-01-01T00:00:00.010Z"), duration: 10
});

describe("workflow manual retry reliability", () => {
  let mongo;
  let owner;
  let workspace;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { dbName: "devflowai-workflow-retry-test" });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Workspace.deleteMany({}), Workflow.deleteMany({}), WorkflowRun.deleteMany({}), Notification.deleteMany({})]);
    addWorkflowJob.mockClear();
    owner = await User.create({ name: "Retry Owner", email: "retry-owner@example.com", password: "StrongPass123!", isVerified: true });
    workspace = await Workspace.create({ name: "Retry Workspace", slug: "retry-workspace", owner: owner._id });
  });

  async function createFailedRun() {
    const workflow = await Workflow.create({
      name: "Retry workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" },
      graph: { version: 1, nodes: [triggerNode, actionNode], edges: [{ id: "e1", source: "trigger", target: "notify", data: { branch: "default" } }] }
    });
    const definitionHash = getWorkflowDefinitionHash(await Workflow.findById(workflow._id).lean());
    const run = await WorkflowRun.create({
      workflow: workflow._id, workspace: workspace._id, triggeredBy: owner._id,
      status: "failed", error: "A later node failed", triggerPayload: { source: "test" },
      workflowDefinitionHash: definitionHash,
      nodeExecutions: [completedNode("trigger", "trigger"), completedNode("notify", "action"), {
        nodeId: "later", nodeType: "action", status: "failed", input: {}, output: null,
        error: "failure", startedAt: new Date(), completedAt: new Date(), duration: 0
      }]
    });
    return { workflow, run, definitionHash };
  }

  it("reuses successful graph nodes on retry when the saved definition is unchanged", async () => {
    const { workflow, run, definitionHash } = await createFailedRun();
    const response = await retryWorkflowRunForUser(owner, workflow._id.toString(), run._id.toString());
    const retryRun = await WorkflowRun.findById(response.run.id).lean();

    expect(retryRun.workflowDefinitionHash).toBe(definitionHash);
    expect(String(retryRun.retryOf)).toBe(String(run._id));
    expect(retryRun.nodeExecutions.map((node) => node.nodeId)).toEqual(["trigger", "notify"]);
    expect(retryRun.nodeExecutions.every((node) => node.status === "success")).toBe(true);
    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
  });

  it("does not reuse prior successful nodes after the workflow definition changes", async () => {
    const { workflow, run } = await createFailedRun();
    workflow.graph.nodes[1].data.config.name = "Changed notification";
    workflow.markModified("graph");
    await workflow.save();

    const response = await retryWorkflowRunForUser(owner, workflow._id.toString(), run._id.toString());
    const retryRun = await WorkflowRun.findById(response.run.id).lean();

    expect(retryRun.workflowDefinitionHash).not.toBe(run.workflowDefinitionHash);
    expect(retryRun.nodeExecutions).toEqual([]);
  });

  it("does not repeat a successful legacy notification when retrying a later failure", async () => {
    const workflow = await Workflow.create({
      name: "Legacy retry", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" },
      actions: [
        { name: "Notify", type: "create_notification", configuration: { title: "Once" }, enabled: true },
        { name: "Slack", type: "slack_notification", configuration: { webhookUrl: "https://hooks.slack.test/example" }, enabled: true }
      ],
      graph: { version: 1, nodes: [], edges: [] }
    });
    const run = await WorkflowRun.create({
      workflow: workflow._id, workspace: workspace._id, triggeredBy: owner._id,
      status: "running", startedAt: new Date(), workflowDefinitionHash: getWorkflowDefinitionHash(await Workflow.findById(workflow._id).lean())
    });
    const firstResult = await executeWorkflowRun({ workflow, user: owner, run, payload: {}, triggerType: "manual" });
    expect(firstResult.run.status).toBe("failed");
    expect(await Notification.countDocuments()).toBe(1);

    const response = await retryWorkflowRunForUser(owner, workflow._id.toString(), run._id.toString());
    await WorkflowRun.updateOne({ _id: response.run.id }, { $set: { status: "running", startedAt: new Date() } });
    const retryRun = await WorkflowRun.findById(response.run.id);
    const secondResult = await executeWorkflowRun({ workflow, user: owner, run: retryRun, payload: {}, triggerType: "retry" });

    expect(secondResult.run.status).toBe("failed");
    expect(await Notification.countDocuments()).toBe(1);
    expect((await WorkflowRun.findById(response.run.id)).actionResults[0].status).toBe("success");
  });

  it("supports workflow CRUD, publish/pause, scoped run history, and cascading run deletion", async () => {
    const workflow = await createWorkflowForUser(owner, {
      name: "Lifecycle workflow",
      workspace: workspace._id.toString(),
      trigger: { type: "manual", event: "workflow.manual_triggered", configuration: {}, enabled: true },
      graph: { version: 1, nodes: [triggerNode], edges: [] }
    });
    expect(workflow.status).toBe("draft");

    const edited = await updateWorkflowForUser(owner, workflow._id.toString(), { description: "Saved edit" });
    expect(edited.description).toBe("Saved edit");
    expect((await transitionWorkflowStatusForUser(owner, workflow._id.toString(), "active")).status).toBe("active");
    expect((await transitionWorkflowStatusForUser(owner, workflow._id.toString(), "paused")).status).toBe("paused");

    const run = await WorkflowRun.create({ workflow: workflow._id, workspace: workspace._id, triggeredBy: owner._id, status: "success" });
    const history = await listWorkflowRunsForUser(owner._id, workflow._id.toString(), {});
    expect(history.total).toBe(1);
    expect((await getWorkflowRunForUser(owner._id, workflow._id.toString(), run._id.toString()))._id.toString()).toBe(run._id.toString());

    const outsider = await User.create({ name: "History Outsider", email: "history-outsider@example.com", password: "StrongPass123!", isVerified: true });
    await expect(getWorkflowRunForUser(outsider._id, workflow._id.toString(), run._id.toString())).rejects.toMatchObject({ statusCode: 403 });

    const deleted = await deleteWorkflowForUser(owner, workflow._id.toString());
    expect(deleted.deleted).toBe(true);
    expect(await WorkflowRun.countDocuments({ workflow: workflow._id })).toBe(0);
  });
});
