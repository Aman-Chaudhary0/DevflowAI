"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import { ConfirmDialog, EmptyState, PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const tabs = ["General", "Git", "Notifications", "Danger Zone"];
const notificationOptions = [
  ["email", "Email notifications", "Receive project updates by email"],
  ["deployments", "Deployment alerts", "Know when deployments succeed or fail"],
  ["reviews", "Pull request reviews", "Get notified when a review is requested"],
  ["tasks", "Task assignments", "Get notified when you are assigned a task"]
];

function unwrapProject(response) {
  return response?.data?.project || response?.project || null;
}

export default function ProjectSettingsPage() {
  const { projectId } = useParams();
  const router = useRouter();
  const [project, setProject] = useState(null);
  const [tab, setTab] = useState("General");
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [archiveDialog, setArchiveDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState("private");
  const [repository, setRepository] = useState({ provider: "none", name: "", url: "", defaultBranch: "main" });
  const [notifications, setNotifications] = useState({});

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError("");
    try {
      const nextProject = unwrapProject(await api.projects.get(projectId));
      if (!nextProject) throw new Error("This project could not be found or you do not have access to it.");
      setProject(nextProject);
      setName(nextProject.name || "");
      setDescription(nextProject.description || "");
      setVisibility(nextProject.visibility || "private");
      setRepository({ provider: "none", name: "", url: "", defaultBranch: "main", ...(nextProject.repository || {}) });
      setNotifications(nextProject.settings?.notifications || {});
    } catch (err) {
      setProject(null);
      setError(err?.message || "Unable to load project settings.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { loadProject(); }, [loadProject]);

  async function saveSettings(payload, message) {
    setSaving(true);
    try {
      const response = await api.projects.update(projectId, payload);
      const updatedProject = unwrapProject(response);
      if (updatedProject) setProject(updatedProject);
      toast(message, "success");
    } catch (err) {
      toast(err?.message || "Could not save project settings.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function archiveProject() {
    setSaving(true);
    try {
      await api.projects.archive(projectId);
      toast("Project archived", "success");
      setArchiveDialog(false);
      router.push("/dashboard/projects");
    } catch (err) {
      toast(err?.message || "Could not archive this project.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject() {
    setSaving(true);
    try {
      await api.projects.delete(projectId);
      toast("Project deleted", "success");
      setDeleteDialog(false);
      router.push("/dashboard/projects");
    } catch (err) {
      toast(err?.message || "Could not delete this project.", "error");
      setSaving(false);
    }
  }

  if (loading) {
    return <>
      <PageHeader title="Project Settings" subtitle="Loading project settings…" />
      <div className="stat-card project-settings-loading"><LoaderCircle size={18} className="project-settings-spinner" /> Loading settings</div>
    </>;
  }

  if (!project) {
    return <EmptyState icon={AlertTriangle} title="Project unavailable" description={error || "This project could not be loaded."} action="Back to projects" onAction={() => router.push("/dashboard/projects")} />;
  }

  return <>
    <Crumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: project.name, href: `/dashboard/projects/${projectId}` }, { label: "Settings" }]} />
    <PageHeader title="Project Settings" subtitle={`Manage ${project.name}`} />

    <div className="tab-bar project-settings-tabs" role="tablist" aria-label="Project settings">
      {tabs.map((item) => <button key={item} role="tab" aria-selected={tab === item} className={`tab-item ${tab === item ? "active" : ""}`} onClick={() => setTab(item)} type="button">{item}</button>)}
    </div>

    {tab === "General" && <form className="stat-card project-settings-card" onSubmit={(event) => { event.preventDefault(); saveSettings({ name: name.trim(), description: description.trim(), visibility }, "Project settings saved"); }}>
      <div className="project-settings-heading"><h2>General settings</h2><p className="muted">Update your project details and who can access it.</p></div>
      <div className="dash-grid-2 project-settings-grid">
        <label className="form-field"><span>Project name</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required /></label>
        <label className="form-field"><span>Project slug</span><input className="input" value={project.slug || ""} readOnly /></label>
      </div>
      <label className="form-field"><span>Description</span><textarea className="textarea" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={4} placeholder="What is this project for?" /></label>
      <label className="form-field"><span>Visibility</span><select className="input" value={visibility} onChange={(event) => setVisibility(event.target.value)}>{["private", "internal", "public"].map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select><small className="muted">Controls who can discover and access this project.</small></label>
      <div className="project-settings-actions"><button className="btn btn-primary" disabled={saving} type="submit">{saving ? "Saving…" : "Save changes"}</button></div>
    </form>}

    {tab === "Git" && <form className="stat-card project-settings-card" onSubmit={(event) => { event.preventDefault(); saveSettings({ repository: { ...repository, name: repository.name.trim(), url: repository.url.trim(), defaultBranch: repository.defaultBranch.trim() || "main" } }, "Git settings saved"); }}>
      <div className="project-settings-heading"><h2>Git configuration</h2><p className="muted">Set the repository details used by this project.</p></div>
      <label className="form-field"><span>Provider</span><select className="input" value={repository.provider} onChange={(event) => setRepository((current) => ({ ...current, provider: event.target.value }))}>{[["none", "Not connected"], ["github", "GitHub"], ["gitlab", "GitLab"], ["bitbucket", "Bitbucket"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="form-field"><span>Repository name</span><input className="input" value={repository.name} onChange={(event) => setRepository((current) => ({ ...current, name: event.target.value }))} maxLength={120} placeholder="owner/repository" /></label>
      <label className="form-field"><span>Repository URL</span><input className="input" type="url" value={repository.url} onChange={(event) => setRepository((current) => ({ ...current, url: event.target.value }))} maxLength={500} placeholder="https://github.com/owner/repository" /></label>
      <label className="form-field"><span>Default branch</span><input className="input" value={repository.defaultBranch} onChange={(event) => setRepository((current) => ({ ...current, defaultBranch: event.target.value }))} maxLength={80} required /></label>
      <div className="project-settings-actions"><button className="btn btn-primary" disabled={saving} type="submit">{saving ? "Saving…" : "Save Git settings"}</button></div>
    </form>}

    {tab === "Notifications" && <form className="stat-card project-settings-card" onSubmit={(event) => { event.preventDefault(); saveSettings({ settings: { notifications } }, "Notification preferences saved"); }}>
      <div className="project-settings-heading"><h2>Notification preferences</h2><p className="muted">Choose which project updates you want to receive.</p></div>
      <div className="project-settings-notifications">{notificationOptions.map(([key, label, detail]) => <label className="project-settings-toggle" key={key}><span><strong>{label}</strong><small className="muted">{detail}</small></span><input type="checkbox" checked={notifications[key] ?? true} onChange={(event) => setNotifications((current) => ({ ...current, [key]: event.target.checked }))} /></label>)}</div>
      <div className="project-settings-actions"><button className="btn btn-primary" disabled={saving} type="submit">{saving ? "Saving…" : "Save preferences"}</button></div>
    </form>}

    {tab === "Danger Zone" && <section className="stat-card project-settings-card project-settings-danger">
      <div className="project-settings-heading"><h2>Danger zone</h2><p className="muted">These actions change the project’s availability or permanently remove it.</p></div>
      <div className="project-settings-danger-row"><div><strong>Archive project</strong><p className="muted">Hide this project from active views. You can restore it later.</p></div><button className="btn btn-outline" disabled={saving} onClick={() => setArchiveDialog(true)} type="button">Archive project</button></div>
      <div className="project-settings-danger-row"><div><strong>Delete project</strong><p className="muted">Permanently delete this project and its data. This cannot be undone.</p></div><button className="btn btn-outline project-settings-delete" disabled={saving} onClick={() => setDeleteDialog(true)} type="button">Delete project</button></div>
    </section>}

    <ConfirmDialog open={deleteDialog} title="Delete project?" description="This permanently deletes the project and its data. This action cannot be undone." confirmLabel={saving ? "Deleting…" : "Delete project"} danger onConfirm={deleteProject} onCancel={() => !saving && setDeleteDialog(false)} />
    <ConfirmDialog open={archiveDialog} title="Archive project?" description="The project will be hidden from active views. You can restore it later." confirmLabel={saving ? "Archiving…" : "Archive project"} onConfirm={archiveProject} onCancel={() => !saving && setArchiveDialog(false)} />
  </>;
}
