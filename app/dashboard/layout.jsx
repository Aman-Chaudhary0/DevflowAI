"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  Bug,
  FileText,
  FolderOpen,
  Globe,
  Github,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Plus,
  Play,
  Rocket,
  Search,
  MessageSquare,
  Settings,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  Workflow,
  Menu,
  X
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, ToastContainer } from "@/components/dashboard-ui";
import { api } from "@/lib/api";
import { connectRealtime, disconnectRealtime } from "@/lib/realtime";

const globalNav = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/projects", label: "Projects", icon: FolderOpen, badge: 6 },
  { href: "/dashboard/team", label: "Team", icon: Users },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/dashboard/ai", label: "AI Assistant", icon: Bot },
  { href: "/dashboard/tasks", label: "Tasks", icon: Workflow, badge: 8 },
  { href: "/dashboard/workflows", label: "Workflows", icon: Workflow, badge: 2 },
  { href: "/dashboard/files", label: "Files", icon: FileText },
  { href: "/dashboard/editor", label: "Editor", icon: Code2 },
  { href: "/dashboard/github", label: "GitHub", icon: Github },
  { href: "/dashboard/feedback", label: "Feedback", icon: MessageSquare },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell, badge: 3 }
];

const bottomNav = [
  { href: "/dashboard/help", label: "Help", icon: HelpCircle },
  { href: "/dashboard/profile", label: "Profile", icon: Users },
  { href: "/dashboard/settings", label: "Settings", icon: Settings }
];

const projectNav = [
  { label: "Overview", icon: LayoutDashboard, segment: "" },
  { label: "Analytics", icon: BarChart3, segment: "analytics" },
  { label: "Tasks", icon: Workflow, segment: "tasks" },
  { label: "Files", icon: FolderOpen, segment: "files" },
  { label: "Docs", icon: FileText, segment: "docs" },
  { label: "Team", icon: Users, segment: "team" },
  { label: "Activity", icon: Activity, segment: "activity" },
  { label: "Settings", icon: Settings2, segment: "settings" }
];

const aiNav = [
  { label: "AI Hub", href: "/dashboard/ai", icon: Bot },
  { label: "Chat", href: "/dashboard/ai/chat", icon: MessageSquare },
  { label: "Code Generator", href: "/dashboard/ai/code-generator", icon: Code2 },
  { label: "Code Review", href: "/dashboard/ai/code-review", icon: ShieldCheck },
  { label: "Docs Generator", href: "/dashboard/ai/docs-generator", icon: FileText },
  { label: "Bug Fixer", href: "/dashboard/ai/bug-fixer", icon: Bug },
  { label: "Backend Generator", href: "/dashboard/ai/backend-generator", icon: Sparkles },
  { label: "SQL Generator", href: "/dashboard/ai/sql-generator", icon: Database },
  { label: "AI History", href: "/dashboard/ai/history", icon: History }
];

const editorNav = [
  { label: "Editor", href: "/dashboard/editor", icon: Code2 },
  { label: "Snippets", href: "/dashboard/editor/snippets", icon: FileText },
  { label: "Playground", href: "/dashboard/editor/playground", icon: Play }
];

const githubNav = [
  { label: "Repositories", href: "/dashboard/github/repositories", icon: Github },
  { label: "Pull Requests", href: "/dashboard/github/pull-requests", icon: Github },
  { label: "Commits", href: "/dashboard/github/commits", icon: Github },
  { label: "Branches", href: "/dashboard/github/branches", icon: Github },
  { label: "Releases", href: "/dashboard/github/releases", icon: Github },
  { label: "Issues", href: "/dashboard/github/issues", icon: Github }
];

const deploymentNav = [
  { label: "Deployments", href: "/dashboard/deployments", icon: Rocket },
  { label: "Domains", href: "/dashboard/deployments/domains", icon: Globe },
  { label: "Workflows", href: "/dashboard/workflows", icon: Workflow }
];

