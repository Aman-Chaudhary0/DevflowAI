"use client";

import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Background, Handle, Position, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertTriangle, Loader2, Play, Power } from "lucide-react";
import { ConfirmDialog, EmptyState, PageHeader, StatCard, StatusBadge, toast } from "@/components/dashboard-ui";
import { Crumb, Drawer } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

function WorkflowGraphNode({ data }) {
  const color = data.kind === "trigger" ? "var(--primary)" : data.kind === "condition" ? "#d97706" : "#8b5cf6";
  return <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, minWidth: 210, color: "var(--fg)", boxShadow: "0 6px 18px rgba(0,0,0,.12)" }}>
    {data.kind !== "trigger" && <Handle type="target" position={Position.Top} />}
    <div style={{ padding: "10px 13px", borderBottom: "1px solid var(--border)", color, fontSize: 11, textTransform: "uppercase", fontWeight: 700 }}>{data.kind}</div>
    <div style={{ padding: "12px 13px", fontWeight: 600, maxWidth: 240, overflowWrap: "anywhere" }}>{data.label || `Untitled ${data.kind}`}</div>
    {data.kind !== "action" && <Handle type="source" position={Position.Bottom} />}
    {data.kind === "condition" && <><Handle id="true" type="source" position={Position.Right} style={{ top: "35%", background: "#10b981" }} /><Handle id="false" type="source" position={Position.Right} style={{ top: "70%", background: "#ef4444" }} /></>}
  </div>;
}

const workflowNodeTypes = { workflow: WorkflowGraphNode };

