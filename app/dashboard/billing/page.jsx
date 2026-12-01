"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CreditCard, HardDrive, Layers3, Receipt, Rocket, Sparkles, Users } from "lucide-react";
import { ConfirmDialog, PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";
import { beginPlanCheckout } from "@/components/pricing-cards";

const planRank = { free: 0, pro: 1, team: 2 };

function formatNumber(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value) || 0);
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = bytes / 1024;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
  return `${amount.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${units[unit]}`;
}

function displayLimit(value, formatter = formatNumber) {
  return value == null || !Number.isFinite(Number(value)) ? "Unlimited" : formatter(value);
}

export default function Billing() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [subscription, setSubscription] = useState(null);
  const [plans, setPlans] = useState([]);
  const [usageSummary, setUsageSummary] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [upgrade, setUpgrade] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("");
  const [changingPlan, setChangingPlan] = useState(false);

  useEffect(() => {
    let mounted = true;
    const requestedWorkspace = new URLSearchParams(window.location.search).get("workspaceId");
    if (requestedWorkspace) setWorkspaceId(requestedWorkspace);
    api.projects.list({ page: 1, limit: 100, sortBy: "updatedAt", sortOrder: "desc" })
      .then((response) => {
        if (!mounted) return;
        const projects = response.data?.projects || response.projects || [];
        const workspaces = new Map();
        projects.forEach((project) => {
          const workspace = project.workspace;
          const id = String(workspace?._id || workspace || "");
          if (id && !workspaces.has(id)) workspaces.set(id, workspace?.name || project.workspaceName || "Workspace");
        });
        if (requestedWorkspace) {
          setWorkspaceName(workspaces.get(requestedWorkspace) || "Workspace");
        } else {
          const first = workspaces.entries().next().value;
          if (first) {
            setWorkspaceId(first[0]);
            setWorkspaceName(first[1]);
          }
        }
      })
      .catch((loadError) => {
        if (!mounted) return;
        if (!requestedWorkspace) setError(loadError.message || "Unable to load your workspaces");
        else setWorkspaceName("Workspace");
      })
      .finally(() => {
        if (mounted) setWorkspaceLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const loadBillingData = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      const [subscriptionResponse, plansResponse, usageResponse, invoicesResponse] = await Promise.all([
        api.billing.getSubscription(id),
        api.billing.getPlans(),
        api.billing.getUsage(id),
        api.billing.getInvoices(id, { limit: 5, skip: 0 })
      ]);
      setSubscription(subscriptionResponse.data || subscriptionResponse);
      setPlans(plansResponse.data || plansResponse || []);
      setUsageSummary(usageResponse.data || usageResponse);
      setInvoices(invoicesResponse.data?.invoices || invoicesResponse.invoices || []);
    } catch (loadError) {
      setError(loadError.message || "Could not load billing information");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (workspaceId) loadBillingData(workspaceId);
  }, [workspaceId, loadBillingData]);

  const currentPlan = usageSummary?.status?.plan || subscription?.plan || "free";
  const planData = plans.find((plan) => plan.id === currentPlan);
  const availablePlans = useMemo(
    () => plans.filter((plan) => (planRank[plan.id] ?? -1) > (planRank[currentPlan] ?? 0)),
    [plans, currentPlan]
  );
  const limits = usageSummary?.limits || {};
  const usage = usageSummary?.usage || {};

  const handleChangePlan = async () => {
    if (!selectedPlan || changingPlan || !workspaceId) return;
    setChangingPlan(true);
    try {
      const completed = await beginPlanCheckout({
        workspaceId,
        planId: selectedPlan,
        onFailure: (paymentError) => toast(paymentError.message || "Payment verification failed", "error")
      });
      if (!completed) return;
      toast("Payment verified. The workspace plan has been updated.", "success");
      setUpgrade(false);
      setSelectedPlan("");
      await loadBillingData(workspaceId);
    } catch (changeError) {
      toast(changeError.message || "Could not start plan checkout", "error");
    } finally {
      setChangingPlan(false);
    }
  };

  const metrics = [
    { label: "AI tokens this period", value: usage.aiCredits || 0, limit: limits.aiCredits, icon: Sparkles, format: formatNumber },
    { label: "Projects", value: usage.projects || 0, limit: limits.projects, icon: Layers3, format: formatNumber },
    { label: "Team members", value: usage.teamMembers || 0, limit: limits.teamMembers, icon: Users, format: formatNumber },
    { label: "Deployments this period", value: usage.deployments || 0, limit: limits.deployments, icon: Rocket, format: formatNumber },
    { label: "Storage used", value: usage.storageBytes || 0, limit: limits.storage, icon: HardDrive, format: formatBytes }
  ];

  if (workspaceLoading || (workspaceId && loading && !subscription)) {
    return <div><Crumb items={["Dashboard", "Billing"]} /><PageHeader title="Billing & Subscription" subtitle="Workspace plan, usage, payments, and invoices." /><section className="card p-6 mt-6" role="status">Loading billing information…</section></div>;
  }

  if (!workspaceId) {
    return <div><Crumb items={["Dashboard", "Billing"]} /><PageHeader title="Billing & Subscription" subtitle="Manage plan and billing for your workspace." /><section className="card billing-empty-state"><CreditCard size={26} /><div><h2>No workspace found</h2><p>{error || "Billing is attached to a workspace. Create a project to set one up."}</p></div><Link className="btn btn-primary" href="/dashboard/projects/create">Create a project</Link></section></div>;
  }

  const status = subscription?.status || usageSummary?.status?.status || "none";
  const currentPeriodEnd = subscription?.currentPeriodEnd || usageSummary?.status?.currentPeriodEnd;

  return (
    <div className="billing-page">
      <Crumb items={["Dashboard", "Billing"]} />
      <PageHeader title="Billing & Subscription" subtitle="Manage your workspace plan, review actual usage, and view payment history." />

      {error ? <div className="billing-error" role="alert">{error}<button className="btn btn-outline" type="button" onClick={() => loadBillingData(workspaceId)}>Retry</button></div> : null}

      <section className="billing-current-plan">
        <div className="billing-current-copy">
          <span className="billing-eyebrow"><CreditCard size={14} /> Workspace subscription</span>
          <h2>{planData?.name || currentPlan} <span>{workspaceName}</span></h2>
          <div className="billing-plan-meta">
            <span className={`billing-status billing-status-${status === "active" ? "active" : status === "trialing" ? "trial" : status === "past_due" ? "warning" : "free"}`}><i />{status === "active" ? "Active" : status === "trialing" ? "Trial" : status === "past_due" ? "Payment past due" : "Free plan"}</span>
            {currentPeriodEnd ? <span>Access through {new Date(currentPeriodEnd).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span> : <span>No renewal date</span>}
            {subscription?.cancelAtPeriodEnd ? <span>Cancellation scheduled</span> : null}
          </div>
          <div className="billing-price">INR {formatNumber(["active", "trialing", "past_due"].includes(status) ? subscription?.amount ?? planData?.price ?? 0 : planData?.price ?? 0)} <small>/ 30 days</small></div>
        </div>
        <div className="billing-current-actions">
          <span className="billing-workspace-caption">Workspace billing</span>
          {availablePlans.length ? <button className="btn btn-primary" onClick={() => setUpgrade(true)} type="button">Change plan</button> : <span className="billing-highest-plan"><BadgeCheck size={16} /> Highest available plan</span>}
        </div>
      </section>

      <section className="billing-section">
        <div className="billing-section-title"><div><h2>Usage this billing period</h2><p className="muted">Counts are calculated from workspace records for this plan period.</p></div></div>
        <div className="billing-usage-grid">
          {metrics.map(({ label, value, limit, icon: Icon, format }) => {
            const unlimited = limit == null;
            const ratio = unlimited || !Number(limit) ? 0 : Math.min(100, Number(value) / Number(limit) * 100);
            return <article className="billing-usage-card" key={label}>
              <div className="billing-usage-heading"><span>{label}</span><Icon size={17} /></div>
              <strong>{format(value)} <small>/ {displayLimit(limit, format)}</small></strong>
              <div className="billing-usage-track" aria-label={unlimited ? "Unlimited plan limit" : `${Math.round(ratio)} percent of plan limit used`}><i style={{ width: unlimited ? "0%" : `${ratio}%` }} /></div>
              <span className="billing-usage-footnote">{unlimited ? "No plan cap" : `${Math.round(ratio)}% of plan limit`}</span>
            </article>;
          })}
        </div>
      </section>

      <section className="billing-lower-grid">
        <article className="billing-panel">
          <div className="billing-section-title"><div><h2>Available plans</h2><p className="muted">Plan details from the billing service.</p></div></div>
          <div className="billing-plan-list">
            {plans.map((plan) => <div className={`billing-plan-row${plan.id === currentPlan ? " is-current" : ""}`} key={plan.id}>
              <div><strong>{plan.name}</strong>{plan.id === currentPlan ? <span className="billing-current-tag">Current plan</span> : null}<p>{plan.description}</p><ul>{(plan.features || []).slice(0, 3).map((feature) => <li key={feature}>{feature}</li>)}</ul></div>
              <span className="billing-plan-row-price">{plan.price ? `INR ${formatNumber(plan.price)}` : "Free"}<small>{plan.price ? "/ 30 days" : ""}</small></span>
            </div>)}
          </div>
        </article>

        <article className="billing-panel billing-invoices-panel">
          <div className="billing-section-title"><div><h2>Recent invoices</h2><p className="muted">Payment records for {workspaceName}.</p></div><Link className="billing-history-link" href={`/dashboard/billing/history?workspaceId=${encodeURIComponent(workspaceId)}`}>View all</Link></div>
          {invoices.length ? <div className="billing-invoice-list">{invoices.map((invoice) => <div className="billing-invoice-row" key={invoice._id || invoice.providerInvoiceId}>
            <span><strong>{invoice.invoiceNumber || invoice.providerInvoiceId || "Invoice"}</strong><small>{new Date(invoice.paidAt || invoice.createdAt).toLocaleDateString()}</small></span>
            <span><strong>{invoice.currency || "INR"} {formatNumber(invoice.total ?? invoice.amount)}</strong><small className={`billing-invoice-status status-${invoice.status}`}>{invoice.status}</small></span>
            {invoice.invoiceUrl || invoice.receiptUrl ? <a href={invoice.invoiceUrl || invoice.receiptUrl} target="_blank" rel="noreferrer">View</a> : null}
          </div>)}</div> : <div className="billing-invoice-empty"><Receipt size={20} /><span>No invoices have been recorded for this workspace yet.</span></div>}
          <div className="billing-payment-note"><CreditCard size={17} /><span><strong>Secure checkout with Razorpay</strong><small>Payment details are processed by Razorpay and are not stored here.</small></span></div>
        </article>
      </section>

      <ConfirmDialog
        open={upgrade}
        title={selectedPlan ? `Switch to ${plans.find((plan) => plan.id === selectedPlan)?.name}` : "Choose a higher plan"}
        description="Your workspace plan updates after Razorpay verifies the payment. The current plan remains active if checkout is cancelled."
        confirmLabel={changingPlan ? "Opening checkout…" : "Continue to payment"}
        confirmDisabled={!selectedPlan || changingPlan}
        onConfirm={handleChangePlan}
        onCancel={() => { if (!changingPlan) { setUpgrade(false); setSelectedPlan(""); } }}
      >
        <div className="billing-plan-choices">
          {availablePlans.map((plan) => <button key={plan.id} className={`billing-plan-choice${selectedPlan === plan.id ? " is-selected" : ""}`} onClick={() => setSelectedPlan(plan.id)} type="button" aria-pressed={selectedPlan === plan.id}>
            <span><strong>{plan.name}</strong><small>{plan.description}</small></span><b>INR {formatNumber(plan.price)}<small> / 30 days</small></b>
          </button>)}
        </div>
      </ConfirmDialog>
    </div>
  );
}
