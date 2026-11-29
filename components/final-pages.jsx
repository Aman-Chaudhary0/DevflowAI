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
export function AdminPage({ section = "Overview" }) {
  const [tab, setTab] = useState("7 Days"),
    [selected, setSelected] = useState(null),
    [confirm, setConfirm] = useState(false),
    [loading, setLoading] = useState(true),
    [data, setData] = useState(null),
    [error, setError] = useState(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        setError(null);
        let result;
        if (section === "Overview") {
          result = await api.admin.overview();
        } else if (section === "Users") {
          result = await api.admin.users({ page: 1, limit: 20 });
        } else if (section === "AI Usage") {
          result = await api.admin.aiUsage();
        } else if (section === "Subscriptions") {
          result = await api.admin.subscriptions({ page: 1, limit: 20 });
        } else if (section === "Reports") {
          result = await api.admin.reports();
        } else if (section === "Audit Logs") {
          result = await api.admin.auditLogs({ page: 1, limit: 20 });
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
  }, [section]);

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
    if (section === "Overview") return [];
    if (section === "Users") return data.users || [];
    if (section === "Subscriptions") return data.subscriptions || [];
    if (section === "Audit Logs") return data.logs || [];
    return [];
  };

  const getStats = () => {
    if (!data) return [];
    if (section === "Overview") {
      return [
        { label: "Total Users", value: data.totalUsers || 0 },
        { label: "Active Users", value: data.activeUsers || 0 },
        { label: "AI Requests Today", value: data.aiRequestsToday || 0 },
        { label: "Total Subscriptions", value: data.totalSubscriptions || 0 }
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
      />
      {loading && <div style={{ padding: "24px", textAlign: "center" }}>Loading...</div>}
      {error && <div style={{ padding: "24px", color: "var(--danger)" }}>Error: {error}</div>}
      {!loading && !error && (
        <>
          {stats.length > 0 && (
            <div className="dash-grid-4 mt-6">
              {stats.map((stat) => (
                <StatCard key={stat.label} label={stat.label} value={String(stat.value)} />
              ))}
            </div>
          )}
          <section className="card p-5 mt-6">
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
          </section>
          <Drawer
            open={!!selected}
            title={`${section} details`}
            onClose={() => setSelected(null)}
          >
            {selected && (
              <pre className="terminal-panel">
                {JSON.stringify(selected, null, 2)}
              </pre>
            )}
            {section === "Users" && (
              <button
                className="btn btn-outline mt-3"
                onClick={() => setConfirm(true)}
                type="button"
              >
                Suspend user
              </button>
            )}
          </Drawer>
          <ConfirmDialog
            open={confirm}
            title="Suspend user"
            description="This action will suspend the user account"
            confirmLabel="Suspend User"
            danger
            onConfirm={() => {
              setConfirm(false);
              toast("User suspended");
            }}
            onCancel={() => setConfirm(false)}
          />
        </>
      )}
    </div>
  );
}
