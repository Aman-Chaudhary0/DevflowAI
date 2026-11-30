"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  Clock,
  Code,
  Download,
  GitCommit,
  Rocket,
  TrendingUp,
  Users,
  Zap
} from "lucide-react";
import {
  Avatar,
  FilterBar,
  PageHeader,
  ProgressBar,
  ProgressRing
} from "@/components/dashboard-ui";
import { api } from "@/lib/api";

const timeFilters = [
  { label: "Today", value: "today" },
  { label: "This Week", value: "week" },
  { label: "This Month", value: "month" },
  { label: "This Year", value: "year" }
];

const languageColors = ["#f59e0b", "#3b82f6", "#22c55e", "#8b5cf6", "#06b6d4", "#ec4899", "#ef4444"];

function repositoryPath(project) {
  const repository = project?.repository || {};
  if (repository.provider !== "github") return null;
  let path = repository.name || "";
  if (repository.url) {
    try { path = new URL(repository.url).pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, ""); }
    catch { /* Use the saved repository name when the URL is invalid. */ }
  }
  const [owner, name] = String(path).split("/").filter(Boolean);
  return owner && name ? { owner, name } : null;
}

function seriesDateKey(entry) {
  const date = entry?._id;
  return date && typeof date === "object"
    ? `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`
    : "";
}

function makeChartBuckets(timeFilter, summary, aiTimeseries) {
  const { from, to } = getDateRange(timeFilter);
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  const bucketCount = timeFilter === "today" ? 1 : timeFilter === "year" ? 12 : 7;
  const buckets = Array.from({ length: bucketCount }, (_, index) => ({
    label: "",
    date: "",
    tasks: 0,
    ai: 0,
    deploys: 0
  }));
  const getBucket = (dateValue) => {
    const parsed = new Date(dateValue);
    if (!Number.isFinite(parsed.getTime())) return null;
    parsed.setUTCHours(12, 0, 0, 0);
    const timestamp = parsed.getTime();
    const startDay = new Date(start); startDay.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(end); endDay.setUTCHours(23, 59, 59, 999);
    if (timestamp < startDay.getTime() || timestamp > endDay.getTime()) return null;
    const index = Math.min(bucketCount - 1, Math.floor(((timestamp - startDay.getTime()) / Math.max(1, endDay.getTime() - startDay.getTime())) * bucketCount));
    return buckets[index];
  };

  for (const row of summary?.activityTimeline?.tasks || []) {
    const bucket = getBucket(`${row.date}T12:00:00Z`);
    if (bucket) bucket.tasks += Number(row.count) || 0;
  }
  for (const row of summary?.activityTimeline?.deployments || []) {
    const bucket = getBucket(`${row.date}T12:00:00Z`);
    if (bucket) bucket.deploys += Number(row.count) || 0;
  }
  for (const row of aiTimeseries || []) {
    const key = seriesDateKey(row);
    if (!key) continue;
    const bucket = getBucket(`${key}T12:00:00Z`);
    if (bucket) bucket.ai += Number(row.total) || 0;
  }

  const duration = Math.max(1, end - start);
  return buckets.map((bucket, index) => {
    const date = new Date(start + duration * (index / bucketCount));
    bucket.date = timeFilter === "today" ? "Today" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    bucket.label = date.toLocaleDateString(undefined, { weekday: "short" });
    return bucket;
  });
}

function getDateRange(timeFilter) {
  const now = new Date();
  const to = now.toISOString();
  let from;
  if (timeFilter === "today") {
    const d = new Date(now); d.setHours(0, 0, 0, 0); from = d.toISOString();
  } else if (timeFilter === "week") {
    const d = new Date(now); d.setDate(d.getDate() - 7); from = d.toISOString();
  } else if (timeFilter === "month") {
    const d = new Date(now); d.setMonth(d.getMonth() - 1); from = d.toISOString();
  } else {
    const d = new Date(now); d.setFullYear(d.getFullYear() - 1); from = d.toISOString();
  }
  const duration = now.getTime() - new Date(from).getTime();
  const previousTo = new Date(from);
  const previousFrom = new Date(previousTo.getTime() - duration);
  return { from, to, previousFrom: previousFrom.toISOString(), previousTo: previousTo.toISOString() };
}

