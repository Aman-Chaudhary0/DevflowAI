"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ReactFlow, addEdge, Background, Controls, Handle, MiniMap, Position, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Copy, Play, Plus, Save, Send, Trash2, Workflow } from "lucide-react";
import { PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const TRIGGERS = [
  ["manual", "workflow.manual_triggered"],
  ["internal", "project.created"], ["internal", "project.updated"],
  ["internal", "task.created"], ["internal", "task.status_changed"], ["internal", "task.assigned"]
];
const ACTIONS = ["create_notification", "create_activity"];
const OPERATORS = ["equals", "not_equals", "greater_than", "less_than", "contains", "does_not_contain", "exists", "does_not_exist"];
const uid = () => `node-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

function WorkflowNode({ data, selected }) {
  const color = data.kind === "trigger" ? "var(--primary)" : data.kind === "condition" ? "#d97706" : "#8b5cf6";
  return <div style={{ background: "var(--card)", border: `1px solid ${selected ? color : "var(--border)"}`, borderRadius: 12, minWidth: 210, color: "var(--fg)", boxShadow: "0 6px 18px rgba(0,0,0,.12)" }}>
    {data.kind !== "trigger" && <Handle type="target" position={Position.Top} />}
    <div style={{ padding: "10px 13px", borderBottom: "1px solid var(--border)", color, fontSize: 11, textTransform: "uppercase", fontWeight: 700 }}>{data.kind}</div>
    <div style={{ padding: "12px 13px", fontWeight: 600, maxWidth: 240, overflowWrap: "anywhere" }}>{data.label || `Untitled ${data.kind}`}</div>
    {data.kind !== "action" && <Handle type="source" position={Position.Bottom} />}
    {data.kind === "condition" && <><Handle id="true" type="source" position={Position.Right} style={{ top: "35%", background: "#10b981" }} /><Handle id="false" type="source" position={Position.Right} style={{ top: "70%", background: "#ef4444" }} /></>}
  </div>;
}
const nodeTypes = { workflow: WorkflowNode };

function makeNode(kind, position, configuration = {}) {
  const id = uid();
  const defaults = kind === "trigger" ? { triggerType: "manual", event: "workflow.manual_triggered", configuration: {} }
    : kind === "condition" ? { field: "branch", operator: "equals", value: "main", logic: "AND" }
      : { actionType: "create_notification", configuration: {} };
  const config = { ...defaults, ...configuration };
  const label = kind === "trigger" ? config.event : kind === "condition" ? `${config.field} ${config.operator} ${config.value ?? ""}` : config.name || config.actionType;
  return { id, type: "workflow", position, data: { kind, config, label, executionStatus: "idle" } };
}

function WorkflowBuilder() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workflowId = searchParams.get("id");
  const { screenToFlowPosition } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [projects, setProjects] = useState([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState("");
  const [status, setStatus] = useState("draft");
  const [loading, setLoading] = useState(Boolean(workflowId));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [testRunning, setTestRunning] = useState(false);
  const [configurationText, setConfigurationText] = useState("{}");

  const selected = nodes.find((node) => node.id === selectedId);
  const nodeTypesCount = useMemo(() => nodes.reduce((acc, node) => ({ ...acc, [node.data.kind]: (acc[node.data.kind] || 0) + 1 }), {}), [nodes]);

  useEffect(() => {
    setConfigurationText(JSON.stringify(selected?.data.config.configuration || {}, null, 2));
  }, [selectedId, selected?.data.config.configuration]);

  useEffect(() => {
    let alive = true;
    api.projects.list({ page: 1, limit: 50, sortBy: "updatedAt", sortOrder: "desc" }).then((res) => {
      if (alive) setProjects(res?.data?.projects || res?.projects || []);
    }).catch(() => { if (alive) setProjects([]); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!workflowId) {
      setName("Untitled workflow");
      const initialTrigger = makeNode("trigger", { x: 120, y: 80 });
      setNodes([initialTrigger]);
      setSelectedId(initialTrigger.id);
      setLoaded(true);
      setLoading(false);
      return;
    }
    let alive = true;
    api.workflows.get(workflowId).then((res) => {
      if (!alive) return;
      const workflow = res?.data?.workflow || res?.workflow;
      if (!workflow) throw new Error("Workflow not found");
      setName(workflow.name || "Untitled workflow"); setDescription(workflow.description || "");
      setProject(workflow.project?._id || workflow.project || ""); setStatus(workflow.status || "draft");
      if (workflow.graph?.nodes?.length) {
        const graphNodes = workflow.graph.nodes.map((node) => ({ ...node, type: "workflow", data: { ...node.data, executionStatus: "idle" } }));
        setNodes(graphNodes);
        setSelectedId(graphNodes[0]?.id || null);
        setEdges(workflow.graph.edges || []);
      } else {
        const migrated = [makeNode("trigger", { x: 160, y: 50 }, { triggerType: workflow.trigger?.type || "manual", event: workflow.trigger?.event || "workflow.manual_triggered", configuration: workflow.trigger?.configuration || {} })];
        (workflow.conditions || []).forEach((condition) => migrated.push(makeNode("condition", { x: 160, y: migrated.length * 170 + 70 }, condition)));
        (workflow.actions || []).forEach((action) => migrated.push(makeNode("action", { x: 160, y: migrated.length * 170 + 70 }, { ...action, actionType: action.type })));
        setNodes(migrated);
        setSelectedId(migrated[0]?.id || null);
        setEdges(migrated.slice(1).map((node, index) => ({ id: `migration-${index}`, source: migrated[index].id, target: node.id, type: "smoothstep", animated: false })));
      }
      setLoaded(true);
    }).catch((error) => toast(error.message || "Unable to load workflow", "error")).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [workflowId, setNodes, setEdges]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const connect = useCallback((connection) => {
    setEdges((current) => addEdge({ ...connection, id: uid(), type: "smoothstep", animated: false, data: { branch: connection.sourceHandle || "default" } }, current));
    setDirty(true);
  }, [setEdges]);

  const addNode = (kind) => {
    const index = nodes.length;
    const node = makeNode(kind, { x: 100 + (index % 2) * 280, y: 80 + Math.floor(index / 2) * 190 });
    setNodes((current) => [...current, node]); setSelectedId(node.id); setDirty(true);
  };

  const updateSelected = (updates) => {
    setNodes((current) => current.map((node) => {
      if (node.id !== selectedId) return node;
      const config = { ...node.data.config, ...updates };
      const label = node.data.kind === "trigger" ? config.event : node.data.kind === "condition" ? `${config.field} ${config.operator} ${config.value ?? ""}` : config.name || config.actionType;
      return { ...node, data: { ...node.data, config, label } };
    }));
    setDirty(true);
  };

  const removeSelected = () => {
    setNodes((current) => current.filter((node) => node.id !== selectedId));
    setEdges((current) => current.filter((edge) => edge.source !== selectedId && edge.target !== selectedId));
    setSelectedId(null); setDirty(true);
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const copy = { ...selected, id: uid(), position: { x: selected.position.x + 50, y: selected.position.y + 50 }, data: { ...selected.data, config: { ...selected.data.config }, executionStatus: "idle" } };
    setNodes((current) => [...current, copy]); setSelectedId(copy.id); setDirty(true);
  };

  const buildPayload = (nextStatus) => {
    const triggerNodes = nodes.filter((node) => node.data.kind === "trigger");
    const conditionNodes = nodes.filter((node) => node.data.kind === "condition");
    const actionNodes = nodes.filter((node) => node.data.kind === "action");
    if (!name.trim() || name.trim().length < 2) throw new Error("Enter a workflow name with at least 2 characters.");
    if (triggerNodes.length !== 1) throw new Error("A workflow must have exactly one trigger node.");
    if (!nodes.every((node) => node.id && node.data?.kind && node.data?.config && Number.isFinite(node.position?.x) && Number.isFinite(node.position?.y))) throw new Error("Every node needs an id, configuration, and valid position.");
    if (edges.some((edge) => !nodes.some((node) => node.id === edge.source) || !nodes.some((node) => node.id === edge.target))) throw new Error("Remove connections that point to deleted nodes.");
    if (new Set(nodes.map((node) => node.id)).size !== nodes.length || new Set(edges.map((edge) => edge.id)).size !== edges.length) throw new Error("Node and connection ids must be unique.");
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const outgoing = new Map(nodes.map((node) => [node.id, []]));
    edges.forEach((edge) => outgoing.get(edge.source)?.push(edge.target));
    const visiting = new Set(); const visited = new Set();
    const hasCycle = (id) => {
      if (visiting.has(id)) return true;
      if (visited.has(id)) return false;
      visiting.add(id);
      for (const target of outgoing.get(id) || []) if (hasCycle(target)) return true;
      visiting.delete(id); visited.add(id); return false;
    };
    if (nodes.some((node) => hasCycle(node.id))) throw new Error("Connections cannot contain a circular path.");
    if (edges.some((edge) => nodeById.get(edge.source)?.data.kind === "action")) throw new Error("Action nodes cannot have outgoing connections.");
    if (edges.some((edge) => nodeById.get(edge.target)?.data.kind === "trigger")) throw new Error("Connections cannot lead into a trigger node.");
    const trigger = triggerNodes[0].data.config;
    const [triggerType, event] = TRIGGERS.find((item) => item[0] === trigger.triggerType && item[1] === trigger.event) || [];
    if (!triggerType) throw new Error("Select a supported trigger event.");
    const conditions = conditionNodes.map((node) => ({ field: node.data.config.field, operator: node.data.config.operator, value: node.data.config.value, logic: node.data.config.logic || "AND" }));
    const actions = actionNodes.map((node) => ({ name: node.data.config.name || node.data.config.actionType, type: node.data.config.actionType, configuration: node.data.config.configuration || {}, enabled: true, timeout: 60000 }));
    if (conditionNodes.some((node) => !node.data.config.field || !OPERATORS.includes(node.data.config.operator))) throw new Error("Configure every condition node before saving.");
    if (actionNodes.some((node) => !ACTIONS.includes(node.data.config.actionType))) throw new Error("Select a supported action for every action node.");
    const graph = { version: 1, nodes: nodes.map((node) => ({ ...node, data: { ...node.data, executionStatus: "idle" } })), edges: edges.map((edge) => ({ ...edge, data: { ...(edge.data || {}), branch: edge.sourceHandle || edge.data?.branch || "default" } })) };
    return { name: name.trim(), description, project: project || null, status: nextStatus, trigger: { type: triggerType, event, configuration: trigger.configuration || {}, enabled: true }, conditions, actions, graph };
  };

  const save = async (publish = false) => {
    setSaving(true);
    try {
      const payload = buildPayload(publish ? "active" : status === "active" ? "active" : "draft");
      const res = workflowId ? await api.workflows.update(workflowId, payload) : await api.workflows.create(payload);
      const workflow = res?.data?.workflow || res?.workflow;
      if (!workflow?._id) throw new Error("Workflow save did not return a workflow id.");
      setStatus(workflow.status || payload.status); setDirty(false);
      toast(publish ? "Workflow published." : "Workflow saved.", "success");
      if (!workflowId) router.replace(`/dashboard/workflows/create?id=${workflow._id}`);
    } catch (error) { toast(error.message || "Unable to save workflow", "error"); }
    finally { setSaving(false); }
  };

  const testWorkflow = async () => {
    if (!workflowId) { toast("Save this workflow before running a test.", "info"); return; }
    setTestRunning(true);
    try {
      const res = await api.workflows.run(workflowId, { manualTest: true, triggerType: "manual_test", payload: { source: "workflow_builder" } });
      const run = res?.data?.run || res?.run;
      if (!run) throw new Error("The server did not return a workflow run.");
      toast(`Test run queued (${run.id || run._id || "run"}).`, "info");
    } catch (error) { toast(error.message || "Unable to test workflow", "error"); }
    finally { setTestRunning(false); }
  };

  const dragNode = (event, kind) => {
    event.dataTransfer.setData("application/devflow-node", kind);
    event.dataTransfer.effectAllowed = "move";
  };
  const dropNode = (event) => {
    event.preventDefault();
    const kind = event.dataTransfer.getData("application/devflow-node");
    if (!["trigger", "condition", "action"].includes(kind)) return;
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const node = makeNode(kind, position);
    setNodes((current) => [...current, node]); setSelectedId(node.id); setDirty(true);
  };

  if (loading || !loaded) return <div className="card p-5 mt-4">Loading workflow…</div>;
  return <div>
    <Crumb items={["Dashboard", "Workflows", workflowId ? "Edit" : "Create"]} />
    <PageHeader title={workflowId ? "Edit Workflow" : "Create Workflow"} subtitle="Build a workflow by connecting triggers, conditions, and actions.">
      <button className="btn btn-outline" onClick={testWorkflow} type="button" disabled={testRunning}><Play size={15} /> {testRunning ? "Queueing…" : "Test Workflow"}</button>
      <button className="btn btn-outline" onClick={() => save(false)} type="button" disabled={saving}><Save size={15} /> Save Draft</button>
      <button className="btn btn-primary" onClick={() => save(true)} type="button" disabled={saving}><Send size={15} /> Publish</button>
    </PageHeader>
    <div className="workflow-layout mt-6" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 310px", gap: 18 }}>
      <section className="card" style={{ minWidth: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", gap: 10, padding: 14, borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
          <button className="btn btn-outline" draggable onDragStart={(event) => dragNode(event, "trigger")} onClick={() => addNode("trigger")} type="button"><Plus size={14} /> Trigger</button>
          <button className="btn btn-outline" draggable onDragStart={(event) => dragNode(event, "condition")} onClick={() => addNode("condition")} type="button"><Plus size={14} /> Condition</button>
          <button className="btn btn-outline" draggable onDragStart={(event) => dragNode(event, "action")} onClick={() => addNode("action")} type="button"><Plus size={14} /> Action</button>
          <span className="muted" style={{ marginLeft: "auto", alignSelf: "center", fontSize: 12 }}>{nodes.length} nodes · {edges.length} connections</span>
        </div>
        <div style={{ height: "min(68vh, 680px)", minHeight: 420 }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={(changes) => { onNodesChange(changes); if (changes.getByType("position").some((change) => change.dragging === false)) setDirty(true); }} onEdgesChange={(changes) => { onEdgesChange(changes); setDirty(true); }} onConnect={connect} onNodeClick={(_, node) => setSelectedId(node.id)} onPaneClick={() => setSelectedId(null)} onNodesDelete={() => setDirty(true)} onEdgesDelete={() => setDirty(true)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={dropNode} fitView deleteKeyCode={["Backspace", "Delete"]}>
            <Background color="var(--border)" gap={20} /><Controls /><MiniMap nodeColor={(node) => node.data.kind === "trigger" ? "#3b82f6" : node.data.kind === "condition" ? "#d97706" : "#8b5cf6"} />
          </ReactFlow>
        </div>
      </section>
      <aside style={{ display: "grid", alignContent: "start", alignSelf: "start", gap: 14 }}>
        <section className="card p-5">
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Workflow settings</h2>
          <label className="block">Name<input className="input w-full mt-2" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></label>
          <label className="block mt-4">Description<textarea className="input w-full mt-2" value={description} onChange={(e) => { setDescription(e.target.value); setDirty(true); }} /></label>
          <label className="block mt-4">Project<select className="input w-full mt-2" value={project} onChange={(e) => { setProject(e.target.value); setDirty(true); }}><option value="">No project</option>{projects.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
          <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>Status: {status} · {nodeTypesCount.trigger || 0} trigger · {nodeTypesCount.condition || 0} conditions · {nodeTypesCount.action || 0} actions</p>
        </section>
        {selected ? <section className="card p-5">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}><h2 style={{ margin: 0, fontSize: 16 }}>Configure {selected.data.kind}</h2><button className="btn btn-ghost" title="Duplicate node" onClick={duplicateSelected} type="button"><Copy size={15} /></button></div>
          {selected.data.kind === "trigger" && <>
            <label className="block mt-4">Trigger event<select className="input w-full mt-2" value={`${selected.data.config.triggerType}|${selected.data.config.event}`} onChange={(e) => { const [triggerType, event] = e.target.value.split("|"); updateSelected({ triggerType, event }); }}>
              {TRIGGERS.map(([type, event]) => <option key={event} value={`${type}|${event}`}>{type === "manual" ? "Manual trigger (explicit only)" : event}</option>)}
            </select></label>
            {selected.data.config.triggerType === "manual" && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>This workflow runs only when someone clicks Run Now. Project and task events will not start it.</p>}
          </>}
          {selected.data.kind === "condition" && <>
            <label className="block mt-4">Field<input className="input w-full mt-2" value={selected.data.config.field || ""} onChange={(e) => updateSelected({ field: e.target.value })} /></label>
            <label className="block mt-3">Operator<select className="input w-full mt-2" value={selected.data.config.operator} onChange={(e) => updateSelected({ operator: e.target.value })}>{OPERATORS.map((op) => <option key={op}>{op}</option>)}</select></label>
            <label className="block mt-3">Value<input className="input w-full mt-2" value={selected.data.config.value ?? ""} onChange={(e) => updateSelected({ value: e.target.value })} /></label>
            <label className="block mt-3">Combine with<select className="input w-full mt-2" value={selected.data.config.logic || "AND"} onChange={(e) => updateSelected({ logic: e.target.value })}><option>AND</option><option>OR</option></select></label>
            <p className="muted" style={{ fontSize: 12 }}>Connect the right-side green output for true, or red output for false.</p>
          </>}
          {selected.data.kind === "action" && <>
            <label className="block mt-4">Action<select className="input w-full mt-2" value={selected.data.config.actionType} onChange={(e) => updateSelected({ actionType: e.target.value })}>{ACTIONS.map((action) => <option key={action}>{action}</option>)}</select></label>
            <label className="block mt-3">Display name<input className="input w-full mt-2" value={selected.data.config.name || ""} onChange={(e) => updateSelected({ name: e.target.value })} /></label>
            <label className="block mt-3">Configuration (JSON)<textarea className="input w-full mt-2" rows={5} value={configurationText} onChange={(e) => { setConfigurationText(e.target.value); try { updateSelected({ configuration: JSON.parse(e.target.value) }); } catch { setDirty(true); } }} /></label>
          </>}
          <button className="btn btn-outline mt-4" onClick={removeSelected} type="button"><Trash2 size={15} /> Delete node</button>
        </section> : <section className="card p-5 muted"><Workflow size={18} /> Select a node to configure it.</section>}
        {dirty && <p role="status" className="muted" style={{ fontSize: 12, margin: 0 }}>Unsaved changes</p>}
      </aside>
    </div>
  </div>;
}

export default function CreateWorkflow() {
  return <Suspense fallback={<div className="card p-5 mt-4">Loading workflow builder…</div>}><ReactFlowProvider><WorkflowBuilder /></ReactFlowProvider></Suspense>;
}
