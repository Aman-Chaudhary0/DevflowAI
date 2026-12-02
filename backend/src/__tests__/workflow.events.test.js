import { jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import Project from "../models/Project.js";
import ProjectMember from "../models/ProjectMember.js";
import Task from "../models/Task.js";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";
import Activity from "../models/Activity.js";
import Notification from "../models/Notification.js";
import { isValidWorkflowEvent } from "../config/workflow-registry.js";

const addWorkflowJob = jest.fn(async () => ({ id: "workflow-event-test-job" }));
jest.unstable_mockModule("../queues/workflow.queue.js", () => ({ addWorkflowJob }));
const { createProjectForUser, updateProjectForUser } = await import("../services/project.service.js");
const { createTaskForUser, updateTaskForUser } = await import("../services/task.service.js");
const { dispatchWorkflowEvent, runWorkflowForUser } = await import("../services/workflow.service.js");
const { executeWorkflowAction } = await import("../services/workflow-execution.service.js");

describe("workflow integrations with project, task, notification and activity systems", () => {
  it("reserves the manual trigger event for explicit manual workflows", () => {
    expect(isValidWorkflowEvent("manual", "workflow.manual_triggered")).toBe(true);
    expect(isValidWorkflowEvent("manual", "project.created")).toBe(false);
    expect(isValidWorkflowEvent("internal", "workflow.manual_triggered")).toBe(false);
  });

  let mongo;
  let owner;
  let outsider;
  let workspace;
  let project;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { dbName: "devflowai-workflow-events-test" });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}), Workspace.deleteMany({}), Project.deleteMany({}), ProjectMember.deleteMany({}),
      Task.deleteMany({}), Workflow.deleteMany({}), WorkflowRun.deleteMany({}), Activity.deleteMany({}), Notification.deleteMany({})
    ]);
    addWorkflowJob.mockClear();
    owner = await User.create({ name: "Workflow Event Owner", email: "events-owner@example.com", password: "StrongPass123!", isVerified: true });
    outsider = await User.create({ name: "Workflow Event Outsider", email: "events-outsider@example.com", password: "StrongPass123!", isVerified: true });
    workspace = await Workspace.create({ name: "Events Workspace", slug: "events-workspace", owner: owner._id });
    project = await Project.create({ name: "Events Project", slug: "events-project", workspace: workspace._id, owner: owner._id });
    await ProjectMember.create({ project: project._id, user: owner._id, role: "owner" });
  });

  async function createWorkflow(event, { targetWorkspace = workspace, targetProject = null, status = "active" } = {}) {
    return Workflow.create({
      name: `${event} workflow`,
      workspace: targetWorkspace._id,
      project: targetProject?._id || null,
      createdBy: owner._id,
      status,
      trigger: { type: "internal", event, enabled: true, configuration: {} },
      graph: { version: 1, nodes: [], edges: [] }
    });
  }

  it("dispatches project created and updated events through the existing queue", async () => {
    const createdWorkflow = await createWorkflow("project.created");
    const created = await createProjectForUser(owner, { name: "Created by Service", slug: "created-by-service" });
    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
    expect(addWorkflowJob.mock.calls[0][1]).toMatchObject({ workflowId: createdWorkflow._id, triggerType: "internal" });
    const createdRun = await WorkflowRun.findOne({ workflow: createdWorkflow._id }).lean();
    expect(createdRun.triggerPayload).toMatchObject({ event: "project.created", projectId: created._id.toString(), workspaceId: workspace._id.toString() });

    const updatedWorkflow = await createWorkflow("project.updated", { targetProject: project });
    await updateProjectForUser(owner, project._id.toString(), { description: "Updated description" });
    expect(addWorkflowJob).toHaveBeenCalledTimes(2);
    expect((await WorkflowRun.findOne({ workflow: updatedWorkflow._id })).triggerPayload.event).toBe("project.updated");
  });

  it("dispatches task created, status changed, and assigned events from actual changes", async () => {
    const createdWorkflow = await createWorkflow("task.created", { targetProject: project });
    const task = await createTaskForUser(owner, { projectId: project._id.toString(), title: "Created task" });
    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
    expect((await WorkflowRun.findOne({ workflow: createdWorkflow._id })).triggerPayload).toMatchObject({
      event: "task.created", taskId: task._id.toString(), status: "todo", projectId: project._id.toString()
    });

    const statusWorkflow = await createWorkflow("task.status_changed", { targetProject: project });
    const assignedWorkflow = await createWorkflow("task.assigned", { targetProject: project });
    await updateTaskForUser(owner, task._id.toString(), { status: "in_progress", assigneeId: owner._id.toString() });
    expect(addWorkflowJob).toHaveBeenCalledTimes(3);
    const statusRun = await WorkflowRun.findOne({ workflow: statusWorkflow._id }).lean();
    expect(statusRun.triggerPayload).toMatchObject({ event: "task.status_changed", previousStatus: "todo", status: "in_progress" });
    const assignedRun = await WorkflowRun.findOne({ workflow: assignedWorkflow._id }).lean();
    expect(assignedRun.triggerPayload).toMatchObject({ event: "task.assigned", assigneeId: owner._id.toString(), previousAssignee: null });
  });

  it("ignores drafts, unrelated workspaces, and unrelated project workflows", async () => {
    const active = await createWorkflow("project.created");
    await createWorkflow("project.created", { status: "draft" });
    await createWorkflow("project.created", { targetProject: new mongoose.Types.ObjectId() });
    const foreignWorkspace = await Workspace.create({ name: "Foreign Workspace", slug: "foreign-workspace", owner: outsider._id });
    await createWorkflow("project.created", { targetWorkspace: foreignWorkspace });

    await dispatchWorkflowEvent({
      event: "project.created", entityId: project._id, projectId: project._id, workspaceId: workspace._id,
      actorId: owner._id, occurredAt: new Date("2026-01-02T00:00:00.000Z"), data: { title: project.name, status: project.status }
    });

    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
    expect(await WorkflowRun.countDocuments({ workflow: active._id })).toBe(1);
    expect(await WorkflowRun.countDocuments()).toBe(1);
  });

  it("does not send manual-trigger workflows through project or task event dispatch", async () => {
    const manualWorkflow = await Workflow.create({
      name: "Explicit only workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered", enabled: true },
      graph: { version: 1, nodes: [], edges: [] }
    });

    await dispatchWorkflowEvent({
      event: "project.created", entityId: project._id, projectId: project._id, workspaceId: workspace._id,
      actorId: owner._id, occurredAt: new Date("2026-03-04T05:06:07.000Z")
    });

    expect(addWorkflowJob).not.toHaveBeenCalled();
    expect(await WorkflowRun.countDocuments({ workflow: manualWorkflow._id })).toBe(0);
  });

  it("deduplicates the same domain event per workflow", async () => {
    const workflow = await createWorkflow("task.created");
    const event = {
      event: "task.created", entityId: new mongoose.Types.ObjectId(), projectId: project._id, workspaceId: workspace._id,
      actorId: owner._id, occurredAt: new Date("2026-02-03T04:05:06.000Z"), data: { title: "One event", status: "todo" }
    };
    await dispatchWorkflowEvent(event);
    await dispatchWorkflowEvent(event);

    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
    expect(await WorkflowRun.countDocuments({ workflow: workflow._id })).toBe(1);
  });

  it("creates authorized notifications and workflow activity entries idempotently", async () => {
    const workflow = await createWorkflow("task.created", { targetProject: project });
    const task = await Task.create({ title: "Activity target", project: project._id, workspace: workspace._id, createdBy: owner._id });
    const notificationOptions = {
      user: owner,
      workflow,
      action: { name: "Notify", type: "create_notification", configuration: { recipient: owner._id.toString(), title: "Workflow notice" } },
      payload: { projectId: project._id.toString() },
      idempotencyKey: "event-run:notification-node"
    };
    const first = await executeWorkflowAction(notificationOptions);
    const duplicate = await executeWorkflowAction(notificationOptions);
    expect(first.status).toBe("success");
    expect(duplicate.result.reused).toBe(true);
    expect(await Notification.countDocuments({ "metadata.workflowNodeExecutionKey": notificationOptions.idempotencyKey })).toBe(1);

    const activityOptions = {
      ...notificationOptions,
      action: { name: "Activity", type: "create_activity", configuration: { action: "workflow_task_event" } },
      payload: { type: "task", taskId: task._id.toString(), projectId: project._id.toString() },
      idempotencyKey: "event-run:activity-node"
    };
    expect((await executeWorkflowAction(activityOptions)).status).toBe("success");
    expect((await executeWorkflowAction(activityOptions)).result.reused).toBe(true);
    expect(await Activity.countDocuments({ "metadata.workflowNodeExecutionKey": activityOptions.idempotencyKey })).toBe(1);
    expect(await Activity.findOne({ "metadata.workflowNodeExecutionKey": activityOptions.idempotencyKey }).lean()).toMatchObject({
      entityType: "task", entityId: activityOptions.payload.taskId, project: project._id
    });
  });

  it("rejects notification recipients outside the project and does not recurse on its own writes", async () => {
    const workflow = await createWorkflow("task.created", { targetProject: project });
    const failed = await executeWorkflowAction({
      user: owner, workflow,
      action: { name: "Private notification", type: "create_notification", configuration: { recipient: outsider._id.toString() } },
      payload: { projectId: project._id.toString() }, idempotencyKey: "event-run:blocked-recipient"
    });
    expect(failed.status).toBe("failed");
    expect(failed.error).toMatch(/project/i);
    expect(await Notification.countDocuments()).toBe(0);

    const anotherProject = await Project.create({ name: "Other Events Project", slug: "other-events-project", workspace: workspace._id, owner: owner._id });
    await ProjectMember.create({ project: anotherProject._id, user: owner._id, role: "owner" });
    const crossProject = await executeWorkflowAction({
      user: owner, workflow,
      action: { name: "Cross-project activity", type: "create_activity", configuration: {} },
      payload: { type: "project", projectId: anotherProject._id.toString(), entityId: anotherProject._id.toString() },
      idempotencyKey: "event-run:cross-project"
    });
    expect(crossProject.status).toBe("failed");
    expect(crossProject.error).toMatch(/does not match/i);
    expect(await Activity.countDocuments()).toBe(0);

    const unauthorizedActor = await executeWorkflowAction({
      user: outsider, workflow,
      action: { name: "Unauthorized activity", type: "create_activity", configuration: {} },
      payload: { projectId: project._id.toString() }, idempotencyKey: "event-run:unauthorized-actor"
    });
    expect(unauthorizedActor.status).toBe("failed");
    expect(unauthorizedActor.error).toMatch(/member/i);
    expect(await Activity.countDocuments()).toBe(0);
    // Domain dispatch is called only by project/task services, never by these actions.
    expect(addWorkflowJob).not.toHaveBeenCalled();
  });

  it("keeps manual execution and legacy workflows available", async () => {
    const workflow = await Workflow.create({
      name: "Manual legacy workflow", workspace: workspace._id, createdBy: owner._id, status: "active",
      trigger: { type: "manual", event: "workflow.manual_triggered" }, actions: [], graph: { version: 1, nodes: [], edges: [] }
    });
    const response = await runWorkflowForUser(owner, workflow._id.toString(), { payload: { source: "run-now-regression" } });
    expect(response.run.status).toBe("pending");
    expect(addWorkflowJob).toHaveBeenCalledTimes(1);
    expect(addWorkflowJob.mock.calls[0][1]).toMatchObject({ triggerType: "manual", payload: { source: "run-now-regression" } });
  });
});