function getPeriodChange(metric) {
  if (!metric) return null;
  const { current, previous } = metric;
  if (!previous && !current) return { label: "No change", direction: "flat" };
  if (!previous) return { label: "New", direction: "up" };
  const change = Math.round(((current - previous) / previous) * 100);
  return { label: `${change > 0 ? "+" : ""}${change}%`, direction: change > 0 ? "up" : change < 0 ? "down" : "flat" };
}

// AnalyticsPage is a page component that renders the "Analytics" dashboard of the application. It displays key performance metrics such as tasks completed, total commits, deployments, and AI requests, along with visualizations like area charts, pie charts, and heatmaps. The page also includes filters for time and project selection, as well as a team leaderboard showcasing top performers.
export default function AnalyticsPage() {
  const [timeFilter, setTimeFilter] = useState("week");
  const [projectFilterVal, setProjectFilterVal] = useState("all");
  const [projects, setProjects] = useState([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [analyticsSummary, setAnalyticsSummary] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState(false);
  const [chartView, setChartView] = useState("tasks");
  const [aiSummary, setAiSummary] = useState(null);
  const [aiByTool, setAiByTool] = useState(null);
  const [aiTimeseries, setAiTimeseries] = useState(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [languages, setLanguages] = useState([]);
  const [codingActivity, setCodingActivity] = useState({});
  const [repositoryDataLoading, setRepositoryDataLoading] = useState(true);
  const [repositoryDataAvailable, setRepositoryDataAvailable] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);

  const projectOptions = [
    { label: "All Projects", value: "all" },
    ...projects.map((project) => ({ label: project.name, value: String(project._id) }))
  ];

  const loadSummary = useCallback(async (tf, projectId) => {
    setAnalyticsLoading(true);
    setAnalyticsError(false);
    const range = getDateRange(tf);
    try {
      const response = await api.analytics.summary({
        from: range.from,
        to: range.to,
        previousFrom: range.previousFrom,
        previousTo: range.previousTo,
        ...(projectId && projectId !== "all" ? { projectId } : {})
      });
      setAnalyticsSummary(response.data);
    } catch {
      setAnalyticsSummary(null);
      setAnalyticsError(true);
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  const loadAIData = useCallback(async (tf, projectId) => {
    setAiLoading(true);
    const { from, to } = getDateRange(tf);
    const responses = await Promise.allSettled([
        api.ai.usage.summary({ from, to, ...(projectId && projectId !== "all" ? { projectId } : {}) }),
        api.ai.usage.byTool({ from, to, ...(projectId && projectId !== "all" ? { projectId } : {}) }),
        api.ai.usage.timeseries({ from, to, interval: "day", ...(projectId && projectId !== "all" ? { projectId } : {}) })
    ]);
    const [summaryRes, byToolRes, timeseriesRes] = responses;
    setAiSummary(summaryRes.status === "fulfilled" ? summaryRes.value.data : null);
    setAiByTool(byToolRes.status === "fulfilled" ? byToolRes.value.data?.byTool || [] : null);
    setAiTimeseries(timeseriesRes.status === "fulfilled" ? timeseriesRes.value.data?.timeseries || [] : null);
    setAiLoading(false);
  }, []);

  const loadLeaderboard = useCallback(async (tf, projectId) => {
    setLeaderboardLoading(true);
    const { from, to } = getDateRange(tf);
    try {
      const response = await api.analytics.leaderboard({ from, to, ...(projectId && projectId !== "all" ? { projectId } : {}) });
      setLeaderboard(response.data?.members || []);
    } catch {
      setLeaderboard([]);
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.projects.list({ page: 1, limit: 100, sortBy: "updatedAt", sortOrder: "desc" })
      .then((response) => { if (active) setProjects(response?.data?.projects || []); })
      .catch(() => { if (active) setProjects([]); })
      .finally(() => { if (active) setProjectsLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    loadSummary(timeFilter, projectFilterVal);
    loadAIData(timeFilter, projectFilterVal);
    loadLeaderboard(timeFilter, projectFilterVal);
  }, [timeFilter, projectFilterVal, loadSummary, loadAIData, loadLeaderboard]);

  useEffect(() => {
    let active = true;
    const selectedProjects = projectFilterVal === "all"
      ? projects
      : projects.filter((project) => String(project._id) === projectFilterVal);
    const repositories = selectedProjects.map((project) => ({ project, repository: repositoryPath(project) }))
      .filter((entry) => entry.repository)
      .slice(0, 8);

    if (!projectsLoaded) return () => { active = false; };
    if (!repositories.length) {
      setLanguages([]);
      setCodingActivity({});
      setRepositoryDataAvailable(false);
      setRepositoryDataLoading(false);
      return () => { active = false; };
    }

    setRepositoryDataLoading(true);
    setRepositoryDataAvailable(false);
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - 34);
    const activityByDate = {};
    let repositorySourcesAvailable = false;

    Promise.all(repositories.map(async ({ repository }) => {
      const [languageResult, commitResult] = await Promise.allSettled([
        api.github.resource(repository.owner, repository.name, "languages"),
        api.github.resource(repository.owner, repository.name, "commits", {
          since: from.toISOString(), until: to.toISOString(), perPage: 100, page: 1
        })
      ]);
      if (languageResult.status === "fulfilled" || commitResult.status === "fulfilled") repositorySourcesAvailable = true;
      const languageRows = languageResult.status === "fulfilled" ? languageResult.value?.data?.languages || {} : {};
      if (commitResult.status === "fulfilled") {
        for (const commit of commitResult.value?.data?.commits || []) {
          const authoredAt = commit.commit?.author?.date || commit.commit?.committer?.date;
          if (!authoredAt) continue;
          if (new Date(authoredAt) < from || new Date(authoredAt) > to) continue;
          const key = new Date(authoredAt).toISOString().slice(0, 10);
          activityByDate[key] = (activityByDate[key] || 0) + 1;
        }
      }
      return languageRows;
    })).then((languageSets) => {
      if (!active) return;
      const totals = new Map();
      for (const languageSet of languageSets) {
        for (const [name, bytes] of Object.entries(languageSet)) {
          totals.set(name, (totals.get(name) || 0) + (Number(bytes) || 0));
        }
      }
      const totalBytes = [...totals.values()].reduce((sum, bytes) => sum + bytes, 0);
      setLanguages([...totals.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, bytes], index) => ({
          name,
          pct: totalBytes ? Math.round((bytes / totalBytes) * 100) : 0,
          color: languageColors[index % languageColors.length]
        })));
      setCodingActivity(activityByDate);
      setRepositoryDataAvailable(repositorySourcesAvailable);
    }).catch(() => {
      if (active) {
        setLanguages([]);
        setCodingActivity({});
        setRepositoryDataAvailable(false);
      }
    }).finally(() => {
      if (active) setRepositoryDataLoading(false);
    });

    return () => { active = false; };
  }, [projects, projectsLoaded, projectFilterVal]);

  const taskChange = getPeriodChange(analyticsSummary?.tasksCompleted);
  const deploymentChange = getPeriodChange(analyticsSummary?.deployments);
  const projectFilter = projectOptions;
  const chartBuckets = makeChartBuckets(timeFilter, analyticsSummary, aiTimeseries);
  const chartMetric = chartView === "ai" ? "ai" : chartView === "deploys" ? "deploys" : "tasks";
  const chartMax = Math.max(1, ...chartBuckets.map((bucket) => bucket[chartMetric]));
  const deploymentStats = analyticsSummary?.deploymentStats || {};
  const codingDays = Array.from({ length: 35 }, (_, index) => {
    const date = new Date();
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - (34 - index));
    const key = date.toISOString().slice(0, 10);
    const count = codingActivity[key] || 0;
    return { key, count, date: date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }) };
  });
  const codingMax = Math.max(1, ...codingDays.map((day) => day.count));

  function exportReport() {
    const projectName = projectFilterVal === "all"
      ? "All projects"
      : projects.find((project) => String(project._id) === projectFilterVal)?.name || "Selected project";
    const rows = [
      ["Metric", "Value"],
      ["Project", projectName],
      ["Time period", timeFilters.find((filter) => filter.value === timeFilter)?.label || timeFilter],
      ["Generated", new Date().toISOString()],
      ["Completed tasks", analyticsSummary?.tasksCompleted?.current ?? "Unavailable"],
      ["GitHub commits", analyticsSummary?.commits?.available ? analyticsSummary.commits.count : "Unavailable"],
      ["AI requests", aiSummary?.total ?? "Unavailable"],
      ["AI requests completed", aiSummary?.completed ?? "Unavailable"],
      ["Deployments", analyticsSummary?.deployments?.current ?? "Unavailable"],
      ["Successful deployments", deploymentStats.successful ?? 0],
      ["Failed deployments", deploymentStats.failed ?? 0],
      ["Average build duration (ms)", deploymentStats.avgBuildDurationMs ?? "Unavailable"],
      ...languages.map((language) => [`Language: ${language.name}`, `${language.pct}%`])
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `devflow-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader title="Analytics" subtitle="Track your team's performance">
        <button className="btn btn-outline" onClick={exportReport} style={{ minHeight: 36, fontSize: 13 }} type="button" disabled={analyticsLoading && aiLoading}>
          <Download size={15} /> Export Project Report
        </button>
      </PageHeader>

      {/* Top Stats */}
      <div className="dash-grid-4">
        <div className="stat-card" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="muted" style={{ margin: "0 0 4px", fontSize: 12 }}>Tasks Completed</p>
              <p style={{ margin: 0, fontSize: 28, fontWeight: 800, fontFamily: "Space Grotesk, Inter, sans-serif" }}>
                {analyticsLoading ? "…" : analyticsError ? "—" : (analyticsSummary?.tasksCompleted?.current ?? 0).toLocaleString()}
              </p>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "color-mix(in srgb, var(--primary) 15%, transparent)", display: "grid", placeItems: "center" }}>
              <TrendingUp size={18} color="var(--primary)" />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {taskChange && !analyticsLoading && !analyticsError ? <span style={{ display: "flex", alignItems: "center", gap: 2, color: taskChange.direction === "down" ? "var(--danger)" : taskChange.direction === "up" ? "var(--success)" : "var(--muted)", fontSize: 12, fontWeight: 700 }}>{taskChange.direction === "down" ? <ArrowDown size={12} /> : taskChange.direction === "up" ? <ArrowUp size={12} /> : null}{taskChange.label}</span> : null}
            <span className="muted" style={{ fontSize: 11 }}>{analyticsError ? "Analytics unavailable" : "vs previous period"}</span>
          </div>
        </div>

        <div className="stat-card" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="muted" style={{ margin: "0 0 4px", fontSize: 12 }}>GitHub Commits</p>
              <p style={{ margin: 0, fontSize: 28, fontWeight: 800, fontFamily: "Space Grotesk, Inter, sans-serif" }}>
                {analyticsLoading ? "…" : analyticsError ? "—" : analyticsSummary?.commits?.available ? analyticsSummary.commits.count.toLocaleString() : "—"}
              </p>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "color-mix(in srgb, var(--info) 15%, transparent)", display: "grid", placeItems: "center" }}>
              <GitCommit size={18} color="var(--info)" />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="muted" style={{ fontSize: 11 }}>
              {analyticsError ? "Analytics unavailable" : analyticsSummary?.commits?.available ? "Connected account · selected period" : analyticsSummary?.commits?.connected ? analyticsSummary.commits.reason === "repository_not_linked" ? "No GitHub repository linked to this project" : "GitHub commit data unavailable" : <a href={api.github.connectUrl()} style={{ color: "var(--primary)" }}>Connect GitHub</a>}
            </span>
          </div>
        </div>

        <div className="stat-card" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="muted" style={{ margin: "0 0 4px", fontSize: 12 }}>Deployments</p>
              <p style={{ margin: 0, fontSize: 28, fontWeight: 800, fontFamily: "Space Grotesk, Inter, sans-serif" }}>
                {analyticsLoading ? "…" : analyticsError ? "—" : (analyticsSummary?.deployments?.current ?? 0).toLocaleString()}
              </p>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "color-mix(in srgb, var(--success) 15%, transparent)", display: "grid", placeItems: "center" }}>
              <Rocket size={18} color="var(--success)" />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {deploymentChange && !analyticsLoading && !analyticsError ? <span style={{ display: "flex", alignItems: "center", gap: 2, color: deploymentChange.direction === "down" ? "var(--danger)" : deploymentChange.direction === "up" ? "var(--success)" : "var(--muted)", fontSize: 12, fontWeight: 700 }}>{deploymentChange.direction === "down" ? <ArrowDown size={12} /> : deploymentChange.direction === "up" ? <ArrowUp size={12} /> : null}{deploymentChange.label}</span> : null}
            <span className="muted" style={{ fontSize: 11 }}>{analyticsError ? "Analytics unavailable" : "vs previous period"}</span>
          </div>
        </div>

        <div className="stat-card" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="muted" style={{ margin: "0 0 4px", fontSize: 12 }}>AI Requests</p>
              <p style={{ margin: 0, fontSize: 28, fontWeight: 800, fontFamily: "Space Grotesk, Inter, sans-serif" }}>
                {aiLoading ? "…" : (aiSummary?.total ?? "—")}
              </p>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "color-mix(in srgb, var(--purple) 15%, transparent)", display: "grid", placeItems: "center" }}>
              <Zap size={18} color="var(--purple)" />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 2, color: "var(--success)", fontSize: 12, fontWeight: 700 }}>
              {aiLoading ? "" : aiSummary ? `${aiSummary.completed} completed` : "unavailable"}
            </span>
            <span className="muted" style={{ fontSize: 11 }}>{aiLoading ? "" : "this period"}</span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <FilterBar filters={timeFilters} active={timeFilter} onChange={setTimeFilter} />
        <FilterBar filters={projectFilter} active={projectFilterVal} onChange={setProjectFilterVal} />
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", gap: 4, border: "1px solid var(--border)", borderRadius: 10, padding: 3 }}>
          {[
            { id: "tasks", label: "Tasks", icon: Calendar },
            { id: "ai", label: "AI", icon: Zap },
            { id: "deploys", label: "Deploys", icon: Rocket }
          ].map((v) => (
            <button
              key={v.id}
              className={`icon-btn ${chartView === v.id ? "active" : ""}`}
              onClick={() => setChartView(v.id)}
              style={{ width: 32, height: 32, border: "none", background: chartView === v.id ? "var(--primary)" : "transparent", color: chartView === v.id ? "white" : "var(--muted)", borderRadius: 8 }}
              title={v.label}
              type="button"
            >
              <v.icon size={14} />
            </button>
          ))}
        </div>
      </div>

      {/* Charts Row */}
      <div className="dash-grid-2">
        {/* Area Chart - Activity Over Time */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Activity Overview</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Task updates, AI requests, and deployments in the selected period</p>
            </div>
          </div>
          <div style={{ height: 200, display: "grid", gridTemplateColumns: `repeat(${chartBuckets.length}, minmax(0, 1fr))`, alignItems: "end", gap: 10, paddingTop: 8 }}>
            {chartBuckets.map((bucket) => (
              <div key={`${bucket.date}-${bucket.label}`} title={`${bucket.date}: ${bucket[chartMetric]} ${chartMetric}`} style={{ height: "100%", minWidth: 0, display: "grid", gridTemplateRows: "1fr auto", gap: 8, alignItems: "end" }}>
                <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
                  <div style={{ width: "min(32px, 72%)", height: `${bucket[chartMetric] ? Math.max(4, (bucket[chartMetric] / chartMax) * 150) : 0}px`, borderRadius: "6px 6px 2px 2px", background: chartView === "ai" ? "var(--purple)" : chartView === "deploys" ? "var(--success)" : "var(--primary)", opacity: 0.8, transition: "height 200ms ease" }} />
                </div>
                <span className="muted" style={{ fontSize: 10, textAlign: "center", whiteSpace: "nowrap" }}>{bucket.date}</span>
              </div>
            ))}
          </div>
          {!analyticsLoading && chartBuckets.every((bucket) => bucket[chartMetric] === 0) && <p className="muted" style={{ margin: 0, fontSize: 12 }}>No activity in this period.</p>}
        </div>

        {/* Pie Chart - Language Distribution */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Languages Used</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Code distribution by language</p>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ position: "relative", width: 140, height: 140 }}>
              <svg viewBox="0 0 36 36" style={{ transform: "rotate(-90deg)" }}>
                {(() => {
                  let offset = 0;
                  return languages.map((language) => {
                    const segment = <circle key={language.name} cx="18" cy="18" r="15.9" fill="none" stroke={language.color} strokeWidth="3.8" strokeDasharray={`${language.pct} ${100 - language.pct}`} strokeDashoffset={-offset} />;
                    offset += language.pct;
                    return segment;
                  });
                })()}
              </svg>
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
                <div style={{ textAlign: "center" }}>
                  <p style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{languages.length}</p>
                  <p className="muted" style={{ margin: 0, fontSize: 10 }}>Languages</p>
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {languages.map((lang) => (
                <div key={lang.name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: 3, background: lang.color }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{lang.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{lang.pct}%</span>
                </div>
              ))}
              {!repositoryDataLoading && !languages.length && <p className="muted" style={{ margin: 0, fontSize: 12, maxWidth: 180 }}>{repositoryDataAvailable ? "No language data returned for linked repositories." : "Link a GitHub repository to see language data."}</p>}
              {repositoryDataLoading && <p className="muted" style={{ margin: 0, fontSize: 12 }}>Loading repository languages...</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Second Row */}
      <div className="dash-grid-2">
        {/* Coding Heatmap */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Coding Activity</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Last 35 days</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="muted" style={{ fontSize: 11 }}>Less</span>
              <div style={{ display: "flex", gap: 3 }}>
                {[0, 1, 2, 3, 4].map((level) => (
                  <div
                    key={level}
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 3,
                      background: level === 0 ? "var(--border)" : `color-mix(in srgb, var(--primary) ${level * 25}%, transparent)`
                    }}
                  />
                ))}
              </div>
              <span className="muted" style={{ fontSize: 11 }}>More</span>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
              {codingDays.map((day) => (
              <div
                key={day.key}
                title={`${day.date}: ${day.count} commits`}
                style={{
                  aspectRatio: 1,
                  borderRadius: 4,
                  background: day.count === 0 ? "var(--border)" : `color-mix(in srgb, var(--primary) ${Math.max(20, Math.ceil((day.count / codingMax) * 4) * 25)}%, transparent)`,
                  cursor: "pointer",
                  transition: "transform 150ms ease",
                  transform: "scale(1)"
                }}
              />
            ))}
          </div>
          {!repositoryDataLoading && <p className="muted" style={{ margin: 0, fontSize: 11 }}>{repositoryDataAvailable ? "Commits across linked GitHub repositories · last 35 days" : "Link a GitHub repository to see commit activity."}</p>}
        </div>

        {/* Deployment Analytics */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Deployment Stats</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Build and deploy metrics</p>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
            <div style={{ textAlign: "center", padding: 16, border: "1px solid var(--border)", borderRadius: 12 }}>
              <p style={{ margin: "0 0 4px", fontSize: 28, fontWeight: 800, color: "var(--success)" }}>{analyticsLoading ? "…" : (deploymentStats.successful || 0).toLocaleString()}</p>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>Successful</p>
            </div>
            <div style={{ textAlign: "center", padding: 16, border: "1px solid var(--border)", borderRadius: 12 }}>
              <p style={{ margin: "0 0 4px", fontSize: 28, fontWeight: 800, color: "var(--danger)" }}>{analyticsLoading ? "…" : (deploymentStats.failed || 0).toLocaleString()}</p>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>Failed</p>
            </div>
            <div style={{ textAlign: "center", padding: 16, border: "1px solid var(--border)", borderRadius: 12 }}>
              <p style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 800, color: "var(--info)" }}>{analyticsLoading ? "…" : deploymentStats.avgBuildDurationMs == null ? "—" : deploymentStats.avgBuildDurationMs >= 60000 ? `${(deploymentStats.avgBuildDurationMs / 60000).toFixed(1)}m` : `${(deploymentStats.avgBuildDurationMs / 1000).toFixed(1)}s`}</p>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>Avg Build</p>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 100 }}>
            {chartBuckets.map((bucket) => {
              const max = Math.max(1, ...chartBuckets.map((item) => item.deploys));
              return (
                <div key={`${bucket.date}-${bucket.label}`} title={`${bucket.date}: ${bucket.deploys} deployments`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <div
                    style={{
                      width: "100%",
                      height: `${bucket.deploys ? Math.max(4, (bucket.deploys / max) * 80) : 0}px`,
                      background: "color-mix(in srgb, var(--success) 65%, transparent)",
                      borderRadius: "4px 4px 0 0",
                      minHeight: 4,
                      transition: "height 400ms ease"
                    }}
                  />
                  <span style={{ fontSize: 10, color: "var(--soft)" }}>{bucket.date}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Third Row */}
      <div className="dash-grid-2">
        {/* Team Leaderboard */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Team Leaderboard</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Top performers for selected period</p>
            </div>
          </div>
          <div style={{ display: "grid", gap: 12 }}>
            {leaderboardLoading ? <p className="muted" style={{ fontSize: 13 }}>Loading team activity…</p> : leaderboard.length === 0 ? <p className="muted" style={{ fontSize: 13 }}>No team task activity for this period.</p> : leaderboard.map((member, i) => (
              <div key={member._id} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span style={{ fontSize: 16, fontWeight: 800, color: i === 0 ? "var(--warning)" : i === 1 ? "var(--muted)" : i === 2 ? "#cd7f32" : "var(--soft)", width: 24, textAlign: "center" }}>
                  {i + 1}
                </span>
                <Avatar name={member.name} size={36} />
                <div style={{ flex: 1 }}>
                  <p style={{ margin: "0 0 2px", fontWeight: 600, fontSize: 14 }}>{member.name}</p>
                  <div style={{ display: "flex", gap: 12 }}>
                    <span className="muted" style={{ fontSize: 11 }}>{member.tasks} tasks</span>
                    <span className="muted" style={{ fontSize: 11 }}>{member.aiRequests} AI requests</span>
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <p style={{ margin: "0 0 2px", fontSize: 14, fontWeight: 700, color: "var(--success)" }}>{member.efficiency}%</p>
                  <ProgressBar value={member.efficiency} max={100} color="var(--success)" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* AI Analytics */}
        <div className="stat-card" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>AI Usage Analytics</p>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>Actual usage for selected period</p>
            </div>
            <div className="logo-mark" style={{ width: 36, height: 36, background: "linear-gradient(135deg, var(--purple), var(--primary))" }}>
              <Zap size={18} />
            </div>
          </div>

          {aiLoading ? (
            <div className="muted" style={{ fontSize: 13, padding: 8 }}>Loading AI usage…</div>
          ) : !aiSummary ? (
            <div className="muted" style={{ fontSize: 13, padding: 8 }}>AI usage data unavailable</div>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {aiSummary.mostUsedModel && (
                <div style={{ padding: 14, border: "1px solid var(--border)", borderRadius: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="muted" style={{ fontSize: 13 }}>Most Used Model</span>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{aiSummary.mostUsedModel}</span>
                  </div>
                </div>
              )}

              {[
                { label: "Total Tokens", value: aiSummary.tokensAvailable ? (aiSummary.totalTokens ?? 0).toLocaleString() : "unavailable", icon: Code },
                { label: "Avg Response Time", value: aiSummary.avgRequestDurationMs != null ? `${(aiSummary.avgRequestDurationMs / 1000).toFixed(1)}s` : "—", icon: Clock },
                { label: "Success Rate", value: aiSummary.total > 0 ? `${Math.round((aiSummary.completed / aiSummary.total) * 100)}%` : "—", icon: TrendingUp }
              ].map((stat) => (
                <div key={stat.label} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 14px", border: "1px solid var(--border)", borderRadius: 12 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: "color-mix(in srgb, var(--purple) 15%, transparent)", display: "grid", placeItems: "center" }}>
                    <stat.icon size={16} color="var(--purple)" />
                  </div>
                  <div style={{ flex: 1 }}>
                    <p className="muted" style={{ margin: "0 0 2px", fontSize: 12 }}>{stat.label}</p>
                    <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{stat.value}</p>
                  </div>
                </div>
              ))}

              {aiByTool && aiByTool.length > 0 && (
                <div style={{ padding: 14, border: "1px solid var(--border)", borderRadius: 12 }}>
                  <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 700 }}>By Tool</p>
                  <div style={{ display: "grid", gap: 8 }}>
                    {aiByTool.slice(0, 4).map((row) => (
                      <div key={row._id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 12, color: "var(--muted)" }}>{row._id}</span>
                        <span style={{ fontSize: 12, fontWeight: 700 }}>{row.total}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ padding: 14, background: "color-mix(in srgb, var(--purple) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--purple) 25%, transparent)", borderRadius: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 14 }}>Requests This Period</p>
                    <p className="muted" style={{ margin: 0, fontSize: 12 }}>{aiSummary.completed} completed · {aiSummary.failed} failed · {aiSummary.cancelled} cancelled</p>
                  </div>
                  <ProgressRing value={aiSummary.completed} max={Math.max(aiSummary.total, 1)} size={48} stroke={5} color="var(--purple)" />
                </div>
                {aiSummary.total > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <ProgressBar value={aiSummary.completed} max={aiSummary.total} color="linear-gradient(90deg, var(--purple), var(--primary))" />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
