"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Code2, Copy, Heart, Plus, RefreshCw, Search, Tag, Trash2 } from "lucide-react";
import { ConfirmDialog, PageHeader, StatCard, toast } from "@/components/dashboard-ui";
import { Crumb, Drawer } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const emptySnippetDraft = {
  title: "",
  description: "",
  code: "",
  language: "javascript",
  framework: "",
  tags: [],
};

const createSnippetDraft = () => ({
  ...emptySnippetDraft,
  title: "",
  description: "",
  code: "",
  language: "javascript",
  framework: "",
  tags: [],
});

function getErrorMessage(error, fallback) {
  if (typeof error === "string" && error.trim()) return error;
  if (typeof error?.message === "string" && error.message.trim()) return error.message;
  return fallback;
}

export default function SnippetsPage() {
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({ total: 0, favorites: 0, languages: 0, recentlyUsed: 0 });
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null);
  const [create, setCreate] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");

  const loadSnippets = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [listResult, statsResult] = await Promise.allSettled([
        api.snippets.list({ page: 1, limit: 50 }),
        api.snippets.stats(),
      ]);
      if (listResult.status === "rejected") throw listResult.reason;
      const listResponse = listResult.value;
      const snippets = listResponse?.data?.snippets || listResponse?.snippets || [];
      if (!Array.isArray(snippets)) throw new Error("The snippets response was invalid");
      const statsResponse = statsResult.status === "fulfilled" ? statsResult.value : null;
      const statsData = statsResponse?.data || statsResponse || {};
      setItems(snippets);
      setStats({
        total: statsData.total ?? snippets.length,
        favorites: statsData.favorites ?? snippets.filter((snippet) => snippet.isFavorite).length,
        languages: statsData.languages ?? new Set(snippets.map((snippet) => snippet.language).filter(Boolean)).size,
        recentlyUsed: statsData.recentlyUsed ?? 0,
      });
    } catch (err) {
      const message = getErrorMessage(err, "Unable to load snippets");
      setError(message);
      toast(message, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSnippets();
  }, [loadSnippets]);

  const rows = useMemo(() => {
    const term = q.toLowerCase();
    return items.filter((snippet) => `${snippet.title} ${snippet.description} ${(snippet.tags || []).join(" ")}`.toLowerCase().includes(term));
  }, [items, q]);

  const openEditor = (snippet) => {
    setCreate(false);
    setSelected(snippet);
    setDraft({
      title: snippet.title,
      description: snippet.description || "",
      code: snippet.code,
      language: snippet.language || "javascript",
      framework: snippet.framework || "",
      tags: snippet.tags || [],
    });
  };

  const openCreateDialog = () => {
    setSelected(null);
    setCreate(true);
    setDraft(createSnippetDraft());
  };

  const saveSnippet = async () => {
    if (!draft || !draft.title.trim()) {
      toast("Snippet title is required before saving.", "error");
      return;
    }

    if (!draft.code.trim()) {
      toast("Snippet code cannot be empty.", "error");
      return;
    }

    if (!selected || !draft) return;
    try {
      setSaving(true);
      const response = await api.snippets.update(selected._id, draft);
      const updated = response?.data?.snippet || response?.snippet || { ...selected, ...draft };
      setItems((prev) => prev.map((snippet) => (snippet._id === selected._id ? { ...snippet, ...updated } : snippet)));
      setSelected(null);
      setDraft(null);
      toast("Snippet saved.", "success");
      await loadSnippets();
    } catch (err) {
      toast(getErrorMessage(err, "Snippet update failed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const saveNewSnippet = async () => {
    if (!draft || !draft.title.trim()) {
      toast("Please enter a snippet title before saving.", "error");
      return;
    }

    if (!draft.code.trim()) {
      toast("Snippet content cannot be empty.", "error");
      return;
    }

    try {
      setSaving(true);
      const payload = {
        title: draft.title.trim(),
        description: draft.description?.trim() || "",
        code: draft.code,
        language: draft.language || "javascript",
        framework: draft.framework || "",
        tags: (draft.tags || []).map((tag) => tag.trim()).filter(Boolean),
      };
      await api.snippets.create(payload);
      setCreate(false);
      setDraft(null);
      toast("Snippet created.", "success");
      await loadSnippets();
    } catch (err) {
      toast(getErrorMessage(err, "Snippet creation failed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const createSnippet = async () => {
    return saveNewSnippet();
  };

  const toggleFavorite = async (snippet) => {
    try {
      setWorkingId(snippet._id);
      await api.snippets.favorite(snippet._id, !snippet.isFavorite);
      setItems((prev) => prev.map((item) => item._id === snippet._id ? { ...item, isFavorite: !item.isFavorite } : item));
      toast(snippet.isFavorite ? "Removed from favorites" : "Added to favorites", "success");
      await loadSnippets();
    } catch (err) {
      toast(getErrorMessage(err, "Unable to update favorites"), "error");
    } finally {
      setWorkingId("");
    }
  };

  const deleteSnippet = async (snippet) => {
    if (!snippet) return;
    try {
      setWorkingId(snippet._id);
      await api.snippets.delete(snippet._id);
      setItems((prev) => prev.filter((item) => item._id !== snippet._id));
      setDeleteDialog(null);
      toast("Snippet deleted.", "success");
      await loadSnippets();
    } catch (err) {
      toast(getErrorMessage(err, "Delete failed"), "error");
    } finally {
      setWorkingId("");
    }
  };

  const copySnippet = async (snippet) => {
    try {
      await navigator.clipboard.writeText(snippet.code || "");
      toast("Snippet copied to clipboard", "success");
    } catch {
      toast("Clipboard access is unavailable", "error");
    }
  };

  return (
    <div>
      <Crumb items={["Dashboard", "Editor", "Snippets"]} />
      <PageHeader title="Code Snippets" subtitle="Save, organize, search, and reuse your most useful code.">
        <button className="btn btn-outline" onClick={() => loadSnippets()} disabled={loading} type="button"><RefreshCw size={15} /> Refresh</button>
        <button className="btn btn-primary" onClick={openCreateDialog} type="button">
          <Plus size={16} />
          New Snippet
        </button>
      </PageHeader>

      <div className="dash-grid-4 mt-6">
        <StatCard label="Total Snippets" value={String(stats.total)} />
        <StatCard label="Favorites" value={String(stats.favorites)} />
        <StatCard label="Languages" value={String(stats.languages)} />
        <StatCard label="Recently Used" value={String(stats.recentlyUsed)} />
      </div>

      <section className="mt-6">
        {error ? <div className="card p-4 mb-4 text-(--danger)">{error}</div> : null}

        <label className="dash-search snippets-search mb-4">
          <Search size={16} />
          <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search snippets…" />
        </label>

        {loading ? (
          <div className="card p-6 text-sm text-(--muted)">Loading snippets…</div>
        ) : rows.length === 0 ? (
          <div className="card snippets-empty">
            <span className="snippet-loading-mark"><Search size={19} /></span>
            <strong>{q ? "No matching snippets" : "Your snippet library is empty"}</strong>
            <span>{q ? "Try a different search, or clear the search field." : "Save useful code here so you can reuse it later."}</span>
            {!q ? <button className="btn btn-primary" onClick={openCreateDialog} type="button"><Plus size={15} /> Create your first snippet</button> : null}
          </div>
        ) : (
          <div className="dash-grid-2 snippets-grid">
            {rows.map((snippet) => (
              <article className="card p-5 snippet-card" key={snippet._id}>
                <div className="snippet-card-heading">
                  <span className="badge">{snippet.language || "javascript"}</span>
                  <button className={`icon-btn snippet-favorite${snippet.isFavorite ? " is-favorite" : ""}`} onClick={() => toggleFavorite(snippet)} aria-label={snippet.isFavorite ? "Remove from favorites" : "Add to favorites"} disabled={workingId === snippet._id} type="button">
                    <Heart size={16} fill={snippet.isFavorite ? "currentColor" : "none"} />
                  </button>
                </div>
                <h3 className="snippet-title">{snippet.title}</h3>
                <p className="muted text-sm snippet-description">{snippet.description || "No description provided."}</p>
                <pre className="code-preview snippet-code"><code>{snippet.code}</code></pre>
                <div className="snippet-card-footer">
                  <small className="muted">{snippet.framework || "General"} · {snippet.tags?.length || 0} tags</small>
                  <div className="snippet-actions">
                    <button className="btn btn-ghost" onClick={() => copySnippet(snippet)} type="button">
                      <Copy size={15} /> Copy
                    </button>
                    <button className="btn btn-outline" onClick={() => openEditor(snippet)} type="button">Open</button>
                    <button className="btn btn-ghost snippet-delete" onClick={() => setDeleteDialog(snippet)} type="button" aria-label={`Delete ${snippet.title}`}><Trash2 size={15} /><span>Delete</span></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <Drawer open={!!selected} title="Snippet editor" onClose={() => { setSelected(null); setDraft(null); }}>
        {selected && draft ? <SnippetForm draft={draft} setDraft={setDraft} onSubmit={saveSnippet} saving={saving} submitLabel="Save changes" /> : null}
      </Drawer>

      <Drawer open={create} title="Create snippet" onClose={() => { setCreate(false); setDraft(null); }}>
        {create && draft && (
          <SnippetForm draft={draft} setDraft={setDraft} onSubmit={createSnippet} saving={saving} submitLabel="Create snippet" />
        )}
      </Drawer>

      <ConfirmDialog
        open={!!deleteDialog}
        title="Delete snippet"
        description={deleteDialog ? `This will permanently remove “${deleteDialog.title}” from your snippet library.` : "This snippet will be permanently deleted."}
        confirmLabel="Delete"
        danger
        onConfirm={() => deleteSnippet(deleteDialog)}
        onCancel={() => setDeleteDialog(null)}
      />
    </div>
  );
}

function SnippetForm({ draft, setDraft, onSubmit, saving, submitLabel }) {
  const update = (field) => (event) => setDraft((previous) => ({ ...previous, [field]: event.target.value }));
  const tagValue = (draft.tags || []).join(", ");

  return (
    <form className="snippet-form" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <label><span>Title <b aria-hidden="true">*</b></span><input className="input w-full" value={draft.title} onChange={update("title")} maxLength={200} required placeholder="e.g. Fetch with retry" /></label>
      <label><span>Description</span><textarea className="input w-full" value={draft.description} onChange={update("description")} maxLength={1000} rows={3} placeholder="What does this snippet do?" /></label>
      <div className="snippet-form-row">
        <label><span>Language</span><input className="input w-full" value={draft.language} onChange={update("language")} maxLength={50} placeholder="javascript" /></label>
        <label><span>Framework</span><input className="input w-full" value={draft.framework} onChange={update("framework")} maxLength={80} placeholder="Optional" /></label>
      </div>
      <label><span>Tags</span><input className="input w-full" value={tagValue} onChange={(event) => setDraft((previous) => ({ ...previous, tags: event.target.value.split(",").slice(0, 20) }))} placeholder="api, hooks, utils" /></label>
      <label><span>Code <b aria-hidden="true">*</b></span><textarea className="input w-full font-code snippet-form-code" value={draft.code} onChange={update("code")} rows={14} maxLength={51200} required spellCheck={false} placeholder="Paste or write your code here" /></label>
      <div className="snippet-form-footer"><span className="muted">{draft.code.length.toLocaleString()} / 51,200 characters</span><button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : submitLabel}</button></div>
    </form>
  );
}
