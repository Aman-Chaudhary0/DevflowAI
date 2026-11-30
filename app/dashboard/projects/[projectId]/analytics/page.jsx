"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AlertTriangle, BarChart3, Download, RefreshCw } from "lucide-react";
import { PageHeader, StatCard, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const errorText = (error) => typeof error?.message === "string" ? error.message : "Unable to load project analytics.";

function dateKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function analyticsDateKey(id) {
  if (!id || typeof id !== "object") return "";
  return `${id.year}-${String(id.month).padStart(2, "0")}-${String(id.day).padStart(2, "0")}`;
}

export default function ProjectAnalyticsPage() {
  const params = useParams();
  const projectId = params?.projectId;
  const [projectName, setProjectName] = useState("Project");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError("");

      try {
        const now = new Date();
        const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const fromDate = new Date(today);
        fromDate.setUTCDate(fromDate.getUTCDate() - 6);
        const to = now.toISOString();
        const from = fromDate.toISOString();
        const previousTo = from;
        const previousFromDate = new Date(fromDate);
        previousFromDate.setUTCDate(previousFromDate.getUTCDate() - 7);
        const period = {
          from,
          to,
          previousFrom: previousFromDate.toISOString(),
          previousTo,
          projectId,
        };

        const results = await Promise.allSettled([
          api.projects.get(projectId),
          api.tasks.list({ projectId, page: 1, limit: 100 }),
          api.analytics.summary(period),
          api.ai.usage.summary({ from, to, projectId }),
          api.ai.usage.timeseries({ from, to, interval: "day", projectId }),
        ]);

        if (results[0].status === "rejected") throw results[0].reason;
        const project = results[0].value?.data?.project || results[0].value?.project;
        if (!project) throw new Error("Project not found or you do not have access to it.");

        const taskResponse = results[1].status === "fulfilled" ? results[1].value : null;
        const tasks = taskResponse?.data?.tasks || taskResponse?.tasks || [];
        const summary = results[2].status === "fulfilled" ? (results[2].value?.data || {}) : {};
        const aiSummary = results[3].status === "fulfilled" ? (results[3].value?.data || {}) : {};
        const aiTimeSeries = results[4].status === "fulfilled" ? (results[4].value?.data?.timeseries || []) : [];
        const taskTotal = taskResponse?.data?.total ?? taskResponse?.total ?? tasks.length;
        const completedTasks = tasks.filter((task) => task.status === "done").length;
        const progress = taskTotal ? Math.min(100, Math.round((completedTasks / taskTotal) * 100)) : 0;

        const days = Array.from({ length: 7 }, (_, index) => {
          const date = new Date(fromDate);
          date.setUTCDate(date.getUTCDate() + index);
          return { key: dateKey(date), label: date.toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }), date: date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }) };
        });
        const taskCounts = new Map(days.map((day) => [day.key, 0]));
        for (const task of tasks) {
          if (!task.createdAt) continue;
          const key = dateKey(new Date(task.createdAt));
          if (taskCounts.has(key)) taskCounts.set(key, taskCounts.get(key) + 1);
        }

        const aiCounts = new Map(aiTimeSeries.map((entry) => [analyticsDateKey(entry._id), Number(entry.total) || 0]));
        let commitCount = summary.commits?.available ? Number(summary.commits.count) || 0 : null;
        let commitCounts = new Map();

        if (project.repository?.provider === "github") {
          let repoPath = project.repository.name || "";
          if (project.repository.url) {
            try { repoPath = new URL(project.repository.url).pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, ""); }
            catch { /* Fall back to the saved repository name when its URL is invalid. */ }
          }
          const [owner, repository] = String(repoPath || "").split("/");
          if (owner && repository) {
            try {
              const commitResponse = await api.github.resource(owner, repository, "commits", { since: from, until: to, perPage: 100, page: 1 });
              const commits = commitResponse?.data?.commits || [];
              commitCount = summary.commits?.available ? Number(summary.commits.count) || 0 : commits.length;
              commitCounts = new Map(days.map((day) => [day.key, 0]));
              for (const commit of commits) {
                const commitDate = commit.commit?.author?.date || commit.commit?.committer?.date;
                if (!commitDate) continue;
                const key = dateKey(new Date(commitDate));
                if (commitCounts.has(key)) commitCounts.set(key, commitCounts.get(key) + 1);
              }
            } catch {
              // GitHub may be unconnected or unavailable; the rest of the page remains useful.
            }
          }
        }

        if (!active) return;
        setProjectName(project.name || "Project");
        setData({
          progress,
          commits: commitCount,
          aiRequests: typeof aiSummary.total === "number" ? aiSummary.total : null,
          tasksCompleted: { done: completedTasks, total: taskTotal },
          daily: days.map((day) => ({
            ...day,
            commits: commitCounts.has(day.key) ? commitCounts.get(day.key) : null,
            tasks: taskCounts.get(day.key) || 0,
            ai: aiCounts.has(day.key) ? aiCounts.get(day.key) : 0,
          })),
          sourceWarnings: [
            ...(results[1].status === "rejected" ? ["Task data is unavailable."] : []),
            ...(results[2].status === "rejected" ? ["Commit summary is unavailable."] : []),
            ...(results[3].status === "rejected" ? ["AI usage data is unavailable."] : []),
          ],
        });
      } catch (requestError) {
        if (active) setError(errorText(requestError));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAnalytics();
    return () => { active = false; };
  }, [projectId, attempt]);

  const retry = () => setAttempt((value) => value + 1);

  function exportReport() {
    if (!data) {
      toast("Analytics data is not ready to export", "warning");
      return;
    }
    const rows = [
      ["Project analytics report", ""],
      ["Project", projectName],
      ["Period", "Last 7 days"],
      ["Generated", new Date().toISOString()],
      ["Progress (%)", data.progress],
      ["Tasks completed", data.tasksCompleted?.done ?? 0],
      ["Total tasks", data.tasksCompleted?.total ?? 0],
      ["Commits", data.commits ?? "Unavailable"],
      ["AI requests", data.aiRequests ?? "Unavailable"],
      [],
      ["Daily activity", "Commits", "Tasks", "AI requests"],
      ...(data.daily || []).map((day) => [`${day.date} (${day.label})`, day.commits ?? "Unavailable", day.tasks ?? 0, day.ai ?? 0])
    ];
    const escapeCell = (value) => {
      let text = String(value ?? "");
      if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
      return `"${text.replaceAll('"', '""')}"`;
    };
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    const filePart = String(projectName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
    anchor.href = url;
    anchor.download = `${filePart}-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Project analytics report downloaded", "success");
  }

  return (
    <div className="project-analytics-page">
      <Crumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: projectName, href: `/dashboard/projects/${projectId}` }, { label: "Analytics" }]} />
      <PageHeader title="Project Analytics" subtitle="A live view of project progress and activity over the last seven days.">
        <button className="btn btn-ghost" type="button" onClick={exportReport} disabled={loading || !data}><Download size={15} /> Export report</button>
        <button className="btn btn-outline" type="button" onClick={retry} disabled={loading}><RefreshCw size={15} /> Refresh</button>
      </PageHeader>

      {error ? (
        <div className="card project-analytics-error" role="alert">
          <AlertTriangle size={20} />
          <div><strong>Unable to load project analytics</strong><p>{error}</p></div>
          <button className="btn btn-outline" type="button" onClick={retry}>Try again</button>
        </div>
      ) : null}

      <div className="dash-grid-4 mt-6">
        <StatCard label="Project Progress" value={loading ? "…" : `${data?.progress ?? 0}%`} delta="completed tasks" trend="up" />
        <StatCard label="Commits" value={loading ? "…" : data?.commits ?? "—"} delta="last 7 days" trend="up" />
        <StatCard label="AI Requests" value={loading ? "…" : data?.aiRequests ?? "—"} delta="last 7 days" trend="up" />
        <StatCard label="Completed" value={loading ? "…" : `${data?.tasksCompleted?.done ?? 0}/${data?.tasksCompleted?.total ?? 0}`} delta="tasks done" trend="neutral" />
      </div>

      {data?.sourceWarnings?.length ? <p className="project-analytics-warning" role="status">Some data could not be loaded: {data.sourceWarnings.join(" ")}</p> : null}

      <div className="project-analytics-panels">
        <section className="card project-analytics-snapshot">
          <div className="project-analytics-panel-heading"><span className="project-analytics-panel-icon"><BarChart3 size={17} /></span><div><h2>Project snapshot</h2><p>Current totals for this project</p></div></div>
          <div className="project-analytics-snapshot-grid">
            <div><span>Progress</span><strong>{loading ? "…" : `${data?.progress ?? 0}%`}</strong></div>
            <div><span>Tasks completed</span><strong>{loading ? "…" : `${data?.tasksCompleted?.done ?? 0} of ${data?.tasksCompleted?.total ?? 0}`}</strong></div>
            <div><span>Commits this week</span><strong>{loading ? "…" : data?.commits ?? "—"}</strong></div>
            <div><span>AI requests this week</span><strong>{loading ? "…" : data?.aiRequests ?? "—"}</strong></div>
          </div>
        </section>

        <section className="card project-analytics-activity">
          <div className="project-analytics-panel-heading"><span className="project-analytics-panel-icon"><RefreshCw size={17} /></span><div><h2>Activity</h2><p>Daily activity over the last seven days</p></div></div>
          {loading ? <div className="project-analytics-loading" role="status">Loading activity...</div> : data ? (
            <>
              <div className="project-analytics-days">
                {data.daily.map((day) => (
                  <article className="project-analytics-day" key={day.key}>
                    <strong>{day.label}</strong><small>{day.date}</small>
                    <div><span>Commits</span><b>{day.commits ?? "—"}</b></div>
                    <div><span>Tasks</span><b>{day.tasks}</b></div>
                    <div><span>AI</span><b>{day.ai}</b></div>
                  </article>
                ))}
              </div>
              <p className="project-analytics-footnote">Commit counts require a linked GitHub repository. AI counts use recorded project requests.</p>
            </>
          ) : <div className="project-analytics-loading">Activity will appear here when project data is available.</div>}
        </section>
      </div>
    </div>
  );
}
