"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, CheckCircle2, ChevronLeft, ChevronRight, FolderOpen, Github, Plus, Rocket, X } from "lucide-react";
import { PageHeader, toast } from "@/components/dashboard-ui";
import { api } from "@/lib/api";

const steps = ["Basic Info", "Technology", "Repository", "Team", "Review"];

const techOptions = [
  { label: "React", color: "#61dafb" }, { label: "Next.js", color: "#e5e7eb" },
  { label: "Vue", color: "#42b883" }, { label: "Node.js", color: "#339933" },
  { label: "Express", color: "#e5e7eb" }, { label: "MongoDB", color: "#47a248" },
  { label: "PostgreSQL", color: "#336791" }, { label: "Docker", color: "#2496ed" },
  { label: "Redis", color: "#dc382d" }, { label: "TypeScript", color: "#3178c6" },
  { label: "Python", color: "#3776ab" }, { label: "FastAPI", color: "#009688" }
];

const colorOptions = ["#3b82f6", "#8b5cf6", "#ec4899", "#f59e0b", "#06b6d4", "#22c55e", "#ef4444", "#f97316"];

const roleOptions = ["Admin", "Developer", "Viewer"];

const slugify = (value) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CreateProjectPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [repositories, setRepositories] = useState([]);
  const [repositoriesLoading, setRepositoriesLoading] = useState(false);
  const [repositoriesError, setRepositoriesError] = useState("");
  const [selectedRepositoryId, setSelectedRepositoryId] = useState("");
  const [repositoryLoadAttempt, setRepositoryLoadAttempt] = useState(0);

  const [form, setForm] = useState({
    name: "", slug: "", description: "", color: "#3b82f6",
    tech: [], repo: "empty", branch: "main",
    invites: [{ email: "", role: "Developer" }]
  });

  useEffect(() => {
    if (step !== 2 || form.repo !== "github") return;
    let current = true;
    setRepositoriesLoading(true);
    setRepositoriesError("");
    api.github.repositories({ page: 1, perPage: 100 })
      .then((response) => {
        if (!current) return;
        const rows = response?.data?.repositories || response?.repositories || [];
        if (!Array.isArray(rows)) throw new Error("GitHub returned an invalid repository list.");
        setRepositories(rows);
        setSelectedRepositoryId((currentId) => rows.some((repo) => String(repo.id) === currentId) ? currentId : "");
      })
      .catch((error) => {
        if (!current) return;
        setRepositoriesError(typeof error?.message === "string" ? error.message : "Unable to load GitHub repositories.");
      })
      .finally(() => { if (current) setRepositoriesLoading(false); });
    return () => { current = false; };
  }, [step, form.repo, repositoryLoadAttempt]);

  function update(key, value) {
    setForm((prev) => key === "name"
      ? { ...prev, name: value, slug: slugify(value) }
      : { ...prev, [key]: value });
  }

  function goToNextStep() {
    if (step === 0) {
      if (form.name.trim().length < 2) return toast("Project name must be at least 2 characters.", "warning");
      if (slugify(form.slug).length < 2) return toast("Project slug must have at least 2 letters or numbers.", "warning");
    }
    if (step === 2 && form.repo === "github" && !selectedRepository) {
      return toast("Choose a GitHub repository before continuing.", "warning");
    }
    if (step === 2 && !form.branch.trim()) return toast("Enter a default branch name.", "warning");
    if (step === 3) {
      const invalidInvite = form.invites.find((invite) => invite.email.trim() && !emailPattern.test(invite.email.trim()));
      if (invalidInvite) return toast(`Enter a valid email address for ${invalidInvite.email}.`, "warning");
    }
    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  function toggleTech(t) {
    setForm((prev) => ({
      ...prev,
      tech: prev.tech.includes(t) ? prev.tech.filter((x) => x !== t) : [...prev.tech, t]
    }));
  }

  function addInvite() {
    setForm((prev) => ({ ...prev, invites: [...prev.invites, { email: "", role: "Developer" }] }));
  }

  function updateInvite(i, key, value) {
    setForm((prev) => {
      const invites = [...prev.invites];
      invites[i] = { ...invites[i], [key]: value };
      return { ...prev, invites };
    });
  }

  function removeInvite(i) {
    setForm((prev) => ({ ...prev, invites: prev.invites.filter((_, idx) => idx !== i) }));
  }

  async function handleCreate() {
    if (loading) return;
    const name = form.name.trim();
    const slug = slugify(form.slug);
    if (name.length < 2 || slug.length < 2) {
      setStep(0);
      toast("Enter a valid project name and slug before creating the project.", "warning");
      return;
    }
    if (form.repo === "github" && !selectedRepository) {
      setStep(2);
      toast("Choose a connected GitHub repository before creating the project.", "warning");
      return;
    }
    const invalidInvite = form.invites.find((invite) => invite.email.trim() && !emailPattern.test(invite.email.trim()));
    if (invalidInvite) {
      setStep(3);
      toast(`Enter a valid email address for ${invalidInvite.email}.`, "warning");
      return;
    }
    setLoading(true);

    try {
      const payload = {
        name: form.name.trim(),
        slug,
        description: form.description.trim(),
        visibility: "private",
        status: "active",
        repository: {
          provider: form.repo === "github" ? "github" : "none",
          name: form.repo === "github" ? selectedRepository?.fullName || selectedRepository?.name || "" : "",
          url: form.repo === "github" ? selectedRepository?.url || "" : "",
          defaultBranch: form.branch.trim() || selectedRepository?.defaultBranch || "main"
        },
        settings: {
          color: form.color,
          techStack: form.tech
        }
      };

      const response = await api.projects.create(payload);
      const createdProject = response?.data?.project || response?.project;

      if (!createdProject?._id) {
        throw new Error("Project was created but the server did not return a project id.");
      }

      const invites = form.invites.filter((invite) => invite.email.trim());
      const inviteResults = await Promise.allSettled(invites.map((invite) => api.invitations.createProject(createdProject._id, {
        email: invite.email.trim(),
        role: invite.role === "Admin" ? "admin" : invite.role === "Viewer" ? "viewer" : "editor",
      })));
      const failedInvites = inviteResults.filter((result) => result.status === "rejected").length;

      setSuccess(true);
      toast(failedInvites ? `Project created. ${failedInvites} invitation${failedInvites === 1 ? "" : "s"} could not be sent.` : "Project created successfully", failedInvites ? "warning" : "success");
      setTimeout(() => router.push(`/dashboard/projects/${createdProject._id}`), 800);
    } catch (error) {
      toast(typeof error?.message === "string" ? error.message : "Unable to create project", "error");
    } finally {
      setLoading(false);
    }
  }

  const selectedRepository = repositories.find((repository) => String(repository.id) === selectedRepositoryId);

  if (success) {
    return (
      <div className="grid place-items-center min-h-[60vh]">
        <div className="text-center flex flex-col items-center gap-5">
          <div className="w-20 h-20 rounded-3xl grid place-items-center" style={{ background: "color-mix(in srgb, var(--success) 15%, transparent)", color: "var(--success)" }}>
            <CheckCircle2 size={40} />
          </div>
          <div>
            <h2 className="m-0 mb-2" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Project Created!</h2>
            <p className="muted m-0">Redirecting to your new project...</p>
          </div>
          <div className="spinner" style={{ borderColor: "var(--border)", borderTopColor: "var(--primary)" }} />
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Create Project" subtitle="Set up your new workspace in a few steps." />

      {/* Wizard Steps */}
      <div className="stat-card project-wizard-bar" style={{ padding: "20px 28px" }}>
        <div className="wizard-steps">
          {steps.map((s, i) => (
            <div className={`wizard-step ${i < step ? "done" : i === step ? "active" : ""}`} key={s}>
              <div className="wizard-step-num">
                {i < step ? <Check size={14} /> : i + 1}
              </div>
              <span className="text-[13px] font-semibold whitespace-nowrap" style={{ color: i === step ? "var(--text)" : "var(--muted)" }}>{s}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Step Content */}
        <div className="stat-card project-create-step-card" data-step={step} style={{ minHeight: 360 }}>
        {step === 0 && (
          <div className="flex flex-col gap-5">
            <h3 className="m-0" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Basic Information</h3>
            <div className="dash-grid-2">
              <label className="form-field">
                <span className="text-[13px] font-semibold">Project Name *</span>
                <input className="input" placeholder="My Awesome Project" value={form.name} onChange={(e) => update("name", e.target.value)} minLength={2} maxLength={120} required />
              </label>
              <label className="form-field">
                <span className="text-[13px] font-semibold">Slug</span>
                <input className="input" placeholder="my-awesome-project" value={form.slug} onChange={(e) => update("slug", e.target.value)} />
              </label>
            </div>
            <label className="form-field">
              <span className="text-[13px] font-semibold">Description</span>
              <textarea className="textarea" placeholder="What is this project about?" value={form.description} onChange={(e) => update("description", e.target.value)} style={{ minHeight: 90 }} />
            </label>
            <div className="form-field">
              <span className="text-[13px] font-semibold">Project Color</span>
              <div className="flex gap-2.5">
                {colorOptions.map((c) => (
                  <button key={c} onClick={() => update("color", c)} className="w-8 h-8 rounded-full cursor-pointer transition-all duration-150" style={{ background: c, border: form.color === c ? "3px solid var(--text)" : "3px solid transparent" }} type="button" />
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-5">
            <h3 className="m-0" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Technology Stack</h3>
            <p className="muted m-0 text-[13px]">Select all technologies used in this project.</p>
            <div className="project-tech-grid">
              {techOptions.map((t) => (
                <button
                  key={t.label}
                  onClick={() => toggleTech(t.label)}
                  className="flex items-center gap-2 text-[13px] font-semibold text-(--text) cursor-pointer rounded-xl transition-all duration-150"
                  aria-pressed={form.tech.includes(t.label)}
                  style={{ padding: "10px 14px", border: `2px solid ${form.tech.includes(t.label) ? t.color : "var(--border)"}`, background: form.tech.includes(t.label) ? `color-mix(in srgb, ${t.color} 12%, transparent)` : "transparent" }}
                  type="button"
                >
                  {form.tech.includes(t.label) ? <Check size={14} color={t.color} /> : <div className="w-3.5 h-3.5 rounded border border-(--border)" />}
                  {t.label}
                </button>
              ))}
            </div>
            {form.tech.length > 0 ? (
              <div className="flex gap-2 flex-wrap">
                {form.tech.map((t) => <span key={t} className="badge" style={{ padding: "4px 10px" }}>{t}</span>)}
              </div>
            ) : null}
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-5">
            <h3 className="m-0" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Repository</h3>
            <div className="project-repository-options">
              {[["empty", "Create Empty Repository", "Start fresh with a blank repository"], ["github", "Link GitHub Repository", "Associate a connected repository with this project"]].map(([val, label, desc]) => (
                <button
                  key={val}
                  onClick={() => update("repo", val)}
                  className={`project-repository-option${form.repo === val ? " selected" : ""}`}
                  style={{ padding: "16px 20px", border: `2px solid ${form.repo === val ? "var(--primary)" : "var(--border)"}`, background: form.repo === val ? "color-mix(in srgb, var(--primary) 8%, transparent)" : "transparent" }}
                  type="button"
                  aria-pressed={form.repo === val}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-5 h-5 rounded-full grid place-items-center" style={{ border: `2px solid ${form.repo === val ? "var(--primary)" : "var(--border)"}` }}>
                      {form.repo === val ? <div className="w-2.5 h-2.5 rounded-full bg-(--primary)" /> : null}
                    </div>
                    <div>
                      <p className="m-0 mb-0.5 font-bold text-sm">{label}</p>
                      <p className="muted m-0 text-xs">{desc}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <div className={`project-repository-settings${form.repo === "github" ? " has-github" : ""}`}>
            {form.repo === "github" ? (
              <div className="form-field project-repository-picker">
                <span className="text-[13px] font-semibold">GitHub Repository</span>
                {repositoriesLoading ? <p className="muted m-0 text-sm">Loading connected repositories...</p> : null}
                {repositoriesError ? (
                  <div className="project-repository-error">
                    <p className="m-0 text-sm">{repositoriesError}</p>
                    {/connect|authorization|github account/i.test(repositoriesError) ? <a className="btn btn-outline" href={api.github.connectUrl()}><Github size={15} /> Connect GitHub</a> : null}
                    <button className="btn btn-ghost" onClick={() => setRepositoryLoadAttempt((attempt) => attempt + 1)} type="button">Retry</button>
                  </div>
                ) : null}
                {!repositoriesLoading && !repositoriesError && repositories.length === 0 ? <p className="muted m-0 text-sm">No connected GitHub repositories were found. Connect GitHub to import one.</p> : null}
                {repositories.length > 0 ? (
                  <select className="input" value={selectedRepositoryId} onChange={(event) => {
                    const id = event.target.value;
                    setSelectedRepositoryId(id);
                    const repository = repositories.find((item) => String(item.id) === id);
                    if (repository?.defaultBranch) update("branch", repository.defaultBranch);
                  }} disabled={repositoriesLoading}>
                    <option value="">Select a connected repository...</option>
                    {repositories.map((repository) => <option key={repository.id} value={String(repository.id)}>{repository.fullName || repository.name}</option>)}
                  </select>
                ) : null}
                {selectedRepository ? <p className="muted m-0 text-xs">Default branch: {selectedRepository.defaultBranch || "main"}</p> : null}
              </div>
            ) : null}
            <label className="form-field">
              <span className="text-[13px] font-semibold">Default Branch</span>
              <input className="input" value={form.branch} onChange={(e) => update("branch", e.target.value)} maxLength={80} required />
            </label>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-5">
            <h3 className="m-0" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Invite Team Members</h3>
            {form.invites.map((inv, i) => (
              <div key={i} className="flex gap-2.5 items-center project-invite-row">
                <input className="input" type="email" aria-label={`Team member ${i + 1} email`} placeholder="teammate@company.com" value={inv.email} onChange={(e) => updateInvite(i, "email", e.target.value)} style={{ flex: 1 }} />
                <select className="input" aria-label={`Team member ${i + 1} role`} value={inv.role} onChange={(e) => updateInvite(i, "role", e.target.value)} style={{ width: 140 }}>
                  {roleOptions.map((r) => <option key={r}>{r}</option>)}
                </select>
                {form.invites.length > 1 ? (
                  <button className="icon-btn w-9 h-9 border-0 bg-transparent text-(--danger) shrink-0" onClick={() => removeInvite(i)} type="button"><X size={16} /></button>
                ) : null}
              </div>
            ))}
            <button className="btn btn-outline self-start" onClick={addInvite} style={{ minHeight: 38, fontSize: 13 }} type="button"><Plus size={15} /> Add Another</button>
          </div>
        )}

        {step === 4 && (
          <div className="flex flex-col gap-5">
            <h3 className="m-0" style={{ fontFamily: "Space Grotesk, Inter, sans-serif" }}>Review & Create</h3>
            <div className="project-review-grid">
              {[
                ["Project Name", form.name || "—"],
                ["Slug", form.slug || "—"],
                ["Repository", form.repo === "github" ? selectedRepository?.fullName || "Select a repository" : "Empty Repository"],
                ["Branch", form.branch],
                ["Tech Stack", form.tech.join(", ") || "None selected"],
                ["Team Invites", form.invites.filter((invite) => invite.email.trim()).length + " members"],
                ["Visibility", "Private"]
              ].map(([label, value]) => (
                <div key={label} className="project-review-item">
                  <p className="muted m-0 mb-1 text-xs">{label}</p>
                  <p className="m-0 font-semibold text-sm project-review-value">{value}</p>
                </div>
              ))}
            </div>
            <div className="project-review-callout">
              <Rocket size={18} color="var(--success)" />
              <span className="text-[13px] font-semibold">Your private project is ready. Click Create Project to launch it{form.invites.some((invite) => invite.email.trim()) ? " and send the team invitations" : ""}.</span>
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <div className="flex justify-between items-center">
        <button className="btn btn-outline" onClick={() => step > 0 ? setStep((s) => s - 1) : router.back()} style={{ minHeight: 40, fontSize: 13 }} type="button">
          <ChevronLeft size={16} /> {step === 0 ? "Cancel" : "Back"}
        </button>
        {step < steps.length - 1 ? (
          <button className="btn btn-primary" onClick={goToNextStep} disabled={(step === 0 && (form.name.trim().length < 2 || slugify(form.slug).length < 2)) || (step === 2 && form.repo === "github" && (!selectedRepository || repositoriesLoading))} style={{ minHeight: 40, fontSize: 13 }} type="button">
            Next <ChevronRight size={16} />
          </button>
        ) : (
          <button className="btn btn-primary" onClick={handleCreate} disabled={loading} style={{ minHeight: 40, fontSize: 13 }} type="button">
            {loading ? <span className="spinner" /> : <FolderOpen size={16} />}
            {loading ? "Creating..." : "Create Project"}
          </button>
        )}
      </div>
    </>
  );
}