export default function WorkflowDetails() {
  const router = useRouter();
  const { id } = useParams();
  const [tab, setTab] = useState("Overview");
  const [workflow, setWorkflow] = useState(null);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runLoading, setRunLoading] = useState(false);
  const [disable, setDisable] = useState(false);
  const [selectedRun, setSelectedRun] = useState(null);

  const loadWorkflow = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.workflows.get(id);
      const item = res?.data?.workflow || res?.workflow || null;
      setWorkflow(item);
      const runsRes = await api.workflows.runs.list(id, { page: 1, limit: 20 });
      const currentRuns = runsRes?.data?.runs || runsRes?.runs || [];
      setRuns(currentRuns);
      setSelectedRun((selected) => selected ? currentRuns.find((run) => run._id === selected._id) || selected : null);
    } catch (error) {
      toast(error.message || "Unable to load workflow", "error");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) loadWorkflow();
  }, [id, loadWorkflow]);

  useEffect(() => {
    if (!runs.some((run) => ["pending", "running"].includes(String(run.status).toLowerCase()))) return undefined;
    const timer = setInterval(async () => {
      try {
        const response = await api.workflows.runs.list(id, { page: 1, limit: 20 });
        const currentRuns = response?.data?.runs || response?.runs || [];
        setRuns(currentRuns);
        setSelectedRun((selected) => selected ? currentRuns.find((run) => run._id === selected._id) || selected : null);
      } catch { /* Keep the last known run state if a poll fails. */ }
    }, 1500);
    return () => clearInterval(timer);
  }, [id, runs]);

  const statusSummary = useMemo(() => {
    if (!runs.length) return { total: 0, success: 0, failed: 0 };
    return {
      total: runs.length,
      success: runs.filter((run) => String(run.status).toLowerCase() === "success").length,
      failed: runs.filter((run) => String(run.status).toLowerCase() === "failed").length
    };
  }, [runs]);

  const toggleStatus = async () => {
    if (!workflow) return;
    try {
      const nextStatus = workflow.status === "active" ? "paused" : "active";
      const res = await api.workflows.setStatus(workflow._id, nextStatus);
      const nextWorkflow = res?.data?.workflow || res?.workflow;
      if (nextWorkflow) setWorkflow(nextWorkflow);
      toast(`Workflow ${nextStatus === "active" ? "enabled" : "paused"}.`, "info");
    } catch (error) {
      toast(error.message || "Unable to update workflow status", "error");
    }
  };

  const runNow = async () => {
    if (!workflow) return;
    try {
      setRunLoading(true);
      const res = await api.workflows.run(workflow._id, { triggerType: "manual", payload: { source: "dashboard" } });
      const run = res?.data?.run || res?.run || null;
      if (run) {
        const queuedRun = { ...run, _id: run._id || run.id, status: run.status || "pending" };
        setSelectedRun(queuedRun);
        setRuns((items) => [queuedRun, ...items.filter((item) => item._id !== queuedRun._id)]);
      }
      toast("Workflow run queued.", "info");
    } catch (error) {
      toast(error.message || "Unable to run workflow", "error");
    } finally {
      setRunLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="card p-5 mt-4">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  if (!workflow) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Workflow not found"
        description="This workflow link is unavailable. Return to the workflows list and open another item."
        action="Back to workflows"
        onAction={() => router.push("/dashboard/workflows")}
      />
    );
  }

  const logs = runs[0]?.logs || [];
  const hasSavedGraph = workflow.graph?.nodes?.length > 0;
  const overviewNodes = !hasSavedGraph
    ? [
      { id: "legacy-trigger", kind: "trigger", label: workflow.trigger?.event || "Manual trigger" },
      ...(workflow.conditions || []).map((condition, index) => ({ id: `legacy-condition-${index}`, kind: "condition", label: `${condition.field} ${condition.operator} ${condition.value ?? ""}` })),
      ...(workflow.actions || []).map((action, index) => ({ id: `legacy-action-${index}`, kind: "action", label: action.name }))
    ]
    : [];

  const pauseAction = workflow?.status === "active";
  const confirmTitle = pauseAction ? "Pause this workflow?" : "Enable this workflow?";
  const confirmDescription = pauseAction
    ? "Automatic executions will stop until you enable it again."
    : "This workflow will resume automatic executions when enabled.";
  const confirmLabel = pauseAction ? "Pause" : "Enable";

  return (
    <div>
      <Crumb items={["Dashboard", "Workflows", workflow.name]} />
      <PageHeader title={workflow.name} subtitle={`${workflow.project?.name || workflow.project || "Project"} · last run ${workflow.lastRunAt ? new Date(workflow.lastRunAt).toLocaleString() : "never"}`}>
        <Link className="btn btn-outline" href={`/dashboard/workflows/create?id=${workflow._id}`}>Edit workflow</Link>
        <button className="btn btn-primary" onClick={runNow} type="button" disabled={runLoading || workflow.status !== "active"}>
          <Play size={15} /> {runLoading ? "Running..." : "Run Now"}
        </button>
        <button className="btn btn-outline" onClick={() => setDisable(true)} type="button">
          <Power size={15} />
          {workflow.status === "active" ? "Pause" : "Enable"}
        </button>
      </PageHeader>

      <div className="dash-grid-4 mt-6">
        <StatCard label="Status" value={workflow.status || "draft"} />
        <StatCard label="Total runs" value={workflow.totalRuns || statusSummary.total || 0} />
        <StatCard label="Successful" value={statusSummary.success || workflow.successfulRuns || 0} />
        <StatCard label="Failed" value={statusSummary.failed || workflow.failedRuns || 0} />
      </div>

      <section className="card p-5 mt-6">
        <div
          className="tabs"
          role="group"
          aria-label="Workflow details sections"
          style={{ display: "flex", gap: 22, overflowX: "auto", borderBottom: "1px solid var(--border)", marginBottom: 20 }}
        >
          {[
            "Overview",
            "Runs",
            "Logs",
            "Configuration",
            "Activity"
          ].map((x) => (
            <button
              className={`tab ${tab === x ? "active" : ""}`}
              onClick={() => setTab(x)}
              key={x}
              type="button"
              aria-pressed={tab === x}
              style={{
                flex: "0 0 auto",
                padding: "10px 2px",
                color: tab === x ? "var(--primary)" : "var(--muted)",
                background: "transparent",
                borderBottom: tab === x ? "2px solid var(--primary)" : "2px solid transparent",
                fontSize: 13,
                fontWeight: tab === x ? 600 : 500,
                lineHeight: 1.4,
                whiteSpace: "nowrap",
                cursor: "pointer"
              }}
            >
              {x}
            </button>
          ))}
        </div>

        {tab === "Overview" && (
          hasSavedGraph ? (
            <div className="workflow-canvas" style={{ display: "block", padding: 0, height: "min(68vh, 680px)", minHeight: 420 }}>
              <ReactFlowProvider>
                <ReactFlow
                  nodes={workflow.graph.nodes.map((node) => ({ ...node, type: node.type || "workflow" }))}
                  edges={workflow.graph.edges.map((edge) => ({
                    ...edge,
                    label: edge.label || ((edge.sourceHandle || edge.data?.branch) === "true" ? "TRUE" : (edge.sourceHandle || edge.data?.branch) === "false" ? "FALSE" : undefined)
                  }))}
                  nodeTypes={workflowNodeTypes}
                  nodesDraggable={false}
                  nodesConnectable={false}
                  elementsSelectable={false}
                  fitView
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="var(--border)" gap={20} />
                </ReactFlow>
              </ReactFlowProvider>
            </div>
          ) : (
            <div className="workflow-canvas">
              {overviewNodes.map((node, i) => (
                <div key={`${node.id}-${i}`}>
                  <div className="workflow-node">
                    <small>{node.kind}</small>
                    <b>{node.label}</b>
                  </div>
                  {i < 3 && <div className="workflow-line">↓</div>}
                </div>
              ))}
            </div>
          )
        )}

        {tab === "Runs" && (
          <table className="data-table mt-4">
            <thead>
              <tr>
                <th>Run ID</th>
                <th>Started</th>
                <th>Duration</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">No runs yet.</td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run._id}>
                    <td>{run._id?.slice(-8) || "n/a"}</td>
                    <td>{run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"}</td>
                    <td>{run.duration ? `${run.duration}ms` : "—"}</td>
                    <td>
                      <StatusBadge status={String(run.status || "pending").toLowerCase()} />
                    </td>
                    <td>
                      <button className="btn btn-ghost" onClick={() => setSelectedRun(run)} type="button">
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === "Logs" && (
          <pre className="terminal-panel mt-4">{logs.map((entry) => `[${new Date(entry.timestamp || Date.now()).toLocaleTimeString()}] ${entry.message}`).join("\n") || "No logs available."}</pre>
        )}

        {tab === "Configuration" && (
          <div className="mt-4 muted">
            Trigger: {workflow.trigger?.event || "workflow.manual_triggered"}
            <br />
            Condition: {workflow.conditions?.[0] ? `${workflow.conditions[0].field} ${workflow.conditions[0].operator}` : "No conditions"}
            <br />
            Actions: {workflow.actions?.length ? workflow.actions.map((action) => action.name).join(", ") : "No actions configured"}
            <br />
            Created by: {workflow.createdBy?.name || "System"}
          </div>
        )}
      </section>

      <Drawer open={!!selectedRun} title="Workflow run" onClose={() => setSelectedRun(null)}>
        {selectedRun ? (
          <div>
            <p>
              <b>{selectedRun._id}</b><br />
              Trigger: {selectedRun.triggerType || "manual"}<br />
              Status: {selectedRun.status || "pending"}<br />
              Started: {selectedRun.startedAt ? new Date(selectedRun.startedAt).toLocaleString() : "—"}<br />
              Duration: {selectedRun.duration ? `${selectedRun.duration}ms` : "—"}<br />
              {selectedRun.error ? <>Error: {selectedRun.error}<br /></> : null}
            </p>
            {selectedRun.status === "failed" && <button className="btn btn-outline" type="button" onClick={async () => {
              try {
                const response = await api.workflows.runs.retry(workflow._id, selectedRun._id);
                const retryRun = response?.data?.run || response?.run;
                if (!retryRun) throw new Error("Retry was not queued.");
                const queuedRetry = { ...retryRun, _id: retryRun._id || retryRun.id, status: retryRun.status || "pending" };
                setSelectedRun(queuedRetry);
                setRuns((items) => [queuedRetry, ...items.filter((item) => item._id !== queuedRetry._id)]);
                toast("Workflow retry queued.", "info");
              } catch (error) { toast(error.message || "Unable to retry workflow", "error"); }
            }}>Retry run</button>}
            <h3>Node executions</h3>
            {selectedRun.nodeExecutions?.length ? selectedRun.nodeExecutions.map((node) => <details key={node.nodeId} style={{ borderTop: "1px solid var(--border)", padding: "10px 0" }}>
              <summary><StatusBadge status={node.status} /> {node.nodeId} · {node.nodeType} · {node.duration || 0}ms</summary>
              {node.error ? <p role="alert">{node.error}</p> : null}
              <strong>Input</strong><pre className="terminal-panel">{JSON.stringify(node.input, null, 2)}</pre>
              <strong>Output</strong><pre className="terminal-panel">{JSON.stringify(node.output, null, 2)}</pre>
            </details>) : <p className="muted">No node execution data is available for this run.</p>}
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={disable}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        danger={pauseAction}
        onConfirm={() => {
          setDisable(false);
          toggleStatus();
        }}
        onCancel={() => setDisable(false)}
      />
    </div>
  );
}
