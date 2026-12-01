"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Settings, Moon, Sun, Shield, Key, Bell, CreditCard, User, Globe,
  Copy, Check, Plus, Trash2, RefreshCw, Smartphone, Laptop, CheckCircle2, AlertCircle
} from "lucide-react";
import { PageHeader, toast } from "@/components/dashboard-ui";
import { api } from "@/lib/api";
import { beginPlanCheckout } from "@/components/pricing-cards";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState("general");
  const [copiedKey, setCopiedKey] = useState(false);
  const [billingWorkspaces, setBillingWorkspaces] = useState([]);
  const [billingWorkspaceId, setBillingWorkspaceId] = useState("");
  const [billingPlans, setBillingPlans] = useState([]);
  const [billingSubscription, setBillingSubscription] = useState(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState("");
  const [billingBusyPlan, setBillingBusyPlan] = useState("");

  // Settings State
  const [general, setGeneral] = useState({
    workspaceName: "Devflow AI Workspace",
    defaultBranch: "main",
    timezone: "UTC-08:00 (Pacific Time)",
    language: "English (US)"
  });

  const [appearance, setAppearance] = useState({
    theme: "dark",
    accentColor: "#f2a93b",
    fontSize: "14px",
    compactMode: false
  });

  useEffect(() => {
    const theme = window.localStorage.getItem("devflow-theme") === "light" ? "light" : "dark";
    const accentColor = window.localStorage.getItem("devflow-accent") || "#f2a93b";
    setAppearance((current) => ({ ...current, theme, accentColor }));
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.setProperty("--primary", accentColor);
    document.documentElement.style.setProperty("--accent", accentColor);
    document.documentElement.style.setProperty("--primary-hover", accentColor);
    window.dispatchEvent(new CustomEvent("devflow-appearance-change", { detail: { theme, accentColor } }));
  }, []);

  const updateTheme = (theme) => {
    setAppearance((current) => ({ ...current, theme }));
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("devflow-theme", theme);
    window.dispatchEvent(new CustomEvent("devflow-appearance-change", { detail: { theme } }));
  };

  const updateAccent = (accentColor) => {
    setAppearance((current) => ({ ...current, accentColor }));
    document.documentElement.style.setProperty("--primary", accentColor);
    document.documentElement.style.setProperty("--accent", accentColor);
    document.documentElement.style.setProperty("--primary-hover", accentColor);
    window.localStorage.setItem("devflow-accent", accentColor);
    window.dispatchEvent(new CustomEvent("devflow-appearance-change", { detail: { accentColor } }));
  };

  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [apiKeys, setApiKeys] = useState([
    { id: "key-1", name: "Production CLI Key", token: "df_live_9f82a1...4b81", created: "Jan 12, 2025", lastUsed: "10 mins ago" },
    { id: "key-2", name: "GitHub Workflow Pipeline", token: "df_live_3c17e4...8192", created: "Feb 04, 2025", lastUsed: "Yesterday" }
  ]);

  useEffect(() => {
    if (activeTab !== "notifications") return;
    let mounted = true;
    setNotificationsLoading(true);
    api.notifications.list()
      .then((response) => {
        if (mounted) setNotifications(response?.data?.notifications || response?.notifications || []);
      })
      .catch((error) => {
        if (mounted) toast(error.message || "Unable to load notifications", "error");
      })
      .finally(() => {
        if (mounted) setNotificationsLoading(false);
      });
    return () => { mounted = false; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "billing") return;
    let mounted = true;
    setBillingLoading(true);
    setBillingError("");
    Promise.all([
      api.projects.list({ page: 1, limit: 100, sortBy: "updatedAt", sortOrder: "desc" }),
      api.billing.getPlans()
    ]).then(([projectsResponse, plansResponse]) => {
      if (!mounted) return;
      const projects = projectsResponse?.data?.projects || projectsResponse?.projects || [];
      const workspacesById = new Map();
      projects.forEach((project) => {
        const workspace = project.workspace;
        const id = String(workspace?._id || workspace || "");
        if (id && !workspacesById.has(id)) {
          workspacesById.set(id, { id, name: workspace?.name || project.workspaceName || "Workspace" });
        }
      });
      const workspaces = Array.from(workspacesById.values());
      setBillingWorkspaces(workspaces);
      setBillingWorkspaceId((current) => workspaces.some((workspace) => workspace.id === current) ? current : workspaces[0]?.id || "");
      setBillingPlans(plansResponse?.data || []);
    }).catch((error) => {
      if (mounted) setBillingError(error.message || "Unable to load billing information");
    }).finally(() => {
      if (mounted) setBillingLoading(false);
    });
    return () => { mounted = false; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "billing" || !billingWorkspaceId) return;
    let mounted = true;
    setBillingLoading(true);
    setBillingError("");
    api.billing.getSubscription(billingWorkspaceId)
      .then((response) => {
        if (mounted) setBillingSubscription(response?.data || null);
      })
      .catch((error) => {
        if (mounted) setBillingError(error.message || "Unable to load this workspace's subscription");
      })
      .finally(() => {
        if (mounted) setBillingLoading(false);
      });
    return () => { mounted = false; };
  }, [activeTab, billingWorkspaceId]);

  async function changeBillingPlan(planId) {
    if (!billingWorkspaceId || billingBusyPlan) return;
    setBillingBusyPlan(planId);
    try {
      const paid = await beginPlanCheckout({
        workspaceId: billingWorkspaceId,
        planId,
        onFailure: (error) => toast(error.message || "Payment verification failed", "error")
      });
      if (!paid) return;
      toast("Payment verified and workspace plan updated", "success");
      const response = await api.billing.getSubscription(billingWorkspaceId);
      setBillingSubscription(response?.data || null);
    } catch (error) {
      toast(error.message || "Unable to start checkout", "error");
    } finally {
      setBillingBusyPlan("");
    }
  }

  const handleSave = (section) => {
    toast(`${section} preferences saved successfully!`, "success");
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    toast("API key copied to clipboard", "info");
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const generateNewKey = () => {
    const newKey = {
      id: `key-${Date.now()}`,
      name: "New AI Integration Key",
      token: `df_live_${Math.random().toString(36).substring(2, 10)}...${Math.random().toString(36).substring(2, 6)}`,
      created: "Just now",
      lastUsed: "Never"
    };
    setApiKeys([...apiKeys, newKey]);
    toast("Generated new API Key!", "success");
  };

  const revokeKey = (id) => {
    setApiKeys(apiKeys.filter(k => k.id !== id));
    toast("API key revoked", "danger");
  };

  const billingPlanRanks = { free: 0, pro: 1, team: 2 };
  const currentBillingPlan = ["active", "trialing", "past_due"].includes(billingSubscription?.status) ? billingSubscription.plan : "free";
  const availableBillingUpgrades = billingPlans.filter((plan) => billingPlanRanks[plan.id] > (billingPlanRanks[currentBillingPlan] ?? 0));
  const selectedBillingWorkspace = billingWorkspaces.find((workspace) => workspace.id === billingWorkspaceId);

  return (
    <div style={{ padding: "24px", maxWidth: 1200, margin: "0 auto" }}>
      <PageHeader title="Workspace Settings" subtitle="Manage workspace configuration, security, API keys, and billing">
        {activeTab !== "billing" ? <button className="btn btn-primary" onClick={() => handleSave("Workspace")} style={{ minHeight: 38, fontSize: 13 }}>Save All Changes</button> : null}
      </PageHeader>

      {/* Settings Navigation Tabs */}
      <div style={{ display: "flex", gap: 8, borderBottom: "1px solid var(--border)", paddingBottom: 12, marginBottom: 28, overflowX: "auto" }}>
        {[
          { id: "general", label: "General", icon: Settings },
          { id: "appearance", label: "Appearance & Theme", icon: Moon },
          { id: "notifications", label: "Notifications", icon: Bell },
          { id: "security", label: "Security & 2FA", icon: Shield },
          { id: "apikeys", label: "API Keys & Tokens", icon: Key },
          { id: "billing", label: "Billing & Subscription", icon: CreditCard }
        ].map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
                border: "1px solid",
                borderColor: activeTab === tab.id ? "var(--primary)" : "transparent",
                background: activeTab === tab.id ? "var(--primary)" : "rgba(255,255,255,0.03)",
                color: activeTab === tab.id ? "#fff" : "var(--muted)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 8,
                whiteSpace: "nowrap"
              }}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* General Settings */}
      {activeTab === "general" && (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, maxWidth: 800 }}>
          <h3 style={{ margin: "0 0 6px 0", fontSize: 16, fontWeight: 700 }}>General Workspace Settings</h3>
          <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted)" }}>Configure global details and defaults for your team.</p>

          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--muted)" }}>Workspace Name</label>
              <input
                type="text"
                value={general.workspaceName}
                onChange={(e) => setGeneral({ ...general, workspaceName: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "rgba(0,0,0,0.2)", color: "var(--fg)", fontSize: 13 }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--muted)" }}>Default Git Branch</label>
              <input
                type="text"
                value={general.defaultBranch}
                onChange={(e) => setGeneral({ ...general, defaultBranch: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "rgba(0,0,0,0.2)", color: "var(--fg)", fontSize: 13 }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--muted)" }}>Timezone</label>
                <select
                  value={general.timezone}
                  onChange={(e) => setGeneral({ ...general, timezone: e.target.value })}
                  style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--card)", color: "var(--fg)", fontSize: 13 }}
                >
                  <option value="UTC-08:00 (Pacific Time)">UTC-08:00 (Pacific Time)</option>
                  <option value="UTC+00:00 (London)">UTC+00:00 (London)</option>
                  <option value="UTC+05:30 (India Standard Time)">UTC+05:30 (India Standard Time)</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 6, color: "var(--muted)" }}>Display Language</label>
                <select
                  value={general.language}
                  onChange={(e) => setGeneral({ ...general, language: e.target.value })}
                  style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--card)", color: "var(--fg)", fontSize: 13 }}
                >
                  <option value="English (US)">English (US)</option>
                  <option value="Spanish">Spanish</option>
                  <option value="German">German</option>
                </select>
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <button className="btn btn-primary" onClick={() => handleSave("General")} style={{ minHeight: 36, fontSize: 13 }}>
                Save General Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Appearance & Theme */}
      {activeTab === "appearance" && (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, maxWidth: 800 }}>
          <h3 style={{ margin: "0 0 6px 0", fontSize: 16, fontWeight: 700 }}>Appearance & Theme</h3>
          <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted)" }}>Customize workspace interface styling and accessibility options.</p>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 10, color: "var(--muted)" }}>Color Mode</label>
              <div style={{ display: "flex", gap: 16 }}>
                <button
                  type="button"
                  aria-pressed={appearance.theme === "dark"}
                  onClick={() => { updateTheme("dark"); toast("Dark theme selected", "info"); }}
                  style={{ flex: 1, border: "2px solid", borderColor: appearance.theme === "dark" ? "var(--primary)" : "var(--border)", borderRadius: 12, padding: 16, background: "var(--surface)", color: "var(--text)", cursor: "pointer", textAlign: "center", font: "inherit" }}
                >
                  <Moon size={24} style={{ color: "var(--primary)", marginBottom: 8 }} />
                  <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>Dark Mode</div>
                </button>
                <button
                  type="button"
                  aria-pressed={appearance.theme === "light"}
                  onClick={() => { updateTheme("light"); toast("Light theme selected", "info"); }}
                  style={{ flex: 1, border: "2px solid", borderColor: appearance.theme === "light" ? "var(--primary)" : "var(--border)", borderRadius: 12, padding: 16, background: "var(--surface)", color: "var(--text)", cursor: "pointer", textAlign: "center", font: "inherit" }}
                >
                  <Sun size={24} style={{ color: "var(--primary)", marginBottom: 8 }} />
                  <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>Light Mode</div>
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 10, color: "var(--muted)" }}>Primary Accent Color</label>
              <div style={{ display: "flex", gap: 12 }}>
                {["#3b82f6", "#8b5cf6", "#ec4899", "#10b981", "#f2a93b"].map(color => (
                  <button
                    type="button"
                    key={color}
                    aria-label={`Use ${color} accent color`}
                    aria-pressed={appearance.accentColor.toLowerCase() === color.toLowerCase()}
                    onClick={() => { updateAccent(color); toast("Accent color updated", "info"); }}
                    style={{ width: 40, height: 40, flex: "0 0 40px", borderRadius: "50%", background: color, cursor: "pointer", border: appearance.accentColor.toLowerCase() === color.toLowerCase() ? "3px solid var(--text)" : "2px solid transparent", display: "grid", placeItems: "center", padding: 0 }}
                  >
                    {appearance.accentColor.toLowerCase() === color.toLowerCase() && <Check size={16} style={{ color: "#fff" }} />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "notifications" && (
        <section style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, maxWidth: 800 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 20 }}>
            <div>
              <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 700 }}>Recent Notifications</h3>
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Notifications delivered to your account.</p>
            </div>
            <Link className="btn btn-outline" href="/dashboard/notifications" style={{ minHeight: 36, fontSize: 12, whiteSpace: "nowrap" }}>Open notification center</Link>
          </div>

          {notificationsLoading ? (
            <p style={{ margin: 0, padding: "20px 0", color: "var(--muted)", fontSize: 13 }}>Loading notifications...</p>
          ) : notifications.length === 0 ? (
            <div style={{ padding: "26px 16px", textAlign: "center", border: "1px dashed var(--border)", borderRadius: 12, color: "var(--muted)", fontSize: 13 }}>
              No notifications have been delivered to your account yet.
            </div>
          ) : (
            <div style={{ display: "grid" }}>
              {notifications.slice(0, 10).map((notification) => (
                <div key={notification._id} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 2px", borderBottom: "1px solid color-mix(in srgb, var(--border) 60%, transparent)" }}>
                  <span style={{ width: 9, height: 9, flex: "0 0 9px", marginTop: 6, borderRadius: "50%", background: notification.readAt ? "var(--border)" : "var(--primary)" }} aria-label={notification.readAt ? "Read" : "Unread"} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 10px" }}>
                      <strong style={{ fontSize: 13, overflowWrap: "anywhere" }}>{notification.title || "Notification"}</strong>
                      <time style={{ color: "var(--muted)", fontSize: 11 }} dateTime={notification.createdAt}>{notification.createdAt ? new Date(notification.createdAt).toLocaleString() : ""}</time>
                    </div>
                    <p style={{ margin: "5px 0 0", color: "var(--muted)", fontSize: 12, lineHeight: 1.5, overflowWrap: "anywhere" }}>{notification.message}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* API Keys */}
      {activeTab === "apikeys" && (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, maxWidth: 900 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h3 style={{ margin: "0 0 4px 0", fontSize: 16, fontWeight: 700 }}>API Keys & Tokens</h3>
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Use API tokens to authenticate Devflow CLI and custom integrations.</p>
            </div>
            <button className="btn btn-primary" onClick={generateNewKey} style={{ minHeight: 36, fontSize: 13, gap: 6 }}>
              <Plus size={15} /> Generate Key
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {apiKeys.map(key => (
              <div key={key.id} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, background: "rgba(0,0,0,0.2)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--fg)", marginBottom: 4 }}>{key.name}</div>
                  <div style={{ fontFamily: "monospace", fontSize: 12, color: "var(--primary)", background: "rgba(59, 130, 246, 0.1)", padding: "2px 8px", borderRadius: 6, display: "inline-block" }}>{key.token}</div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>Created: {key.created} • Last used: {key.lastUsed}</div>
                </div>

                <div style={{ display: "flex", gap: 8 }}>
                  <button className="icon-btn" onClick={() => copyToClipboard(key.token)} title="Copy Key">
                    <Copy size={15} />
                  </button>
                  <button className="icon-btn" onClick={() => revokeKey(key.id)} style={{ color: "var(--danger)" }} title="Revoke Key">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Security & 2FA */}
      {activeTab === "security" && (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, maxWidth: 800 }}>
          <h3 style={{ margin: "0 0 6px 0", fontSize: 16, fontWeight: 700 }}>Security & Authentication</h3>
          <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted)" }}>Manage two-factor authentication and active sessions.</p>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ border: "1px solid rgba(16, 185, 129, 0.3)", background: "rgba(16, 185, 129, 0.1)", borderRadius: 12, padding: 18, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <CheckCircle2 size={20} style={{ color: "#10b981" }} />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>Two-Factor Authentication (2FA) is Active</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>Protected with Authenticator App (TOTP)</div>
                </div>
              </div>
              <button className="btn btn-outline" onClick={() => toast("2FA details opened", "info")} style={{ minHeight: 34, fontSize: 12 }}>
                Manage 2FA
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Billing */}
      {activeTab === "billing" && (
        <div className="card settings-billing-panel">
          <div className="settings-billing-heading">
            <div>
              <span className="eyebrow">Workspace plan</span>
              <h3 className="m-0 text-lg font-bold">Billing & Subscription</h3>
              <p className="muted m-0 mt-1">Review your plan and payment period.</p>
            </div>
          </div>
          {billingWorkspaces.length > 1 ? (
            <label className="form-field settings-billing-workspace-picker">
              <span>Workspace</span>
              <select className="input" value={billingWorkspaceId} onChange={(event) => setBillingWorkspaceId(event.target.value)}>
                {billingWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
              </select>
            </label>
          ) : null}

          {billingLoading ? <p className="muted settings-billing-state">Loading billing information...</p> : null}
          {!billingLoading && billingError ? <p className="settings-billing-error" role="alert">{billingError}</p> : null}
          {!billingLoading && !billingError && billingWorkspaces.length === 0 ? (
            <div className="settings-billing-empty">
              <CreditCard size={20} />
              <div><h4 className="m-0">Create a workspace first</h4><p className="muted m-0 mt-1">Billing plans are attached to a workspace. Create a project to set one up.</p></div>
              <Link className="btn btn-primary" href="/dashboard/projects/create">Create a project</Link>
            </div>
          ) : null}
          {!billingLoading && !billingError && billingWorkspaceId ? (
            <>
              <section className="settings-billing-current">
                <div className="settings-billing-current-main">
                  <div>
                    <span className="settings-billing-plan-label"><CreditCard size={15} />Current plan</span>
                    <h4 className="m-0 mt-2 text-xl font-bold">{billingPlans.find((plan) => plan.id === currentBillingPlan)?.name || currentBillingPlan}</h4>
                    <span className={`settings-billing-status ${billingSubscription?.status === "active" ? "is-active" : billingSubscription?.status === "trialing" ? "is-trial" : billingSubscription?.status === "past_due" ? "is-past-due" : "is-free"}`}>
                      <span aria-hidden="true" />
                      {billingSubscription?.status === "active" ? "Active" : billingSubscription?.status === "trialing" ? "Trial" : billingSubscription?.status === "past_due" ? "Payment past due" : "Free plan"}
                    </span>
                    {billingSubscription?.amount > 0 ? <p className="settings-billing-price">INR {Number(billingSubscription.amount).toLocaleString("en-IN")} <span>/ 30 days</span></p> : null}
                  </div>
                </div>
                <div className="settings-billing-current-meta">
                  <div><span>Workspace</span><strong>{selectedBillingWorkspace?.name || "Workspace"}</strong></div>
                  <div><span>Access through</span><strong>{billingSubscription?.currentPeriodEnd ? new Date(billingSubscription.currentPeriodEnd).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "No end date"}</strong></div>
                  <Link className="btn btn-outline" href={`/dashboard/billing?workspaceId=${encodeURIComponent(billingWorkspaceId)}`}>View billing details</Link>
                </div>
              </section>

              {availableBillingUpgrades.length === 0 ? (
                <div className="settings-billing-highest">
                  <CheckCircle2 size={20} />
                  <div><strong>Your workspace is on the highest available plan</strong><p className="muted m-0 mt-1">Team includes unlimited projects, members, AI credits, and storage. Contact us for a custom enterprise plan.</p></div>
                  <Link className="btn btn-outline" href="/contact">Contact sales</Link>
                </div>
              ) : (
                <div className="settings-billing-upgrades">
                  <div className="settings-billing-section-heading"><div><h4>Available upgrades</h4><p className="muted">Choose a higher tier for this workspace.</p></div></div>
                  <div className="settings-billing-plan-grid">
                  {availableBillingUpgrades.map((plan) => (
                    <article className="settings-billing-upgrade" key={plan.id}>
                      <div className="settings-billing-upgrade-top"><strong>{plan.name}</strong><span>INR {Number(plan.price).toLocaleString("en-IN")}<small> / 30 days</small></span></div>
                      <p className="muted">{plan.description}</p>
                      <ul>{plan.features.slice(0, 3).map((feature) => <li key={feature}><Check size={14} />{feature}</li>)}</ul>
                      <button className="btn btn-primary" disabled={billingBusyPlan !== ""} onClick={() => changeBillingPlan(plan.id)} type="button">
                        {billingBusyPlan === plan.id ? "Opening checkout..." : `Upgrade to ${plan.name}`}
                      </button>
                    </article>
                  ))}
                  </div>
                </div>
              )}
              <p className="settings-billing-footnote">Each successful payment grants 30 days of access. Payment is processed securely by Razorpay.</p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
