"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  Bold,
  Code,
  Download,
  FileText,
  Image,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Plus,
  Search,
  Table,
  Trash2,
  Wand2
} from "lucide-react";
import { ConfirmDialog, EmptyState, PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const toolbarActions = [
  { icon: Bold, label: "Bold" },
  { icon: Italic, label: "Italic" },
  { icon: LinkIcon, label: "Link" },
  { icon: Code, label: "Code" },
  { icon: Image, label: "Image" },
  { icon: Table, label: "Table" },
  { icon: List, label: "List" },
  { icon: ListOrdered, label: "Ordered List" }
];

const aiActions = [
  { label: "Improve Writing", icon: Wand2, desc: "Enhance clarity and style" },
  { label: "Generate API Docs", icon: Code, desc: "Auto-document endpoints" },
  { label: "Summarize", icon: FileText, desc: "Create a brief summary" },
  { label: "Fix Grammar", icon: Bold, desc: "Correct errors" }
];

export default function ProjectDocsPage() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [activeDocId, setActiveDocId] = useState(null);
  const [search, setSearch] = useState("");
  const [deleteDialog, setDeleteDialog] = useState(null);
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiProcessing, setAiProcessing] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const editorRef = useRef(null);

  useEffect(() => {
    if (!projectId) return;
    let ignore = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const [projectResult, docsResult] = await Promise.allSettled([
          api.projects.get(projectId),
          api.files.docs.list(projectId, { page: 1, limit: 50 })
        ]);
        if (projectResult.status === "rejected") throw projectResult.reason;
        const projectResponse = projectResult.value;
        const nextProject = projectResponse?.data?.project || projectResponse?.project || null;
        if (!nextProject) throw new Error("Project not found or you do not have access to it.");
        const docsResponse = docsResult.status === "fulfilled" ? docsResult.value : null;
        const nextDocs = docsResponse?.data?.documents || docsResponse?.documents || [];
        if (!Array.isArray(nextDocs)) throw new Error("The project documents response was invalid.");
        if (!ignore) {
          setProject(nextProject);
          setDocuments(nextDocs);
          if (nextDocs.length) {
            setActiveDocId(nextDocs[0]._id);
            setContent(nextDocs[0].content || "");
            setTitle(nextDocs[0].title || "Untitled document");
          } else {
            setActiveDocId(null);
            setContent("");
            setTitle("");
          }
          if (docsResult.status === "rejected") setError(docsResult.reason?.message || "Project loaded, but its documents could not be fetched.");
        }
      } catch (err) {
        if (!ignore) setError(typeof err?.message === "string" ? err.message : "Unable to load project documentation");
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    load();
    return () => { ignore = true; };
  }, [projectId, attempt]);

  const filteredDocs = useMemo(() => documents.filter((doc) => {
    return !search || (doc.title || "").toLowerCase().includes(search.toLowerCase());
  }), [documents, search]);

  const currentDoc = documents.find((doc) => doc._id === activeDocId) || documents[0] || null;

  useEffect(() => {
    if (currentDoc) {
      setContent(currentDoc.content || "");
      setTitle(currentDoc.title || "Untitled document");
    }
  }, [currentDoc]);

  if (!project && !loading) {
    return <EmptyState icon={FileText} title="Unable to open project documentation" description={error || "This project cannot be opened right now."} action="Retry" onAction={() => setAttempt((value) => value + 1)} />;
  }

  async function handleSave() {
    if (!currentDoc) {
      toast("Create a document before saving", "error");
      return;
    }

    try {
      setSaving(true);
      await api.files.docs.update(projectId, currentDoc._id, { content, title: title.trim() || currentDoc.title, slug: currentDoc.slug, visibility: currentDoc.visibility || "workspace" });
      const updated = documents.map((doc) => doc._id === currentDoc._id ? { ...doc, content, title: title.trim() || currentDoc.title } : doc);
      setDocuments(updated);
      toast("Saved", "success");
    } catch (err) {
      toast(typeof err?.message === "string" ? err.message : "Unable to save document", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleNewDoc() {
    try {
      const nextTitle = `New Document ${documents.length + 1}`;
      const payload = { title: nextTitle, slug: `${nextTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}-${Date.now().toString(36)}`, content: "# New Document\n\nStart writing here.", contentFormat: "markdown", visibility: "workspace" };
      const response = await api.files.docs.create(projectId, payload);
      const created = response?.data?.document || response?.document;
      if (created) {
        setDocuments((current) => [created, ...current]);
        setActiveDocId(created._id);
        setContent(created.content || "");
        setTitle(created.title || nextTitle);
      }
      toast("New doc created", "success");
    } catch (err) {
      toast(typeof err?.message === "string" ? err.message : "Unable to create document", "error");
    }
  }

  async function handleDeleteDoc() {
    if (!currentDoc) return;
    try {
      await api.files.docs.delete(projectId, currentDoc._id);
      const nextDocuments = documents.filter((doc) => doc._id !== currentDoc._id);
      setDocuments(nextDocuments);
      if (nextDocuments.length) {
        setActiveDocId(nextDocuments[0]._id);
        setContent(nextDocuments[0].content || "");
        setTitle(nextDocuments[0].title || "Untitled document");
      } else {
        setActiveDocId(null);
        setContent("");
        setTitle("");
      }
      toast("Document deleted", "success");
      setDeleteDialog(null);
    } catch (err) {
      toast(typeof err?.message === "string" ? err.message : "Unable to delete document", "error");
    }
  }

  async function handleAIAction(action) {
    const canGenerateInitialDocs = action === "Generate API Docs" && !content.trim();
    if (!content.trim() && !canGenerateInitialDocs) return toast("Add some document content first.", "warning");
    const instructions = {
      "Improve Writing": "Improve clarity and style while preserving meaning and markdown structure.",
      "Generate API Docs": "Rewrite the content as concise, accurate API documentation. Do not invent endpoints or behavior.",
      Summarize: "Summarize the document clearly in markdown, retaining key details.",
      "Fix Grammar": "Correct grammar and spelling while preserving wording, meaning, and markdown structure as much as possible."
    };
    try {
      setAiProcessing(true);
      const projectContext = [
        `Project: ${project?.name || projectId}`,
        project?.description ? `Description: ${project.description}` : "",
        project?.repository?.name ? `Repository: ${project.repository.name}` : "",
        project?.repository?.defaultBranch ? `Default branch: ${project.repository.defaultBranch}` : ""
      ].filter(Boolean).join("\n");
      const prompt = canGenerateInitialDocs
        ? `Create initial API documentation using only the project metadata below. Do not claim you inspected source code or invent API routes, authentication rules, or behavior. Clearly mark unknown details as needing confirmation.\n\n${projectContext}`
        : `${instructions[action] || action}\n\n${projectContext}\nDocument title: ${title || currentDoc?.title || "Untitled document"}\n\nDocument content:\n${content}`;
      const response = await api.ai.tools.documentation({
        prompt,
        documentationType: action.toLowerCase().replaceAll(" ", "-"),
        projectName: project?.name || ""
      });
      const result = response?.data?.result?.markdown || response?.data?.markdown;
      if (!result) throw new Error("The AI service did not return updated document content.");
      const nextTitle = canGenerateInitialDocs && !currentDoc
        ? `${project?.name || "Project"} API Documentation`
        : (title.trim() || currentDoc?.title || "Untitled document");
      let savedDocument;
      if (currentDoc) {
        await api.files.docs.update(projectId, currentDoc._id, { content: result, title: nextTitle, slug: currentDoc.slug, visibility: currentDoc.visibility || "workspace" });
        savedDocument = { ...currentDoc, content: result, title: nextTitle };
        setDocuments((current) => current.map((doc) => doc._id === currentDoc._id ? savedDocument : doc));
      } else {
        const slugBase = nextTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project-api-documentation";
        const createdResponse = await api.files.docs.create(projectId, {
          title: nextTitle,
          slug: `${slugBase.slice(0, 55)}-${Date.now().toString(36)}`,
          content: result,
          contentFormat: "markdown",
          visibility: "workspace"
        });
        savedDocument = createdResponse?.data?.document || createdResponse?.document;
        if (!savedDocument?._id) throw new Error("The document was generated, but could not be saved.");
        setDocuments((current) => [savedDocument, ...current]);
        setActiveDocId(savedDocument._id);
      }
      setContent(result);
      setTitle(nextTitle);
      toast(`${action} complete and saved`, "success");
    } catch (err) {
      toast(typeof err?.message === "string" ? err.message : `Unable to ${action.toLowerCase()}.`, "error");
    } finally {
      setAiProcessing(false);
    }
  }

  function applyToolbarAction(action) {
    const editor = editorRef.current;
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selectedText = content.slice(start, end);
    if (action === "Link" || action === "Image") {
      const url = window.prompt(action === "Link" ? "Link URL" : "Image URL", "https://");
      if (url === null) return;
      const replacement = action === "Link"
        ? `[${selectedText || "link text"}](${url || "url"})`
        : `![alt text](${url || "image-url"})`;
      insertAtSelection(editor, content, start, end, replacement, setContent);
      return;
    }
    const actions = {
      Bold: (text) => `**${text || "bold text"}**`,
      Italic: (text) => `*${text || "italic text"}*`,
      Code: (text) => `\`${text || "code"}\``,
      Table: () => "| Column 1 | Column 2 |\n| --- | --- |\n| Value | Value |",
      List: (text) => (text || "List item").split("\n").map((line) => `- ${line}`).join("\n"),
      "Ordered List": (text) => (text || "List item").split("\n").map((line, index) => `${index + 1}. ${line}`).join("\n")
    };
    const replacement = actions[action]?.(selectedText);
    if (replacement === undefined) return;
    insertAtSelection(editor, content, start, end, replacement, setContent);
  }

  function exportDocument() {
    if (!currentDoc) return toast("Create a document before exporting", "warning");
    const filePart = (title || currentDoc.title || "document").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${filePart}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Markdown document downloaded", "success");
  }

  return (
    <>
      <Crumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: project?.name || projectId, href: `/dashboard/projects/${projectId}` }, { label: "Documentation" }]} />
      <PageHeader title="Documentation" subtitle="Project docs and guides">
        <button className="btn btn-primary" onClick={handleNewDoc} disabled={loading} style={{ minHeight: 36, fontSize: 13 }} type="button">
          <Plus size={15} /> New Doc
        </button>
      </PageHeader>

      {error ? <div className="project-docs-error" role="alert"><span>{error}</span><button className="btn btn-ghost" onClick={() => setAttempt((value) => value + 1)} type="button">Retry</button></div> : null}

      {loading ? (
        <div className="stat-card project-docs-loading" role="status">Loading project documents...</div>
      ) : (
        <div className="project-docs-workspace">
          <div className="stat-card project-docs-sidebar">
            <div className="dash-search project-docs-search">
              <Search size={14} color="var(--muted)" />
              <input placeholder="Search docs..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ fontSize: 13 }} />
            </div>
            {filteredDocs.map((doc) => (
              <button
                key={doc._id}
                className={`sidebar-item ${activeDocId === doc._id ? "active" : ""}`}
                onClick={() => { setActiveDocId(doc._id); setContent(doc.content || ""); setTitle(doc.title || "Untitled document"); }}
                style={{ borderRadius: 10, padding: "8px 10px", fontSize: 13 }}
                type="button"
              >
                <FileText size={15} />
                <span className="project-docs-nav-title">{doc.title}</span>
              </button>
            ))}
            {!filteredDocs.length ? <div className="project-docs-list-empty">{search ? "No documents match this search." : "No documents yet. Create one to start writing."}</div> : null}
            <div style={{ height: 1, background: "var(--border)", margin: "8px 0" }} />
            <span className="muted" style={{ fontSize: 11, padding: "0 10px" }}>
              {currentDoc ? `Updated ${new Date(currentDoc.updatedAt || currentDoc.createdAt).toLocaleDateString()}` : "No document selected"}
            </span>
          </div>

          <div className="project-docs-editor-column">
            <div className="stat-card project-docs-toolbar">
              {toolbarActions.map((action) => (
                <button key={action.label} className="icon-btn project-docs-tool" onClick={() => applyToolbarAction(action.label)} aria-label={action.label} title={action.label} type="button" disabled={!currentDoc}>
                  <action.icon size={15} />
                </button>
              ))}
              <div className="project-docs-toolbar-spacer" />
              <span className="project-docs-save-state">{saving ? "Saving..." : currentDoc ? `${content.length.toLocaleString()} characters` : "No document selected"}</span>
              <button className="btn btn-outline" onClick={handleSave} disabled={saving || !currentDoc} style={{ minHeight: 34, padding: "0 14px", fontSize: 12 }} type="button">
                {saving ? "Saving..." : "Save"}
              </button>
            </div>

            <div className="stat-card project-docs-editor">
              <input className="project-docs-title" aria-label="Document title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Untitled document" disabled={!currentDoc} />
              <textarea
                ref={editorRef}
                aria-label="Document markdown editor"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                disabled={!currentDoc}
                placeholder="Start writing your documentation..."
              />
            </div>
          </div>

          <div className="stat-card project-docs-ai-sidebar">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div className="logo-mark" style={{ width: 32, height: 32, background: "linear-gradient(135deg, var(--purple), var(--primary))" }}>
                <Wand2 size={16} />
              </div>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>AI Assistant</p>
            </div>
            {aiActions.map((action) => (
              <div key={action.label}>
                <button className="project-docs-ai-action" onClick={() => handleAIAction(action.label)} disabled={aiProcessing || (!currentDoc && action.label !== "Generate API Docs")} type="button">
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <action.icon size={14} color="var(--purple)" />
                    <span style={{ fontWeight: 700, fontSize: 12 }}>{aiProcessing ? "Working..." : action.label}</span>
                  </div>
                  <span className="muted" style={{ fontSize: 11 }}>{action.desc}</span>
                </button>
              </div>
            ))}
            <div style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />
            <button className="btn btn-outline" onClick={exportDocument} disabled={!currentDoc} style={{ minHeight: 36, fontSize: 12, width: "100%" }} type="button"><Download size={14} /> Export Markdown</button>
            <button className="btn btn-outline" onClick={() => setDeleteDialog(true)} disabled={!currentDoc} style={{ minHeight: 36, fontSize: 12, width: "100%", color: "var(--danger)" }} type="button">Delete Document</button>
          </div>
        </div>
      )}

      <ConfirmDialog open={!!deleteDialog} title="Delete Document" description="This document will be permanently deleted." confirmLabel="Delete" danger onConfirm={handleDeleteDoc} onCancel={() => setDeleteDialog(null)} />
    </>
  );
}

function insertAtSelection(editor, content, start, end, replacement, setContent) {
  setContent(`${content.slice(0, start)}${replacement}${content.slice(end)}`);
  requestAnimationFrame(() => {
    editor.focus();
    editor.setSelectionRange(start + replacement.length, start + replacement.length);
  });
}
