"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, GitBranch, Github, Loader2, Server } from "lucide-react";
import { PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

export default function CreateDeploymentPage() {
  const router = useRouter();
  const [projects, setProjects] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [formData, setFormData] = useState({
    projectId: "",
    branch: "",
    environment: "preview",
    commitSha: ""
  });

  useEffect(() => {
    async function loadProjects() {
      try {
        setLoadingProjects(true);
        const result = await api.projects.list();
        const projectList = result.projects || result.data?.projects || [];
        
        // Filter projects that have GitHub repositories connected
        const githubProjects = projectList.filter(p => 
          p.repository?.provider === "github" && p.repository?.name
        );
        
        setProjects(githubProjects);
        const requestedProjectId = new URLSearchParams(window.location.search).get("projectId");
        const requestedProject = githubProjects.find((project) => project._id === requestedProjectId);
        if (requestedProject) {
          setFormData((current) => ({ ...current, projectId: requestedProject._id, branch: requestedProject.repository?.defaultBranch || "" }));
          try {
            setLoadingBranches(true);
            const [owner, repoName] = requestedProject.repository.name.split("/");
            if (owner && repoName) {
              const branchesResult = await api.github.resource(owner, repoName, "branches");
              setBranches(branchesResult.branches || []);
            }
          } catch (err) {
            toast(err.message || "Unable to load repository branches", "error");
            setBranches([]);
          } finally {
            setLoadingBranches(false);
          }
        }
        if (githubProjects.length === 0) {
          toast("No GitHub repositories found. Connect a GitHub repository to a project first.", "info");
        }
      } catch (err) {
        console.error("Failed to load projects:", err);
        toast(err.message || "Failed to load projects", "error");
        setProjects([]);
      } finally {
        setLoadingProjects(false);
      }
    }
    loadProjects();
  }, []);

  const handleProjectChange = async (e) => {
    const projectId = e.target.value;
    setFormData(prev => ({ ...prev, projectId, branch: "" }));
    
    if (!projectId) {
      setBranches([]);
      return;
    }

    // Find selected project to get default branch
    const selectedProject = projects.find(p => p._id === projectId);
    if (selectedProject?.repository?.defaultBranch) {
      setFormData(prev => ({ ...prev, branch: selectedProject.repository.defaultBranch }));
    }

    // Load branches from GitHub
    try {
      setLoadingBranches(true);
      const repo = selectedProject.repository;
      const branchesResult = await api.github.resource(
        repo.name.split("/")[0],
        repo.name.split("/")[1],
        "branches"
      );
      
      const branchList = branchesResult.branches || [];
      setBranches(branchList);
      
      if (branchList.length === 0) {
        toast("No branches found in this repository", "info");
      }
    } catch (err) {
      console.error("Failed to load branches:", err);
      toast(err.message || "Failed to load branches", "error");
      setBranches([]);
    } finally {
      setLoadingBranches(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!formData.projectId) {
      toast("Please select a project", "error");
      return;
    }

    if (!formData.branch) {
      toast("Please select a branch", "error");
      return;
    }

    setLoading(true);
    try {
      const result = await api.deployments.create({
        projectId: formData.projectId,
        branch: formData.branch,
        environment: formData.environment,
        commitSha: formData.commitSha || undefined
      });
      
      toast("Deployment created successfully", "success");
      router.push(`/dashboard/deployments/${result.deployment.id}`);
    } catch (err) {
      console.error("Failed to create deployment:", err);
      toast(err.message || "Failed to create deployment", "error");
    } finally {
      setLoading(false);
    }
  };

  const selectedProject = projects.find((project) => project._id === formData.projectId);

  return (
    <div>
      <Crumb items={["Dashboard", "Deployments", "Create"]} />
      <PageHeader title="Create Deployment" subtitle="Deploy your application to a new environment." />

      <div className="deployment-create-layout">
        <section className="card deployment-create-card">
          <div className="deployment-create-card-heading">
            <div className="deployment-create-heading-icon"><Github size={20} /></div>
            <div>
              <h2>Deployment configuration</h2>
              <p>Choose a source repository and deployment target.</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="deployment-create-form">
            <div className="deployment-create-field">
              <label htmlFor="deployment-project">GitHub repository</label>
              {loadingProjects ? (
                <div className="deployment-field-state" role="status"><Loader2 size={16} className="spin" /> Loading connected repositories...</div>
              ) : projects.length === 0 ? (
                <div className="deployment-field-state warning">
                  <span>No GitHub repositories are connected to a project yet.</span>
                  <Link href="/dashboard/projects">Open Projects</Link>
                </div>
              ) : (
                <select
                  id="deployment-project"
                  name="projectId"
                  value={formData.projectId}
                  onChange={handleProjectChange}
                  className="input w-full"
                  required
                >
                  <option value="">Select a repository...</option>
                  {projects.map(project => (
                    <option key={project._id} value={project._id}>
                      {project.repository?.name} - {project.name}
                    </option>
                  ))}
                </select>
              )}
              <small>Select a project connected to GitHub as the deployment source.</small>
            </div>

            <div className="deployment-create-fields-grid">
              <div className="deployment-create-field">
                <label htmlFor="deployment-branch">Branch</label>
                {!formData.projectId ? (
                  <div className="deployment-field-state muted-state"><GitBranch size={16} /> Choose a repository to load its branches.</div>
                ) : loadingBranches ? (
                  <div className="deployment-field-state" role="status"><Loader2 size={16} className="spin" /> Loading branches...</div>
                ) : branches.length === 0 ? (
                  <input
                    id="deployment-branch"
                    type="text"
                    name="branch"
                    value={formData.branch}
                    onChange={handleChange}
                    placeholder="main"
                    className="input w-full"
                    required
                  />
                ) : (
                  <select
                    id="deployment-branch"
                    name="branch"
                    value={formData.branch}
                    onChange={handleChange}
                    className="input w-full"
                    required
                  >
                    <option value="">Select a branch...</option>
                    {branches.map(branch => (
                      <option key={branch.name} value={branch.name}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="deployment-create-field">
                <label htmlFor="deployment-environment">Environment</label>
                <select
                  id="deployment-environment"
                  name="environment"
                  value={formData.environment}
                  onChange={handleChange}
                  className="input w-full"
                  required
                >
                  <option value="preview">Preview</option>
                  <option value="production">Production</option>
                  <option value="development">Development</option>
                </select>
              </div>
            </div>

            <div className="deployment-create-field">
              <label htmlFor="deployment-commit">Commit SHA <span>Optional</span></label>
              <input
                id="deployment-commit"
                type="text"
                name="commitSha"
                value={formData.commitSha}
                onChange={handleChange}
                placeholder="Use the latest commit on the selected branch"
                className="input w-full"
              />
              <small>Leave this empty to deploy the latest commit.</small>
            </div>

            <div className="deployment-create-actions">
              <button
                type="submit"
                disabled={loading || projects.length === 0 || loadingProjects || !formData.branch}
                className="btn btn-primary"
              >
                {loading ? <><Loader2 size={16} className="spin" /> Creating deployment...</> : <>Create deployment <ArrowRight size={16} /></>}
              </button>
              <button type="button" onClick={() => router.back()} className="btn btn-ghost">
                Cancel
              </button>
            </div>
          </form>
        </section>

        <aside className="deployment-summary-card card">
          <div className="deployment-summary-heading"><Server size={17} /><h2>Deployment summary</h2></div>
          <div className="deployment-summary-status">
            <span className={formData.projectId && formData.branch ? "ready" : "waiting"} />
            {formData.projectId && formData.branch ? "Ready to create" : "Waiting for configuration"}
          </div>
          <dl>
            <div><dt>Repository</dt><dd>{selectedProject?.repository?.name || "Not selected"}</dd></div>
            <div><dt>Branch</dt><dd>{formData.branch || "Not selected"}</dd></div>
            <div><dt>Environment</dt><dd>{formData.environment}</dd></div>
            <div><dt>Commit</dt><dd>{formData.commitSha || "Latest commit"}</dd></div>
          </dl>
          <p>Review these settings before creating the deployment.</p>
        </aside>
      </div>
    </div>
  );
}
