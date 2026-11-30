"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import {
  Activity,
  BookOpen,
  Box,
  CheckCircle2,
  Copy,
  FileText,
  FolderKanban,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Webhook,
  ArrowUp,
  ArrowRight,
} from "lucide-react";
import {
  ConfirmDialog,
  EmptyState,
  PageHeader,
  StatCard,
  StatusBadge,
  toast,
} from "@/components/dashboard-ui";
import { Crumb, Drawer } from "@/components/workspace-primitives";
import { api } from "@/lib/api";
import { helpArticles } from "@/lib/mock/remaining-pages";
export function WorkspacePage({ kind }) {
  const [rows, setRows] = useState([]),
    [q, setQ] = useState(""),
    [sel, setSel] = useState(null),
    [modal, setModal] = useState(false);
  if (kind === "Help") return <Help />;
  if (kind === "Search") return <DashboardSearch />;
  const filtered = rows.filter((x) =>
    JSON.stringify(x).toLowerCase().includes(q.toLowerCase()),
  );
  function add() {
    setRows((p) => [
      {
        id: Date.now(),
        name: `New ${kind.slice(0, -1)}`,
        title: `New ${kind.slice(0, -1)}`,
        status: "active",
        description: "Newly configured workspace item",
        created: "Today",
      },
      ...p,
    ]);
    setModal(false);
    toast(`${kind.slice(0, -1)} created successfully.`);
  }
  return (
    <div>
      <Crumb items={["Dashboard", kind]} />
      <PageHeader
        title={kind}
        subtitle={
          kind === "Search"
            ? "Find anything across your DevFlow workspace."
            : kind === "Feedback"
              ? "Help us improve DevFlow AI by sharing ideas, issues, and suggestions."
              : kind === "Integrations"
                ? "Connect DevFlow AI with the tools your team already uses."
                : "Connect DevFlow AI events to your external applications and automation systems."
        }
      >
        {kind !== "Search" && (
          <button
            className="btn btn-primary"
            onClick={() => setModal(true)}
            type="button"
          >
            <Plus size={16} />
            {kind === "Feedback"
              ? "Submit Feedback"
              : kind === "Webhooks"
                ? "Create Webhook"
                : "Connect Integration"}
          </button>
        )}
      </PageHeader>
      {kind === "Webhooks" && (
        <div className="dash-grid-4 mt-6">
          <StatCard label="Active Webhooks" value={String(8).toLocaleString()} />
          <StatCard label="Deliveries Today" value={String(2481).toLocaleString()} />
          <StatCard label="Successful" value={String(2436).toLocaleString()} />
          <StatCard label="Success rate" value="98.1%" />
        </div>
      )}
      <section className="card p-5 mt-6">
        <label className="dash-search mb-4">
          <Search size={16} />
          <input
            autoFocus={kind === "Search"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              kind === "Search"
                ? "Search projects, tasks, files, AI..."
                : `Search ${kind.toLowerCase()}...`
            }
          />
        </label>
        {!filtered.length ? (
          <EmptyState
            icon={Search}
            title={`No ${kind.toLowerCase()} found`}
            description="Try another search or create a new item."
          />
        ) : (
          <div
            className={kind === "Integrations" ? "dash-grid-3" : "grid gap-3"}
          >
            {filtered.map((x) => (
              <article
                className="rounded-xl border border-(--border) p-4 bg-(--bg)"
                key={x.id || x.name || x.title}
              >
                <div className="flex justify-between gap-3">
                  <div>
                    <span className="badge">
                      {x.category || x.type || "Workspace"}
                    </span>
                    <h3 className="mb-1">{x.name || x.title}</h3>
                    <p className="muted text-sm m-0">
                      {x.description || x.endpoint || x.resource}
                    </p>
                  </div>
                  {x.status && <StatusBadge status={x.status} />}
                </div>
                <div className="flex gap-2 mt-3">
                  <button
                    className="btn btn-ghost"
                    onClick={() => setSel(x)}
                    type="button"
                  >
                    View
                  </button>
                  {kind === "Webhooks" && (
                    <button
                      className="btn btn-outline"
                      onClick={() => toast("Webhook delivered successfully.")}
                      type="button"
                    >
                      Retry
                    </button>
                  )}
                  {kind === "Feedback" && (
                    <button
                      className="btn btn-outline"
                      onClick={() => {
                        setRows((p) =>
                          p.map((y) =>
                            y === x ? { ...y, votes: y.votes + 1 } : y,
                          ),
                        );
                        toast("Vote recorded");
                      }}
                      type="button"
                    >
                      <ArrowUp size={14} /> {x.votes}
                    </button>
                  )}
                  {kind === "Integrations" && (
                    <button
                      className="btn btn-outline"
                      onClick={() => toast(`${x.name} connected successfully.`)}
                      type="button"
                    >
                      {x.status === "Connected" ? "Manage" : "Connect"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <ConfirmDialog
        open={modal}
        title={`Create ${kind.slice(0, -1)}`}
        description="This is a local frontend-only simulation using fictional data."
        confirmLabel="Create"
        onConfirm={add}
        onCancel={() => setModal(false)}
      />
      <Drawer
        open={!!sel}
        title={`${kind.slice(0, -1)} details`}
        onClose={() => setSel(null)}
      >
        {sel && (
          <>
            <pre className="terminal-panel">{JSON.stringify(sel, null, 2)}</pre>
            <button
              className="btn btn-outline mt-3"
              onClick={() => {
                navigator.clipboard?.writeText(JSON.stringify(sel));
                toast("Copied");
              }}
              type="button"
            >
              <Copy size={15} />
              Copy details
            </button>
          </>
        )}
      </Drawer>
    </div>
  );
}
const dashboardSearchIcons = {
  Projects: FolderKanban,
  Tasks: Activity,
  Files: FileText,
  AI: BookOpen,
};

function DashboardSearch() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const term = query.trim().slice(0, 100);
  const safeTerm = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setQuery(initialQuery.slice(0, 100));
  }, []);

  useEffect(() => {
    if (term.length < 1) {
      setResults([]);
      setLoading(false);
      setError("");
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError("");
    const timer = setTimeout(async () => {
      const responses = await Promise.allSettled([
        api.projects.list({ search: safeTerm, limit: 8 }),
        api.tasks.list({ search: safeTerm, limit: 8 }),
        api.files.listWorkspace({ search: safeTerm, limit: 8 }),
        api.ai.conversations(term),
      ]);

      if (!active) return;
      const next = [];
      const [projectsResponse, tasksResponse, filesResponse, conversationsResponse] = responses;

      if (projectsResponse.status === "fulfilled") {
        (projectsResponse.value?.data?.projects || []).forEach((project) => next.push({
          id: `project-${project._id}`,
          type: "Projects",
          title: project.name,
          description: project.description || "Workspace project",
          href: `/dashboard/projects/${encodeURIComponent(project._id)}`,
          date: project.updatedAt,
        }));
      }
      if (tasksResponse.status === "fulfilled") {
        (tasksResponse.value?.data?.tasks || []).forEach((task) => next.push({
          id: `task-${task._id}`,
          type: "Tasks",
          title: task.title,
          description: task.description || `Task in ${task.project?.name || "your workspace"}`,
          href: "/dashboard/tasks",
          date: task.updatedAt,
        }));
      }
      if (filesResponse.status === "fulfilled") {
        (filesResponse.value?.data?.files || []).forEach((file) => next.push({
          id: `file-${file._id}`,
          type: "Files",
          title: file.name || file.originalName,
          description: file.project?.name ? `File in ${file.project.name}` : "Workspace file",
          href: file.project?._id
            ? `/dashboard/projects/${encodeURIComponent(file.project.slug || file.project._id)}/files`
            : "/dashboard/files",
          date: file.updatedAt || file.createdAt,
        }));
      }
      if (conversationsResponse.status === "fulfilled") {
        (conversationsResponse.value?.data?.conversations || []).forEach((conversation) => next.push({
          id: `conversation-${conversation._id}`,
          type: "AI",
          title: conversation.title || "AI conversation",
          description: conversation.model || "AI conversation",
          href: `/dashboard/ai/chat?conversation=${encodeURIComponent(conversation._id)}`,
          date: conversation.updatedAt,
        }));
      }

      const failures = responses.filter((response) => response.status === "rejected").length;
      if (failures === responses.length) {
        setError("Search is temporarily unavailable. Please try again.");
        setResults([]);
      } else {
        setResults(next);
      }
      setLoading(false);
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [term, safeTerm]);

  const visibleResults = results.filter((result) => filter === "All" || result.type === filter);
  const filters = ["All", "Projects", "Tasks", "Files", "AI"];

  return (
    <div className="dashboard-search-page">
      <Crumb items={["Dashboard", "Search"]} />
      <PageHeader title="Search" subtitle="Find projects, tasks, files, and AI conversations across your workspace." />
      <div className="dashboard-search-input" role="search">
        <Search size={20} />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your workspace..."
          maxLength={100}
          aria-label="Search workspace"
        />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">Clear</button>}
      </div>

      {term.length < 1 ? (
        <section className="dashboard-search-welcome card">
          <div className="dashboard-search-welcome-icon"><Search size={22} /></div>
          <h2>Search your workspace</h2>
          <p>Search projects, tasks, files, and AI conversations across your workspace.</p>
          <div className="dashboard-search-shortcuts">
            <Link href="/dashboard/projects">Browse projects</Link>
            <Link href="/dashboard/tasks">View tasks</Link>
            <Link href="/dashboard/files">Browse files</Link>
          </div>
        </section>
      ) : (
        <>
          <div className="dashboard-search-toolbar">
            <div className="filter-bar" aria-label="Filter search results">
              {filters.map((value) => (
                <button
                  className={`filter-chip${filter === value ? " active" : ""}`}
                  key={value}
                  onClick={() => setFilter(value)}
                  type="button"
                  aria-pressed={filter === value}
                >
                  {value}
                </button>
              ))}
            </div>
            {!loading && !error && <span className="muted">{visibleResults.length} results</span>}
          </div>

          {loading ? (
            <div className="dashboard-search-loading" role="status">
              <Loader2 size={22} className="spin" /> Searching your workspace...
            </div>
          ) : error ? (
            <div className="dashboard-search-message card" role="alert">{error}</div>
          ) : visibleResults.length ? (
            <section className="dashboard-search-results" aria-label="Search results">
              {visibleResults.map((result) => {
                const Icon = dashboardSearchIcons[result.type] || Search;
                return (
                  <Link className="dashboard-search-result card" href={result.href} key={result.id}>
                    <span className="dashboard-search-result-icon"><Icon size={18} /></span>
                    <span className="dashboard-search-result-copy">
                      <span className="dashboard-search-result-type">{result.type}</span>
                      <strong>{result.title}</strong>
                      <span className="muted">{result.description}</span>
                    </span>
                    {result.date && <time>{new Date(result.date).toLocaleDateString()}</time>}
                    <ArrowRight size={16} />
                  </Link>
                );
              })}
            </section>
          ) : (
            <div className="dashboard-search-message card">
              <Search size={20} />
              <div><strong>No results for &quot;{term}&quot;</strong><p className="muted">Try a different phrase or search another category.</p></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Help() {
  const [open, setOpen] = useState(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All topics");
  const categories = ["All topics", ...new Set(helpArticles.map((article) => article.category))];
  const normalizedQuery = query.trim().toLowerCase();
  const filteredArticles = helpArticles.filter((article) =>
    (category === "All topics" || article.category === category) &&
    `${article.title} ${article.category} ${article.description}`.toLowerCase().includes(normalizedQuery),
  );
  return (
    <div>
      <Crumb items={["Dashboard", "Help Center"]} />
      <PageHeader
        title="Help Center"
        subtitle="Search practical guides and answers for your Devflow AI workspace."
      >
        <Link className="btn btn-outline" href="/contact">Contact support</Link>
      </PageHeader>
      <section className="card card-pad dashboard-help-search">
        <label className="dash-search w-full">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search guides, topics, and keywords..."
            aria-label="Search help articles"
          />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">x</button>}
        </label>
      </section>

      <section className="dashboard-help-topics" aria-label="Filter help by topic">
        {categories.map((topic) => (
          <button
            className={`dashboard-help-topic${category === topic ? " active" : ""}`}
            key={topic}
            onClick={() => setCategory(topic)}
            type="button"
            aria-pressed={category === topic}
          >
            {topic}
          </button>
        ))}
      </section>

      <section className="dashboard-help-results">
        <div className="dashboard-help-results-heading">
          <div>
            <h2>{normalizedQuery || category !== "All topics" ? "Search results" : "Browse all guides"}</h2>
            <p className="muted">{filteredArticles.length} {filteredArticles.length === 1 ? "guide" : "guides"}</p>
          </div>
          {(normalizedQuery || category !== "All topics") && (
            <button className="btn btn-ghost" onClick={() => { setQuery(""); setCategory("All topics"); }} type="button">
              Clear filters
            </button>
          )}
        </div>
        {filteredArticles.length ? (
          <div className="dashboard-help-article-grid">
            {filteredArticles.map((article) => (
              <article className="dashboard-help-article card" key={article.id}>
                <div className="dashboard-help-article-icon"><BookOpen size={18} /></div>
                <span className="badge">{article.category}</span>
                <h3>{article.title}</h3>
                <p>{article.description}</p>
                <div className="dashboard-help-article-footer">
                  <span>{article.updated}</span>
                  <button type="button" onClick={() => setOpen(article)}>Read guide <span aria-hidden="true">&gt;</span></button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="card dashboard-help-empty">
            <EmptyState icon={Search} title="No guides found" description="Try another search or choose a different topic." />
          </div>
        )}
      </section>
      <Drawer
        open={!!open}
        title={open?.title || "Help article"}
        onClose={() => setOpen(null)}
      >
        {open && (
          <div className="dashboard-help-article-detail">
            <div className="dashboard-help-article-meta">
              <span className="badge">{open.category}</span>
              <span>{open.updated}</span>
              <span>4 min read</span>
            </div>
            <p className="dashboard-help-article-intro">{open.description}</p>
            <div className="dashboard-help-support">
              <HelpCircle size={19} aria-hidden="true" />
              <div>
                <strong>Need more help?</strong>
                <p>Contact support and tell us where you got stuck. We will help you find the right next step.</p>
              </div>
              <Link href="/contact">Contact support</Link>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
function ReportSeries({ title, description, items, valueKey, valueLabel, secondaryKey, secondaryLabel }) {
  const points = (items || []).slice(-10);
  const maximum = Math.max(1, ...points.map((item) => Number(item[valueKey]) || 0));
  return <div className="card p-5 admin-report-panel">
    <div className="admin-report-panel-heading"><div><h3>{title}</h3><p className="muted">{description}</p></div></div>
    {points.length ? <div className="admin-report-series">{points.map((item, index) => {
      const date = item._id ? new Date(`${item._id}T00:00:00`) : null;
      const dateLabel = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : item._id || `Entry ${index + 1}`;
      const value = Number(item[valueKey]) || 0;
      return <div className="admin-report-series-row" key={item._id || index}><div className="admin-report-series-label"><span>{dateLabel}</span><strong>{value.toLocaleString()} {valueLabel}{secondaryKey ? ` · ${(Number(item[secondaryKey]) || 0).toLocaleString()} ${secondaryLabel}` : ""}</strong></div><div className="admin-ai-usage-track"><i style={{ width: `${Math.max(value > 0 ? 3 : 0, (value / maximum) * 100)}%` }} /></div></div>;
    })}</div> : <p className="muted admin-report-empty">No data was recorded during this period.</p>}
  </div>;
}

export function AdminPage({ section = "Overview" }) {
  const [tab, setTab] = useState("7 Days"),
    [selected, setSelected] = useState(null),
    [loading, setLoading] = useState(true),
    [data, setData] = useState(null),
    [error, setError] = useState(null),
    [refreshKey, setRefreshKey] = useState(0),
    [auditPage, setAuditPage] = useState(1),
    [auditFilterInput, setAuditFilterInput] = useState(""),
    [auditFilter, setAuditFilter] = useState(""),
    [subscriptionPage, setSubscriptionPage] = useState(1),
    [subscriptionStatus, setSubscriptionStatus] = useState("all"),
    [userPage, setUserPage] = useState(1),
    [userSearchInput, setUserSearchInput] = useState(""),
    [userSearch, setUserSearch] = useState(""),
    [userStatus, setUserStatus] = useState("all");

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        setError(null);
        let result;
        if (section === "Overview") {
          const [overviewResult, auditResult] = await Promise.allSettled([
            api.admin.overview(),
            api.admin.auditLogs({ page: 1, limit: 8 })
          ]);
          if (overviewResult.status === "rejected") throw overviewResult.reason;
          const overview = overviewResult.value?.data || overviewResult.value || {};
          const auditData = auditResult.status === "fulfilled" ? (auditResult.value?.data || auditResult.value || {}) : {};
          result = { data: { ...overview, recentActivity: auditData.logs || [], activityUnavailable: auditResult.status === "rejected" } };
        } else if (section === "Users") {
          result = await api.admin.users({ page: userPage, limit: 20, search: userSearch || undefined, status: userStatus });
        } else if (section === "AI Usage") {
          const to = new Date();
          const from = new Date(to);
          from.setTime(to.getTime() - (tab === "24 Hours" ? 24 : tab === "30 Days" ? 30 * 24 : 7 * 24) * 60 * 60 * 1000);
          result = await api.admin.aiUsage({ from: from.toISOString(), to: to.toISOString() });
        } else if (section === "Subscriptions") {
          result = await api.admin.subscriptions({ page: subscriptionPage, limit: 20, status: subscriptionStatus });
        } else if (section === "Reports") {
          const to = new Date();
          const from = new Date(to);
          from.setTime(to.getTime() - (tab === "24 Hours" ? 24 : tab === "30 Days" ? 30 * 24 : 7 * 24) * 60 * 60 * 1000);
          result = await api.admin.reports({ from: from.toISOString(), to: to.toISOString() });
        } else if (section === "Audit Logs") {
          result = await api.admin.auditLogs({ page: auditPage, limit: 20, action: auditFilter || undefined });
        }
        setData(result?.data || result);
      } catch (err) {
        setError(err.message || "Failed to load data");
        toast(err.message || "Failed to load data", "error");
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [section, refreshKey, tab, auditPage, auditFilter, subscriptionPage, subscriptionStatus, userPage, userSearch, userStatus]);

  const titles = {
    Overview: "Admin Overview",
    Users: "User Management",
    "AI Usage": "AI Usage",
    Subscriptions: "Subscriptions",
    Reports: "Reports",
    "Audit Logs": "Audit Logs",
  };

  const getRows = () => {
    if (!data) return [];
    if (section === "Overview") return data.recentActivity || [];
    if (section === "Users") return data.users || [];
    if (section === "Subscriptions") return data.subscriptions || [];
    if (section === "Audit Logs") return data.logs || [];
    return [];
  };

  const getStats = () => {
    if (!data) return [];
    if (section === "Reports") {
      const sum = (items, key) => (items || []).reduce((total, item) => total + (Number(item[key]) || 0), 0);
      return [
        { label: "New users", value: sum(data.userGrowth, "count") },
        { label: "New workspaces", value: sum(data.workspaceGrowth, "count") },
        { label: "Subscriptions tracked", value: (data.subscriptionDistribution || []).reduce((total, item) => total + (Number(item.count) || 0), 0) },
        { label: "AI requests", value: sum(data.aiUsage, "requests") }
      ];
    }
    if (section === "AI Usage") {
      return [
        { label: "Completed requests", value: data.totalRequests || 0 },
        { label: "Tokens processed", value: data.totalTokens || 0 },
        { label: "Tools used", value: data.byTool?.length || 0 },
        { label: "Models used", value: data.byModel?.length || 0 }
      ];
    }
    if (section === "Audit Logs") {
      return [
        { label: "Matching events", value: data.pagination?.total || 0 },
        { label: "Events on this page", value: data.logs?.length || 0 }
      ];
    }
    if (section === "Subscriptions") {
      return [
        { label: "Matching subscriptions", value: data.pagination?.total || 0 },
        { label: "Shown on this page", value: data.subscriptions?.length || 0 }
      ];
    }
    if (section === "Users") {
      return [
        { label: "Matching users", value: data.pagination?.total || 0 },
        { label: "Shown on this page", value: data.users?.length || 0 },
        { label: "Verified on this page", value: (data.users || []).filter((user) => user.isVerified).length }
      ];
    }
    if (section === "Overview") {
      return [
        { label: "Total Users", value: data.totalUsers || 0 },
        { label: "Recently Active (24h)", value: data.activeUsers || 0 },
        { label: "AI Requests (24h)", value: data.aiRequestsToday || 0 },
        { label: "Active Subscriptions", value: data.totalSubscriptions || 0 },
        { label: "Workspaces", value: data.totalWorkspaces || 0 },
        { label: "Projects", value: data.totalProjects || 0 }
      ];
    }
    return [];
  };

  const rows = getRows();
  const stats = getStats();

  return (
    <div>
      <PageHeader
        title={titles[section]}
        subtitle={
          section === "Overview"
            ? "Monitor platform health, users, AI usage, subscriptions, and system activity."
            : "Platform administration · Real backend data."
        }
      >
        {(section === "Overview" || section === "AI Usage" || section === "Audit Logs" || section === "Reports" || section === "Subscriptions" || section === "Users") && <button className="btn btn-outline" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading} type="button"><RefreshCw size={15} className={loading ? "admin-refresh-spinning" : ""} /> Refresh data</button>}
      </PageHeader>
      {loading && <div className="admin-overview-loading"><Loader2 size={20} /> Loading database data…</div>}
      {error && <div className="card admin-overview-error"><div><strong>Could not load admin data</strong><p>{error}</p></div><button className="btn btn-outline" onClick={() => setRefreshKey((value) => value + 1)} type="button">Try again</button></div>}
      {!loading && !error && (
        <>
          {stats.length > 0 && (
            <div className={`admin-overview-stats mt-6 ${section === "Overview" ? "is-overview" : section === "AI Usage" ? "is-ai-usage" : section === "Audit Logs" ? "is-audit" : section === "Reports" ? "is-reports" : section === "Subscriptions" ? "is-subscriptions" : section === "Users" ? "is-users" : ""}`}>
              {stats.map((stat) => (
                <StatCard key={stat.label} label={stat.label} value={Number(stat.value).toLocaleString()} />
              ))}
            </div>
          )}
          {section === "Users" ? <section className="card p-5 mt-6 admin-users-panel">
            <div className="admin-users-heading"><div><h2>Platform users</h2><p className="muted">User accounts stored in the database.</p></div><form className="admin-users-controls" onSubmit={(event) => { event.preventDefault(); setUserPage(1); setUserSearch(userSearchInput.trim()); }}><label className="admin-users-search"><Search size={15} /><input value={userSearchInput} onChange={(event) => setUserSearchInput(event.target.value)} placeholder="Search name or email" aria-label="Search users by name or email" /></label><select className="input" value={userStatus} onChange={(event) => { setUserStatus(event.target.value); setUserPage(1); }} aria-label="Filter users by verification status"><option value="all">All users</option><option value="verified">Verified</option><option value="unverified">Unverified</option></select><button className="btn btn-primary" type="submit">Search</button>{(userSearch || userStatus !== "all") && <button className="btn btn-ghost" onClick={() => { setUserSearch(""); setUserSearchInput(""); setUserStatus("all"); setUserPage(1); }} type="button">Clear</button>}</form></div>
            {rows.length === 0 ? <EmptyState icon={Search} title="No users found" description={userSearch || userStatus !== "all" ? "Try another search or clear the filters." : "User accounts will appear here after they register."} action={userSearch || userStatus !== "all" ? "Clear filters" : undefined} onAction={() => { setUserSearch(""); setUserSearchInput(""); setUserStatus("all"); setUserPage(1); }} /> : <div className="admin-overview-table-wrap"><table className="data-table admin-users-table"><thead><tr><th>User</th><th>Role</th><th>Verification</th><th>Sign-in provider</th><th>Joined</th><th /></tr></thead><tbody>{rows.map((user, index) => <tr key={user._id || index}><td><div className="admin-user-cell"><span className="admin-audit-avatar">{(user.name || user.email || "U").slice(0, 1).toUpperCase()}</span><div><strong>{user.name || "Unnamed user"}</strong><span className="muted">{user.email || "No email"}</span></div></div></td><td><span className="admin-user-role">{user.role || "user"}</span></td><td><span className={`admin-user-verification ${user.isVerified ? "is-verified" : "is-unverified"}`}><i />{user.isVerified ? "Verified" : "Unverified"}</span></td><td>{user.provider || "Email"}</td><td>{user.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—"}</td><td><button className="btn btn-ghost" onClick={() => setSelected(user)} type="button">Details</button></td></tr>)}</tbody></table></div>}
            <div className="admin-audit-pagination"><span className="muted">Page {data?.pagination?.page || userPage} of {Math.max(1, data?.pagination?.pages || 1)} · {Number(data?.pagination?.total || 0).toLocaleString()} users</span><div><button className="btn btn-outline" disabled={loading || userPage <= 1} onClick={() => setUserPage((page) => Math.max(1, page - 1))} type="button">Previous</button><button className="btn btn-outline" disabled={loading || userPage >= (data?.pagination?.pages || 1)} onClick={() => setUserPage((page) => page + 1)} type="button">Next</button></div></div>
          </section> : section === "Subscriptions" ? <section className="card p-5 mt-6 admin-subscriptions-panel">
            <div className="admin-subscriptions-heading"><div><h2>Platform subscriptions</h2><p className="muted">Plans and billing status stored for each workspace.</p></div><label className="admin-subscriptions-filter"><span>Status</span><select className="input" value={subscriptionStatus} onChange={(event) => { setSubscriptionStatus(event.target.value); setSubscriptionPage(1); }}><option value="all">All statuses</option><option value="active">Active</option><option value="canceled">Canceled</option><option value="past_due">Past due</option></select></label></div>
            {rows.length === 0 ? <EmptyState icon={Activity} title="No subscriptions found" description={subscriptionStatus === "all" ? "Subscription records will appear here when workspaces subscribe to a plan." : `No ${subscriptionStatus.replaceAll("_", " ")} subscriptions were found.`} /> : <div className="admin-overview-table-wrap"><table className="data-table admin-subscriptions-table"><thead><tr><th>Workspace</th><th>Plan</th><th>Status</th><th>Amount</th><th>Billing</th><th>Renewal / end</th><th>Created</th><th /></tr></thead><tbody>{rows.map((subscription, index) => <tr key={subscription._id || index}><td><strong className="admin-subscription-workspace">{subscription.workspace?.name || "Unknown workspace"}</strong></td><td><span className={`admin-subscription-plan plan-${subscription.plan || "unknown"}`}>{subscription.plan || "Unknown"}</span></td><td><StatusBadge status={subscription.status || "unknown"} /></td><td>{new Intl.NumberFormat(undefined, { style: "currency", currency: subscription.currency || "INR", maximumFractionDigits: 2 }).format(Number(subscription.amount || 0))}</td><td>{subscription.billingInterval || "—"}</td><td>{subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—"}</td><td>{subscription.createdAt ? new Date(subscription.createdAt).toLocaleDateString() : "—"}</td><td><button className="btn btn-ghost" onClick={() => setSelected(subscription)} type="button">Details</button></td></tr>)}</tbody></table></div>}
            <div className="admin-audit-pagination"><span className="muted">Page {data?.pagination?.page || subscriptionPage} of {Math.max(1, data?.pagination?.pages || 1)} · {Number(data?.pagination?.total || 0).toLocaleString()} subscriptions</span><div><button className="btn btn-outline" disabled={loading || subscriptionPage <= 1} onClick={() => setSubscriptionPage((page) => Math.max(1, page - 1))} type="button">Previous</button><button className="btn btn-outline" disabled={loading || subscriptionPage >= (data?.pagination?.pages || 1)} onClick={() => setSubscriptionPage((page) => page + 1)} type="button">Next</button></div></div>
          </section> : section === "Reports" ? <section className="admin-reports-content mt-6">
            <div className="admin-reports-toolbar"><div><h2>Platform reports</h2><p className="muted">Aggregated database activity for the selected period.</p></div><div className="admin-ai-range" role="group" aria-label="Report date range">{["24 Hours", "7 Days", "30 Days"].map((range) => <button key={range} className={`btn ${tab === range ? "btn-primary" : "btn-ghost"}`} onClick={() => setTab(range)} type="button">{range}</button>)}</div></div>
            <div className="admin-reports-grid">
              <ReportSeries title="User growth" description="New accounts created by day" items={data?.userGrowth || []} valueKey="count" valueLabel="users" />
              <ReportSeries title="Workspace growth" description="New workspaces created by day" items={data?.workspaceGrowth || []} valueKey="count" valueLabel="workspaces" />
              <ReportSeries title="AI usage" description="Completed requests and token usage by day" items={data?.aiUsage || []} valueKey="requests" valueLabel="requests" secondaryKey="tokens" secondaryLabel="tokens" />
              <div className="card p-5 admin-report-panel"><div className="admin-report-panel-heading"><div><h3>Subscription plans</h3><p className="muted">Distribution across all stored subscriptions</p></div></div>{(data?.subscriptionDistribution || []).length ? <div className="admin-report-plan-list">{data.subscriptionDistribution.map((plan, index, plans) => { const total = Math.max(1, plans.reduce((sum, item) => sum + (Number(item.count) || 0), 0)); return <div className="admin-report-plan" key={plan._id || `plan-${index}`}><div><strong>{plan._id || "Unspecified plan"}</strong><span>{Number(plan.count || 0).toLocaleString()}</span></div><div className="admin-ai-usage-track"><i style={{ width: `${Math.max(2, (Number(plan.count || 0) / total) * 100)}%` }} /></div></div>; })}</div> : <p className="muted admin-report-empty">No subscription records are available.</p>}</div>
            </div>
          </section> : section === "Audit Logs" ? <section className="card p-5 mt-6 admin-audit-panel">
            <div className="admin-audit-heading"><div><h2>Platform audit trail</h2><p className="muted">Events recorded in the database, newest first.</p></div><form className="admin-audit-search" onSubmit={(event) => { event.preventDefault(); setAuditPage(1); setAuditFilter(auditFilterInput.trim()); }}><label><Search size={15} /><input value={auditFilterInput} onChange={(event) => setAuditFilterInput(event.target.value)} placeholder="Filter by action…" aria-label="Filter audit logs by action" /></label><button className="btn btn-primary" type="submit">Filter</button>{auditFilter && <button className="btn btn-ghost" onClick={() => { setAuditFilter(""); setAuditFilterInput(""); setAuditPage(1); }} type="button">Clear</button>}</form></div>
            {rows.length === 0 ? <EmptyState icon={Activity} title={auditFilter ? "No matching audit events" : "No audit events yet"} description={auditFilter ? "Try a different action name or clear the filter." : "Database audit events will appear here as platform activity occurs."} action={auditFilter ? "Clear filter" : undefined} onAction={() => { setAuditFilter(""); setAuditFilterInput(""); setAuditPage(1); }} /> : <div className="admin-overview-table-wrap"><table className="data-table admin-audit-table"><thead><tr><th>Actor</th><th>Action</th><th>Resource</th><th>Workspace</th><th>Time</th><th /></tr></thead><tbody>{rows.map((event, index) => <tr key={event._id || index}><td><div className="admin-audit-actor"><span className="admin-audit-avatar">{(event.actor?.name || event.actor?.email || "S").slice(0, 1).toUpperCase()}</span><span>{event.actor?.name || event.actor?.email || "System"}</span></div></td><td><span className="admin-event-action">{String(event.action || "updated").replaceAll("_", " ")}</span></td><td><span className="admin-audit-resource">{event.metadata?.title || event.entityType || "Workspace"}</span><small className="muted">{event.entityId ? `ID ${event.entityId}` : ""}</small></td><td>{event.workspace?.name || "—"}</td><td>{event.createdAt ? new Date(event.createdAt).toLocaleString() : "—"}</td><td><button className="btn btn-ghost" onClick={() => setSelected(event)} type="button">Details</button></td></tr>)}</tbody></table></div>}
            <div className="admin-audit-pagination"><span className="muted">Page {data?.pagination?.page || auditPage} of {Math.max(1, data?.pagination?.pages || 1)} · {Number(data?.pagination?.total || 0).toLocaleString()} events</span><div><button className="btn btn-outline" disabled={loading || auditPage <= 1} onClick={() => setAuditPage((page) => Math.max(1, page - 1))} type="button">Previous</button><button className="btn btn-outline" disabled={loading || auditPage >= (data?.pagination?.pages || 1)} onClick={() => setAuditPage((page) => page + 1)} type="button">Next</button></div></div>
          </section> : section === "AI Usage" ? <section className="admin-ai-usage-content mt-6">
            <div className="card p-5 admin-ai-usage-panel">
              <div className="admin-ai-usage-heading"><div><h2>Usage by tool</h2><p className="muted">Completed requests and tokens for the selected period.</p></div><div className="admin-ai-range" role="group" aria-label="AI usage date range">{["24 Hours", "7 Days", "30 Days"].map((range) => <button key={range} className={`btn ${tab === range ? "btn-primary" : "btn-ghost"}`} onClick={() => setTab(range)} type="button">{range}</button>)}</div></div>
              <div className="admin-ai-usage-list">{(data?.byTool || []).length ? data.byTool.map((item, index, items) => { const maxCount = Math.max(1, ...items.map((row) => Number(row.count) || 0)); return <div className="admin-ai-usage-row" key={item._id || `tool-${index}`}><div className="admin-ai-usage-row-top"><strong>{item._id || "Unspecified tool"}</strong><span>{Number(item.count || 0).toLocaleString()} requests · {Number(item.tokens || 0).toLocaleString()} tokens</span></div><div className="admin-ai-usage-track"><i style={{ width: `${Math.max(2, (Number(item.count || 0) / maxCount) * 100)}%` }} /></div></div>; }) : <EmptyState icon={Activity} title="No AI requests in this period" description="Completed AI executions recorded in the database will appear here." />}</div>
            </div>
            <div className="card p-5 admin-ai-usage-panel"><div className="admin-ai-usage-heading"><div><h2>Usage by model</h2><p className="muted">Request and token totals grouped by model.</p></div></div>{(data?.byModel || []).length ? <div className="admin-ai-model-list">{data.byModel.map((item, index) => <div className="admin-ai-model-row" key={item._id || `model-${index}`}><span className="admin-ai-model-mark">AI</span><div><strong>{item._id || "Unspecified model"}</strong><span className="muted">{Number(item.count || 0).toLocaleString()} requests</span></div><b>{Number(item.tokens || 0).toLocaleString()} <small>tokens</small></b></div>)}</div> : <p className="muted admin-ai-empty-models">No model usage for this period.</p>}</div>
          </section> : section === "Overview" ? <section className="card p-5 mt-6 admin-overview-activity">
            <div className="admin-overview-section-heading"><div><h2>Recent platform activity</h2><p className="muted">Latest events recorded across the workspace.</p></div><Link href="/admin/audit-logs" className="btn btn-outline">View audit log <ArrowRight size={15} /></Link></div>
            {rows.length === 0 ? <EmptyState icon={Activity} title="No recent activity" description={data?.activityUnavailable ? "Audit events could not be loaded. You can still review platform totals above." : "Platform events will appear here as users work in their workspace."} /> : <div className="admin-overview-table-wrap"><table className="data-table admin-overview-table"><thead><tr><th>Actor</th><th>Action</th><th>Resource</th><th>Date</th><th /></tr></thead><tbody>{rows.map((event, index) => <tr key={event._id || index}><td>{event.actor?.name || event.actor?.email || "System"}</td><td><span className="admin-event-action">{String(event.action || "updated").replaceAll("_", " ")}</span></td><td>{event.metadata?.title || event.entityType || "Workspace"}</td><td>{event.createdAt ? new Date(event.createdAt).toLocaleString() : "—"}</td><td><button className="btn btn-ghost" onClick={() => setSelected(event)} type="button">Details</button></td></tr>)}</tbody></table></div>}
          </section> : <section className="card p-5 mt-6">
            <div className="flex justify-between mb-4">
              <h2 className="m-0">{section} overview</h2>
              {section !== "Overview" && (
                <div className="flex gap-2">
                  {["24 Hours", "7 Days", "30 Days"].map((x) => (
                    <button
                      key={x}
                      className={`btn ${tab === x ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => setTab(x)}
                      type="button"
                    >
                      {x}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {rows.length === 0 ? (
              <EmptyState icon={Search} title="No data found" description="No records available for this section" />
            ) : (
              <table className="data-table mt-5">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Details</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x, i) => (
                    <tr key={x._id || i}>
                      <td>{x.name || x.actor?.name || x.email || "N/A"}</td>
                      <td>
                        <StatusBadge status={x.status || "active"} />
                      </td>
                      <td>{x.createdAt ? new Date(x.createdAt).toLocaleDateString() : x.created || "N/A"}</td>
                      <td>{x.action || x.amount || x.email || "N/A"}</td>
                      <td>
                        <button
                          className="btn btn-ghost"
                          onClick={() => setSelected(x)}
                          type="button"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {section === "Reports" && (
              <button
                className="btn btn-primary mt-4"
                onClick={() => toast("Report generated")}
                type="button"
              >
                <FileText size={15} />
                Generate Report
              </button>
            )}
          </section>}
          <Drawer
            open={!!selected}
            title={`${section} details`}
            onClose={() => setSelected(null)}
          >
            {selected && section === "Users" ? <div className="admin-user-detail">
              <span className="admin-audit-avatar admin-user-detail-avatar">{(selected.name || selected.email || "U").slice(0, 1).toUpperCase()}</span>
              <h3>{selected.name || "Unnamed user"}</h3>
              <p className="muted">{selected.email || "No email address"}</p>
              <dl><div><dt>Role</dt><dd>{selected.role || "user"}</dd></div><div><dt>Verification</dt><dd>{selected.isVerified ? "Verified" : "Unverified"}</dd></div><div><dt>Provider</dt><dd>{selected.provider || "Email"}</dd></div><div><dt>Joined</dt><dd>{selected.createdAt ? new Date(selected.createdAt).toLocaleString() : "Unknown"}</dd></div><div><dt>User ID</dt><dd>{selected._id}</dd></div></dl>
            </div> : selected && (
              <pre className="terminal-panel">
                {JSON.stringify(selected, null, 2)}
              </pre>
            )}
          </Drawer>
        </>
      )}
    </div>
  );
}