const teamNav = [
  { label: "Overview", href: "/dashboard/team", icon: Users },
  { label: "Members", href: "/dashboard/team/members", icon: Users },
  { label: "Team Chat", href: "/dashboard/team/chat", icon: MessageSquare },
  { label: "Calendar", href: "/dashboard/team#calendar", icon: CalendarDays }
];

export default function DashboardLayout({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [user, setUser] = useState(null);
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("devflow-sidebar-collapsed") === "1";
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [authStatus, setAuthStatus] = useState("checking");
  const [notifications, setNotifications] = useState([]);
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [dashboardSearchResults, setDashboardSearchResults] = useState([]);
  const [dashboardSearchLoading, setDashboardSearchLoading] = useState(false);
  const [dashboardSearchOpen, setDashboardSearchOpen] = useState(false);
  const dashboardSearchInput = useRef(null);

  const projectId = params?.projectId;
  const unread = notifications.filter((n) => !n.readAt).length;
  const showAiNav = pathname.startsWith("/dashboard/ai");
  const showTeamNav = pathname.startsWith("/dashboard/team");
  const showEditorNav = pathname.startsWith("/dashboard/editor");
  const showGithubNav = pathname.startsWith("/dashboard/github");
  const showDeploymentNav = pathname.startsWith("/dashboard/deployments") || pathname.startsWith("/dashboard/workflows");

  useEffect(() => {
    function handleSearchShortcut(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        dashboardSearchInput.current?.focus();
      }
    }
    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, []);

  useEffect(() => {
    const term = dashboardSearch.trim().slice(0, 100);
    if (authStatus !== "authenticated" || !term) {
      setDashboardSearchResults([]);
      setDashboardSearchLoading(false);
      return undefined;
    }

    let active = true;
    const safeTerm = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    setDashboardSearchLoading(true);
    const timer = setTimeout(async () => {
      const responses = await Promise.allSettled([
        api.projects.list({ search: safeTerm, limit: 4 }),
        api.tasks.list({ search: safeTerm, limit: 4 }),
        api.files.listWorkspace({ search: safeTerm, limit: 4 }),
        api.ai.conversations(term)
      ]);
      if (!active) return;

      const results = [];
      const [projects, tasks, files, conversations] = responses;
      if (projects.status === "fulfilled") {
        (projects.value?.data?.projects || []).forEach((project) => results.push({
          id: `project-${project._id}`, type: "Project", title: project.name,
          href: `/dashboard/projects/${encodeURIComponent(project._id)}`
        }));
      }
      if (tasks.status === "fulfilled") {
        (tasks.value?.data?.tasks || []).forEach((task) => results.push({
          id: `task-${task._id}`, type: "Task", title: task.title,
          href: "/dashboard/tasks"
        }));
      }
      if (files.status === "fulfilled") {
        (files.value?.data?.files || []).forEach((file) => results.push({
          id: `file-${file._id}`, type: "File", title: file.name || file.originalName,
          href: file.project?._id
            ? `/dashboard/projects/${encodeURIComponent(file.project.slug || file.project._id)}/files`
            : "/dashboard/files"
        }));
      }
      if (conversations.status === "fulfilled") {
        (conversations.value?.data?.conversations || []).forEach((conversation) => results.push({
          id: `conversation-${conversation._id}`, type: "AI conversation",
          title: conversation.title || "AI conversation",
          href: `/dashboard/ai/chat?conversation=${encodeURIComponent(conversation._id)}`
        }));
      }
      setDashboardSearchResults(results.slice(0, 7));
      setDashboardSearchLoading(false);
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [dashboardSearch, authStatus]);

  useEffect(() => {
    let ignore = false;

    async function checkSession() {
      try {
        const res = await api.me();
        if (ignore) return;
        const nextUser = res?.data?.user || res?.user || null;
        setUser(nextUser);
        setAuthStatus(nextUser ? "authenticated" : "unauthenticated");
      } catch (error) {
        if (ignore) return;
        setUser(null);
        setAuthStatus("unauthenticated");
        router.replace("/login");
      }
    }

    checkSession();
    return () => {
      ignore = true;
    };
  }, [router]);

  useEffect(() => {
    window.localStorage.setItem("devflow-sidebar-collapsed", collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  useEffect(() => {
    if (authStatus !== "authenticated") return undefined;
    const socket = connectRealtime();
    let active = true;
    const loadNotifications = async () => {
      try {
        const response = await api.notifications.list();
        const rows = response?.data?.notifications || response?.notifications || [];
        if (active) setNotifications(rows);
      } catch {
        if (active) setNotifications([]);
      }
    };
    const addNotification = (payload) => {
      const notification = payload?.notification;
      if (typeof notification?._id !== "string" || typeof notification.title !== "string" || typeof notification.message !== "string") return;
      setNotifications((rows) => rows.some((item) => String(item._id) === String(notification._id)) ? rows : [notification, ...rows]);
    };
    const markRead = (payload) => {
      if (typeof payload?.notificationId !== "string") return;
      setNotifications((rows) => rows.map((item) => String(item._id) === payload.notificationId ? { ...item, readAt: payload.readAt || null } : item));
    };
    const markAllRead = () => setNotifications((rows) => rows.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
    const removeNotification = (payload) => {
      if (typeof payload?.notificationId !== "string") return;
      setNotifications((rows) => rows.filter((item) => String(item._id) !== payload.notificationId));
    };
    socket.on("notification.created", addNotification);
    socket.on("notification.read", markRead);
    socket.on("notification.read-all", markAllRead);
    socket.on("notification.deleted", removeNotification);
    socket.on("connect", loadNotifications);
    loadNotifications();
    return () => {
      active = false;
      socket.off("notification.created", addNotification);
      socket.off("notification.read", markRead);
      socket.off("notification.read-all", markAllRead);
      socket.off("notification.deleted", removeNotification);
      socket.off("connect", loadNotifications);
      disconnectRealtime();
    };
  }, [authStatus]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  if (authStatus !== "authenticated") {
    return (
      <div className="grid place-items-center min-h-screen">
        <div className="flex flex-col items-center gap-4">
          <div className="logo-mark w-12 h-12"><Rocket size={22} /></div>
          <div className="skeleton w-30 h-3" />
        </div>
      </div>
    );
  }

  async function handleLogout() {
    disconnectRealtime();
    try { await api.logout(); } catch { }
    setUser(null);
    router.replace("/login");
  }

  function isActive(href) {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname.startsWith(href);
  }

  const sidebarContent = (mobile = false) => {
    const isCollapsed = collapsed && !mobile;

    return (
      <>
        <div className={`sidebar-brand flex items-center justify-between pb-3 border-b border-(--border) mb-2 px-1 pt-1${isCollapsed ? " is-collapsed" : ""}${mobile ? " sidebar-mobile-brand" : ""}`}>
          {!isCollapsed ? (
            <Link className="logo text-sm" href="/dashboard" onClick={mobile ? () => setMobileOpen(false) : undefined}>
              <span className="logo-mark w-7.5 h-7.5"><Rocket size={15} /></span>
              <span className="font-display">Devflow AI</span>
            </Link>
          ) : (
            <Link href="/dashboard" className="grid place-items-center rounded-[10px] w-7.5 h-7.5 bg-linear-to-br from-(--primary) to-(--info) text-white mx-auto">
              <Rocket size={15} />
            </Link>
          )}
          {mobile ? (
            <button className="icon-btn w-7 h-7 border-0 bg-transparent shrink-0" onClick={() => setMobileOpen(false)} type="button" aria-label="Close menu">
              <X size={18} />
            </button>
          ) : (
            <button className="icon-btn sidebar-collapse-button w-7 h-7 border-0 bg-transparent shrink-0" onClick={() => setCollapsed((c) => !c)} type="button" aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
              {isCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
            </button>
          )}
        </div>

        {!isCollapsed ? <span className="sidebar-section">Main</span> : null}

        {globalNav.map(({ href, label, icon: Icon, badge }) => (
          <Link className={`sidebar-item ${(href === "/dashboard/editor" ? pathname === href : isActive(href)) ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
            <Icon size={18} className="shrink-0" />
            {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
            {!isCollapsed && badge ? <span className="sidebar-badge">{badge}</span> : null}
          </Link>
        ))}

        {user?.role === "admin" ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">Administration</span> : null}
            <Link className="sidebar-item" href="/admin" title={isCollapsed ? "Administration" : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
              <ShieldCheck size={18} className="shrink-0" />
              {!isCollapsed ? <span className="sidebar-label">Administration</span> : null}
            </Link>
          </>
        ) : null}

        {showEditorNav ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">Editor</span> : null}
            {editorNav.map(({ label, href, icon: Icon }) => (
              <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                <Icon size={18} className="shrink-0" />
                {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
              </Link>
            ))}
          </>
        ) : null}

        {showTeamNav ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">Team</span> : null}
            {teamNav.map(({ label, href, icon: Icon }) => (
              <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                <Icon size={18} className="shrink-0" />
                {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
              </Link>
            ))}
          </>
        ) : null}

        {projectId ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">Project</span> : null}
            {projectNav.map(({ label, icon: Icon, segment }) => {
              const href = `/dashboard/projects/${projectId}${segment ? `/${segment}` : ""}`;
              return (
                <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={label} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                  <Icon size={18} className="shrink-0" />
                  {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
                </Link>
              );
            })}
          </>
        ) : null}

        {showAiNav ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">AI</span> : null}
            {aiNav.map(({ label, href, icon: Icon }) => (
              <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                <Icon size={18} className="shrink-0" />
                {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
              </Link>
            ))}
          </>
        ) : null}

        {showGithubNav ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">GitHub</span> : null}
            {githubNav.map(({ label, href, icon: Icon }) => (
              <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                <Icon size={18} className="shrink-0" />
                {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
              </Link>
            ))}
          </>
        ) : null}

        {showDeploymentNav ? (
          <>
            <div className="sidebar-divider" />
            {!isCollapsed ? <span className="sidebar-section">Developer</span> : null}
            {deploymentNav.map(({ label, href, icon: Icon }) => (
              <Link className={`sidebar-item ${pathname === href ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
                <Icon size={18} className="shrink-0" />
                {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
              </Link>
            ))}
          </>
        ) : null}

        <div className="flex-1" />
        <div className="sidebar-divider" />

        {bottomNav.map(({ href, label, icon: Icon }) => (
          <Link className={`sidebar-item ${isActive(href) ? "active" : ""}`} href={href} key={href} title={isCollapsed ? label : undefined} onClick={mobile ? () => setMobileOpen(false) : undefined}>
            <Icon size={18} className="shrink-0" />
            {!isCollapsed ? <span className="sidebar-label">{label}</span> : null}
          </Link>
        ))}
      </>
    );
  };

  return (
    <div className={`dash-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
      {/* Navbar */}
      <header className="dash-navbar">
        <div className="flex items-center gap-3 dash-navbar-left">
          {/* Mobile hamburger */}
          <button
            className="icon-btn dash-mobile-menu border-0 bg-transparent"
            onClick={() => setMobileOpen(true)}
            type="button"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            aria-controls="dashboard-mobile-sidebar"
          >
            <Menu size={20} />
          </button>
          <div className="dash-search-wrap" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDashboardSearchOpen(false);
          }}>
            <form className="dash-search" role="search" onSubmit={(event) => event.preventDefault()}>
              <Search size={16} color="var(--muted)" />
              <input
                ref={dashboardSearchInput}
                value={dashboardSearch}
                onChange={(event) => setDashboardSearch(event.target.value)}
                onFocus={() => setDashboardSearchOpen(true)}
                onKeyDown={(event) => { if (event.key === "Escape") setDashboardSearchOpen(false); }}
                placeholder="Search anything..."
                aria-label="Search workspace"
                role="combobox"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={dashboardSearchOpen && Boolean(dashboardSearch.trim())}
                aria-controls="dashboard-navbar-search-results"
                autoComplete="off"
                maxLength={100}
              />
            <kbd>⌘K</kbd>
            </form>
            {dashboardSearchOpen && dashboardSearch.trim() && (
              <div className="dash-search-results" id="dashboard-navbar-search-results" role="listbox" aria-label="Workspace search suggestions">
                {dashboardSearchLoading ? (
                  <p className="dash-search-message" role="status">Searching…</p>
                ) : dashboardSearchResults.length ? (
                  <>
                    {dashboardSearchResults.map((result) => (
                      <Link
                        className="dash-search-result"
                        href={result.href}
                        key={result.id}
                        role="option"
                        onClick={() => { setDashboardSearchOpen(false); setDashboardSearch(""); }}
                      >
                        <span><strong>{result.title}</strong><small>{result.type}</small></span>
                        <ChevronRight size={15} />
                      </Link>
                    ))}
                    <Link
                      className="dash-search-all"
                      href={`/dashboard/search?q=${encodeURIComponent(dashboardSearch.trim())}`}
                      onClick={() => { setDashboardSearchOpen(false); setDashboardSearch(""); }}
                    >View all results for “{dashboardSearch.trim()}”</Link>
                  </>
                ) : (
                  <p className="dash-search-message">No matches found.</p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 dash-navbar-actions">
          <Link className="btn btn-primary min-h-9 px-3.5 text-xs gap-1.5" href="/dashboard/projects/create">
            <Plus size={16} /> New
          </Link>
          <Link className="icon-btn" href="/dashboard/ai" title="AI Assistant">
            <Sparkles size={18} />
          </Link>
          <ThemeToggle />

          {/* Notifications */}
          <Link
            href="/dashboard/notifications"
            className={`icon-btn notification-bell${unread > 0 ? " has-unread" : ""}`}
            title={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          >
            <Bell size={19} strokeWidth={1.9} aria-hidden="true" />
            {unread > 0 ? <span className="notification-bell-dot" aria-hidden="true" /> : null}
          </Link>

          {/* User Menu */}
          <div className="relative">
            <button onClick={() => { setUserMenuOpen((o) => !o); setNotifOpen(false); }} className="bg-transparent border-0 cursor-pointer p-0" type="button">
              <Avatar name={user?.name || "U"} size={36} color="var(--primary)" />
            </button>
            {userMenuOpen ? (
              <div
                role="menu"
                aria-label="Profile menu"
                className="profile-menu absolute right-0 z-[80]"
              >
                <div className="profile-menu-header">
                  <div className="profile-menu-user">
                    <Avatar name={user?.name || "U"} size={38} color="var(--primary)" />
                    <div className="profile-menu-identity">
                      <span className="profile-menu-name">{user?.name || "User"}</span>
                      <span className="profile-menu-email">{user?.email}</span>
                    </div>
                  </div>
                  <button onClick={() => setUserMenuOpen(false)} className="profile-menu-close" type="button" aria-label="Close profile menu"><span aria-hidden="true">×</span></button>
                </div>
                <div className="profile-menu-links">
                  <Link href="/dashboard/profile" className="profile-menu-item" onClick={() => setUserMenuOpen(false)}><Users size={17} /><span>Profile</span></Link>
                  <Link href="/dashboard/settings" className="profile-menu-item" onClick={() => setUserMenuOpen(false)}><Settings size={17} /><span>Settings</span></Link>
                </div>
                <div className="profile-menu-footer">
                  <button className="profile-menu-item profile-menu-logout" onClick={handleLogout} type="button">
                    <LogOut size={16} /><span>Logout</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Sidebar */}
      <aside className="dash-sidebar">{sidebarContent()}</aside>

      {/* Mobile Overlay */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-60 flex" role="dialog" aria-modal="true" aria-label="Dashboard navigation">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside id="dashboard-mobile-sidebar" className="relative w-65 max-w-[85vw] bg-(--surface) border-r border-(--border) flex flex-col p-4 gap-1 overflow-y-auto z-1">
            {sidebarContent(true)}
          </aside>
        </div>
      ) : null}

      <main className="dash-main">{children}</main>
      <ToastContainer />
    </div>
  );
}
