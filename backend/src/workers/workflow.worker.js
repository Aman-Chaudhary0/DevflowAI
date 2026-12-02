import { Worker } from "bullmq";
import { connectDB } from "../config/db.js";
import { connectQueueRedis, getWorkerRedisClient } from "../config/redis.js";
import { WORKFLOW_QUEUE_NAME, WORKFLOW_JOB_TIMEOUT_MS, WORKFLOW_WORKER_CONCURRENCY } from "../queues/workflow.queue.js";
import { executeWorkflowJob } from "../services/workflow-execution.service.js";
import Workflow from "../models/Workflow.js";
import WorkflowRun from "../models/WorkflowRun.js";

export async function startWorkflowWorker() {
  await connectDB();
  await connectQueueRedis({ failOnError: true });

  const worker = new Worker(
    WORKFLOW_QUEUE_NAME,
    async (job) => executeWorkflowJob(job),
    {
      connection: getWorkerRedisClient(),
      concurrency: WORKFLOW_WORKER_CONCURRENCY,
      lockDuration: Math.max(WORKFLOW_JOB_TIMEOUT_MS, 30000)
    }
  );

  worker.on("completed", (job) => {
    console.log(`[worker] completed workflow run ${job.data?.runId}`);
  });

  worker.on("failed", (job, err) => {
    console.error(`[worker] workflow run ${job?.data?.runId || "unknown"} failed: ${err?.message || "unknown error"}`);
    if (job?.data?.runId && Number(job.attemptsMade) >= Number(job.opts?.attempts || 1)) {
      void (async () => {
        const completedAt = new Date();
        const snapshot = await WorkflowRun.findById(job.data.runId).lean();
        if (!snapshot) return;
        const run = await WorkflowRun.findOneAndUpdate(
          { _id: job.data.runId, status: { $in: ["pending", "running"] } },
          { $set: {
            status: "failed",
            completedAt,
            duration: Math.max(0, completedAt - new Date(snapshot.startedAt || completedAt)),
            startedAt: snapshot.startedAt || completedAt,
            error: err?.message || "Workflow worker failed after exhausting retries",
            nodeExecutions: snapshot.nodeExecutions?.map((node) => node.status === "running" ? {
              ...node,
              status: "failed",
              error: err?.message || "Worker stopped while this node was running",
              completedAt,
              duration: Math.max(0, completedAt - new Date(node.startedAt || completedAt))
            } : node) || []
          } },
          { new: false }
        );
        if (run) {
          await Workflow.findByIdAndUpdate(run.workflow, {
            $set: { lastRunAt: completedAt },
            $inc: { totalRuns: 1, failedRuns: 1 }
          });
        }
      })().catch((failure) => console.error(`[worker] could not persist final workflow failure: ${failure.message}`));
    }
  });

  worker.on("error", (err) => {
    console.error(`[worker] worker error: ${err?.message || "unknown error"}`);
  });

  return worker;
}
