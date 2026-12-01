"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, ArrowLeft, CheckCircle2, Clock3, FileText, Receipt, Wallet } from "lucide-react";
import { PageHeader, StatusBadge, toast } from "@/components/dashboard-ui";
import { Crumb, Drawer } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const PAGE_SIZE = 20;

function formatMoney(value, currency = "INR") {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(Number(value) || 0);
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

export default function BillingHistory() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [invoices, setInvoices] = useState([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({ totalSpent: 0, totalInvoices: 0, paidInvoices: 0, pendingInvoices: 0 });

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
        if (requestedWorkspace) setWorkspaceName(workspaces.get(requestedWorkspace) || "Workspace");
        else {
          const firstWorkspace = workspaces.entries().next().value;
          if (firstWorkspace) {
            setWorkspaceId(firstWorkspace[0]);
            setWorkspaceName(firstWorkspace[1]);
          }
        }
      })
      .catch((loadError) => {
        if (mounted && !requestedWorkspace) setError(loadError.message || "Unable to load workspaces");
        if (mounted && requestedWorkspace) setWorkspaceName("Workspace");
      })
      .finally(() => { if (mounted) setWorkspaceLoading(false); });
    return () => { mounted = false; };
  }, []);

  const loadInvoices = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const response = await api.billing.getInvoices(workspaceId, {
        limit: PAGE_SIZE,
        skip: (page - 1) * PAGE_SIZE,
        ...(filter === "all" ? {} : { status: filter })
      });
      const data = response.data || response;
      setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
      setTotal(Number(data.total) || 0);
      setSummary(data.summary || { totalSpent: 0, totalInvoices: Number(data.total) || 0, paidInvoices: 0, pendingInvoices: 0 });
    } catch (loadError) {
      setError(loadError.message || "Unable to load billing history");
    } finally { setLoading(false); }
  }, [workspaceId, filter, page]);

  useEffect(() => { loadInvoices(); }, [loadInvoices]);

  const handleExport = async () => {
    if (!workspaceId || exporting) return;
    setExporting(true);
    try {
      const response = await api.billing.getInvoices(workspaceId, { limit: 1000, skip: 0 });
      const allInvoices = response.data?.invoices || response.invoices || [];
      if (!allInvoices.length) { toast("There are no invoices to export", "info"); return; }
      const rows = [
        ["Invoice", "Date", "Plan", "Currency", "Subtotal", "Tax", "Total", "Status", "Billing period start", "Billing period end"],
        ...allInvoices.map((invoice) => [
          invoice.invoiceNumber || invoice.providerInvoiceId,
          formatDate(invoice.createdAt),
          invoice.subscription?.plan || "—",
          invoice.currency || "INR",
          invoice.subtotal,
          invoice.tax,
          invoice.total,
          invoice.status,
          formatDate(invoice.billingPeriodStart),
          formatDate(invoice.billingPeriodEnd)
        ])
      ];
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `billing-history-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Billing history exported", "success");
    } catch (exportError) {
      toast(exportError.message || "Unable to export billing history", "error");
    } finally { setExporting(false); }
  };

  const downloadInvoice = (invoice) => {
    if (invoice.invoiceUrl || invoice.receiptUrl) {
      window.open(invoice.invoiceUrl || invoice.receiptUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const printWindow = window.open("", "_blank", "width=800,height=700");
    if (!printWindow) { toast("Allow pop-ups to print this invoice", "warning"); return; }
    const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
    const plan = invoice.subscription?.plan || "Workspace plan";
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${safe(invoice.invoiceNumber)}</title><style>body{font:14px/1.6 Arial,sans-serif;color:#202124;max-width:700px;margin:48px auto;padding:0 24px}h1{font-size:24px}table{width:100%;border-collapse:collapse;margin-top:28px}td{padding:12px 8px;border-bottom:1px solid #ddd}td:last-child{text-align:right}small{color:#666}@page{margin:18mm}</style></head><body><h1>Invoice</h1><p>${safe(invoice.invoiceNumber || invoice.providerInvoiceId || "")}</p><small>${safe(workspaceName)} · ${safe(formatDate(invoice.createdAt))}</small><table><tr><td>Plan</td><td>${safe(plan)}</td></tr><tr><td>Billing period</td><td>${safe(formatDate(invoice.billingPeriodStart))} – ${safe(formatDate(invoice.billingPeriodEnd))}</td></tr><tr><td>Subtotal</td><td>${safe(formatMoney(invoice.subtotal, invoice.currency))}</td></tr><tr><td>Tax</td><td>${safe(formatMoney(invoice.tax, invoice.currency))}</td></tr><tr><td><strong>Total</strong></td><td><strong>${safe(formatMoney(invoice.total, invoice.currency))}</strong></td></tr><tr><td>Status</td><td>${safe(invoice.status)}</td></tr></table><script>window.addEventListener('load',()=>{window.focus();window.print()})<\/script></body></html>`);
    printWindow.document.close();
  };

  if (workspaceLoading) {
    return <div><Crumb items={["Dashboard", "Billing", "History"]} /><PageHeader title="Billing History" subtitle="Workspace invoices and payment records." /><section className="card p-5 mt-6" role="status">Loading billing history…</section></div>;
  }

  if (!workspaceId) {
    return <div><Crumb items={["Dashboard", "Billing", "History"]} /><PageHeader title="Billing History" subtitle="Workspace invoices and payment records." /><section className="card billing-empty-state"><Receipt size={24} /><div><h2>No workspace found</h2><p>{error || "Create a project to set up a workspace and view its billing records."}</p></div><Link className="btn btn-primary" href="/dashboard/projects/create">Create a project</Link></section></div>;
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const stats = [
    { label: "Total paid", value: formatMoney(summary.totalSpent), icon: Wallet },
    { label: "Invoices", value: summary.totalInvoices, icon: Receipt },
    { label: "Paid", value: summary.paidInvoices, icon: CheckCircle2 },
    { label: "Open", value: summary.pendingInvoices, icon: Clock3 }
  ];

  return (
    <div className="billing-history-page">
      <Crumb items={["Dashboard", "Billing", "History"]} />
      <PageHeader title="Billing History" subtitle={`Invoices and payment records for ${workspaceName}.`}>
        <Link className="btn btn-outline" href={`/dashboard/billing?workspaceId=${encodeURIComponent(workspaceId)}`}><ArrowLeft size={15} /> Billing overview</Link>
        <button className="btn btn-primary" onClick={handleExport} disabled={exporting || !summary.totalInvoices} type="button"><ArrowDownToLine size={15} />{exporting ? "Exporting…" : "Export CSV"}</button>
      </PageHeader>

      {error ? <div className="billing-history-error" role="alert">{error}<button className="btn btn-outline" type="button" onClick={loadInvoices}>Retry</button></div> : null}

      <div className="billing-history-stats">
        {stats.map(({ label, value, icon: Icon }) => <article className="billing-history-stat" key={label}><span><Icon size={16} />{label}</span><strong>{value}</strong></article>)}
      </div>

      <section className="billing-history-table-card">
        <div className="billing-history-toolbar">
          <div><h2>Invoices</h2><p>{total} record{total === 1 ? "" : "s"} · {workspaceName}</p></div>
          <label><span className="sr-only">Filter invoices by status</span><select className="input" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>
            <option value="all">All statuses</option><option value="draft">Draft</option><option value="open">Open</option><option value="paid">Paid</option><option value="failed">Failed</option><option value="void">Void</option><option value="refunded">Refunded</option>
          </select></label>
        </div>

        {loading ? <div className="billing-history-empty" role="status">Loading invoices…</div> : invoices.length === 0 ? <div className="billing-history-empty"><FileText size={24} /><strong>No invoices found</strong><span>{filter === "all" ? "Invoices will appear here after the workspace has a billing transaction." : `There are no ${filter} invoices for this workspace.`}</span></div> : (
          <div className="billing-history-table-wrap"><table className="data-table billing-history-table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th><th /></tr></thead>
            <tbody>{invoices.map((invoice) => <tr key={invoice._id}>
              <td><button className="billing-invoice-link" type="button" onClick={() => setSelected(invoice)}>{invoice.invoiceNumber || invoice.providerInvoiceId || "Invoice"}</button></td>
              <td>{formatDate(invoice.createdAt)}</td>
              <td>{invoice.subscription?.plan || "—"}</td>
              <td>{formatMoney(invoice.total ?? invoice.amount, invoice.currency)}</td>
              <td><StatusBadge status={invoice.status} /></td>
              <td><button className="btn btn-ghost billing-invoice-action" onClick={() => downloadInvoice(invoice)} type="button"><ArrowDownToLine size={14} /> Download</button></td>
            </tr>)}</tbody>
          </table></div>
        )}

        <div className="billing-history-pagination"><span>Page {Math.min(page, pageCount)} of {pageCount}</span><div><button className="btn btn-outline" type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button><button className="btn btn-outline" type="button" disabled={page >= pageCount || loading} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>
      </section>

      <Drawer open={!!selected} title="Invoice details" onClose={() => setSelected(null)}>
        {selected ? <div className="billing-invoice-detail">
          <span className="billing-invoice-detail-number">{selected.invoiceNumber || selected.providerInvoiceId || "Invoice"}</span>
          <StatusBadge status={selected.status} />
          <dl><div><dt>Plan</dt><dd>{selected.subscription?.plan || "—"}</dd></div><div><dt>Invoice date</dt><dd>{formatDate(selected.createdAt)}</dd></div><div><dt>Billing period</dt><dd>{formatDate(selected.billingPeriodStart)} – {formatDate(selected.billingPeriodEnd)}</dd></div><div><dt>Subtotal</dt><dd>{formatMoney(selected.subtotal, selected.currency)}</dd></div><div><dt>Tax</dt><dd>{formatMoney(selected.tax, selected.currency)}</dd></div><div className="is-total"><dt>Total</dt><dd>{formatMoney(selected.total ?? selected.amount, selected.currency)}</dd></div></dl>
          <button className="btn btn-primary" onClick={() => downloadInvoice(selected)} type="button"><ArrowDownToLine size={15} /> Download invoice</button>
        </div> : null}
      </Drawer>
    </div>
  );
}
