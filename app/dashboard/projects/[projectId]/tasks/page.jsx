"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Plus, X } from "lucide-react";
import { PageHeader, EmptyState, SkeletonCard, StatCard, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";
import { connectRealtime } from "@/lib/realtime";

export default function ProjectTasksPage() {
  const params = useParams();
  const projectId = params?.projectId;
  const [tasks, setTasks] = useState(null);
  const [view, setView] = useState('board');
  const [projectName, setProjectName] = useState("Project tasks");
  const [showCreate, setShowCreate] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const [newTask, setNewTask] = useState({ title: "", description: "", priority: "medium", status: "todo", dueDate: "", labels: "" });

  const loadTasks = useCallback(async () => {
    try {
      const response = await api.tasks.list({ projectId, page: 1, limit: 100 });
      const rows = response?.data?.tasks || response?.tasks || [];
      const labels = { todo: "Todo", blocked: "Backlog", in_progress: "In Progress", review: "Review", done: "Done" };
      setTasks(rows.map((task) => ({
        id: String(task._id), title: task.title, description: task.description || "", status: labels[task.status] || "Todo",
        priority: task.priority ? task.priority[0].toUpperCase() + task.priority.slice(1) : "Medium",
        assignee: task.assignee?.name || "Unassigned",
        due: task.dueDate ? new Date(task.dueDate).toLocaleDateString() : "No due date"
      })));
    } catch (error) {
      setTasks([]);
      toast(error.message || "Unable to load project tasks", "error");
    }
  }, [projectId]);

  useEffect(() => { loadTasks(); }, [loadTasks]);
  useEffect(() => {
    if (!projectId) return;
    let ignore = false;
    api.projects.get(projectId).then((response) => {
      const project = response?.data?.project || response?.project;
      if (!ignore && project?.name) setProjectName(project.name);
    }).catch(() => {});
    return () => { ignore = true; };
  }, [projectId]);

  const createTask = async (event) => {
    event.preventDefault();
    const title = newTask.title.trim();
    if (!title) {
      setFormError("Enter a task title.");
      return;
    }
    setCreating(true);
    setFormError("");
    try {
      await api.tasks.create({
        title,
        description: newTask.description.trim(),
        projectId,
        status: newTask.status,
        priority: newTask.priority,
        dueDate: newTask.dueDate || undefined,
        labels: newTask.labels ? newTask.labels.split(",").map((label) => label.trim()).filter(Boolean) : []
      });
      setNewTask({ title: "", description: "", priority: "medium", status: "todo", dueDate: "", labels: "" });
      setShowCreate(false);
      await loadTasks();
      toast("Task created", "success");
    } catch (error) {
      setFormError(error?.message || "Unable to create task.");
    } finally {
      setCreating(false);
    }
  };
  useEffect(() => {
    const socket = connectRealtime();
    const refresh = (event) => {
      if (String(event?.projectId || "") === String(projectId)) loadTasks();
    };
    const events = ["task.created", "task.updated", "task.deleted", "task.comment.created"];
    events.forEach((event) => socket.on(event, refresh));
    socket.on("connect", loadTasks);
    return () => {
      events.forEach((event) => socket.off(event, refresh));
      socket.off("connect", loadTasks);
    };
  }, [projectId, loadTasks]);

  return (
    <div>
      <Crumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: projectName, href: `/dashboard/projects/${projectId}` }, { label: "Tasks" }]} />
      <PageHeader title="Project Tasks" subtitle={`${projectId} — project specific tasks`}>
        <button className="btn btn-primary" onClick={() => { setFormError(""); setShowCreate(true); }} type="button"><Plus size={16} /> Add Task</button>
      </PageHeader>

      <div className="grid grid-cols-4 gap-4 mt-6">
        <StatCard label="Total" value={tasks?.length ?? '—'} delta="active items" trend="neutral" />
        <StatCard label="In progress" value={tasks ? tasks.filter((t) => t.status === 'In Progress').length : '—'} delta="current work" trend="up" />
        <StatCard label="Backlog" value={tasks ? tasks.filter((t) => t.status === 'Backlog').length : '—'} delta="queued" trend="neutral" />
        <StatCard label="High priority" value={tasks ? tasks.filter((t) => t.priority === 'High').length : '—'} delta="urgent" trend="up" />
      </div>

      <div className="card p-4 mt-6 border border-(--border)" style={{ background: "linear-gradient(180deg, rgba(59,130,246,0.06), transparent 22%), var(--card)" }}>
        <div className="flex justify-between items-center gap-3 mb-4 flex-wrap">
          <div className="flex gap-2">
            <button className={`btn ${view==='board'?'btn-primary':'btn-ghost'}`} onClick={() => setView('board')} type="button">Board</button>
            <button className={`btn ${view==='list'?'btn-primary':'btn-ghost'}`} onClick={() => setView('list')} type="button">List</button>
          </div>
          <span className="badge">Route aware project context</span>
        </div>

        {tasks === null ? (
          <SkeletonCard />
        ) : tasks.length === 0 ? (
          <EmptyState title="No tasks yet" description="Create the first task for this project to start tracking work." action="Add Task" onAction={() => { setFormError(""); setShowCreate(true); }} />
        ) : view === 'board' ? (
          <div className="project-task-board">
            {['Backlog','Todo','In Progress','Review','Done'].map((col) => (
              <section key={col} className="card project-task-column">
                <div className="project-task-column-header">
                  <div className="font-semibold">{col}</div>
                  <span className="badge">{tasks.filter(t => t.status === col || (col==='Backlog' && t.status==='Backlog')).length}</span>
                </div>
                <div className="project-task-column-list">
                  {tasks.filter(t => t.status === col || (col==='Backlog' && t.status==='Backlog')).map(t => (
                    <article key={t.id} className="card project-task-item">
                      <div className="project-task-item-title">{t.title}</div>
                      {t.description && <p className="project-task-item-description">{t.description}</p>}
                      <div className="muted text-xs mt-1">{t.assignee} • {t.due}</div>
                      <div className="flex gap-2 mt-3 flex-wrap">
                        <span className="badge">{t.priority}</span>
                        <button className="btn btn-ghost h-8 px-3 text-xs" onClick={() => setSelectedTask(t)} type="button">View task</button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table w-full" style={{ minWidth: 900 }}>
              <thead><tr><th>Title</th><th>Status</th><th>Priority</th><th>Assignee</th><th>Due</th></tr></thead>
              <tbody>
                {tasks.map(t => (
                  <tr key={t.id}><td className="font-medium">{t.title}</td><td>{t.status}</td><td>{t.priority}</td><td>{t.assignee}</td><td>{t.due}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && <div className="dialog-overlay" onClick={() => !creating && setShowCreate(false)}>
        <section className="dialog project-task-create-dialog" role="dialog" aria-modal="true" aria-labelledby="project-task-create-title" onClick={(event) => event.stopPropagation()}>
          <header className="project-task-create-header"><div><h2 id="project-task-create-title">Add project task</h2><p className="muted">Create a task in {projectName}.</p></div><button className="icon-btn" aria-label="Close" onClick={() => !creating && setShowCreate(false)} type="button"><X size={17} /></button></header>
          <form className="project-task-create-form" onSubmit={createTask}>
            {formError && <p className="project-task-create-error" role="alert">{formError}</p>}
            <label className="form-field"><span>Task title</span><input className="input" autoFocus maxLength={200} value={newTask.title} onChange={(event) => setNewTask((current) => ({ ...current, title: event.target.value }))} placeholder="What needs to be done?" required /></label>
            <label className="form-field"><span>Project</span><input className="input" value={projectName} readOnly aria-readonly="true" /></label>
            <label className="form-field"><span>Description <small className="muted">(optional)</small></span><textarea className="textarea" rows={4} maxLength={5000} value={newTask.description} onChange={(event) => setNewTask((current) => ({ ...current, description: event.target.value }))} placeholder="Add more detail for your team" /></label>
            <div className="project-task-create-fields">
              <label className="form-field"><span>Priority</span><select className="input" value={newTask.priority} onChange={(event) => setNewTask((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
              <label className="form-field"><span>Status</span><select className="input" value={newTask.status} onChange={(event) => setNewTask((current) => ({ ...current, status: event.target.value }))}><option value="todo">To Do</option><option value="in_progress">In Progress</option><option value="review">In Review</option><option value="blocked">Blocked</option></select></label>
              <label className="form-field"><span>Due date <small className="muted">(optional)</small></span><input className="input" type="date" value={newTask.dueDate} onChange={(event) => setNewTask((current) => ({ ...current, dueDate: event.target.value }))} /></label>
            </div>
            <label className="form-field"><span>Labels <small className="muted">(optional)</small></span><input className="input" maxLength={400} value={newTask.labels} onChange={(event) => setNewTask((current) => ({ ...current, labels: event.target.value }))} placeholder="backend, ui, research" /></label>
            <footer className="project-task-create-actions"><button className="btn btn-ghost" disabled={creating} onClick={() => setShowCreate(false)} type="button">Cancel</button><button className="btn btn-primary" disabled={creating || !newTask.title.trim()} type="submit"><Plus size={15} /> {creating ? "Creating…" : "Create task"}</button></footer>
          </form>
        </section>
      </div>}
      {selectedTask && <div className="dialog-overlay" onClick={() => setSelectedTask(null)}>
        <section className="dialog project-task-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="project-task-detail-title" onClick={(event) => event.stopPropagation()}>
          <header className="project-task-create-header"><div><span className="badge">{selectedTask.status}</span><h2 id="project-task-detail-title">{selectedTask.title}</h2></div><button className="icon-btn" aria-label="Close" onClick={() => setSelectedTask(null)} type="button"><X size={17} /></button></header>
          <div className="project-task-detail-meta"><span>Priority <strong>{selectedTask.priority}</strong></span><span>Assignee <strong>{selectedTask.assignee}</strong></span><span>Due date <strong>{selectedTask.due}</strong></span></div>
          <div className="project-task-detail-description">{selectedTask.description || <span className="muted">No description provided.</span>}</div>
          <footer className="project-task-create-actions"><button className="btn btn-outline" onClick={() => setSelectedTask(null)} type="button">Close</button></footer>
        </section>
      </div>}
    </div>
  );
}
