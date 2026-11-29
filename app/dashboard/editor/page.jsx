"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Code2, FileCode, Plus, Save, Sparkles, Terminal, Trash2, X } from "lucide-react";
import { ConfirmDialog, toast } from "@/components/dashboard-ui";
import { api } from "@/lib/api";

export default function WebEditorPage() {
  const [files, setFiles] = useState([]);
  const [activeFileId, setActiveFileId] = useState("");
  const [draft, setDraft] = useState("");
  const [newFileName, setNewFileName] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [showTerminal, setShowTerminal] = useState(true);
  const [terminalOutput, setTerminalOutput] = useState(["Editor ready. Select a file to begin."]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);

  const MAX_FILE_NAME_LENGTH = 64;

  const activeFile = useMemo(
    () => files.find((file) => file._id === activeFileId) || null,
    [files, activeFileId],
  );
  const hasUnsavedChanges = Boolean(activeFile && draft !== (activeFile.content || ""));
  const lineCount = draft ? draft.split("\n").length : 1;

  const normalizeFileName = (value) => value.replace(/[\\/:*?"<>|]+/g, "").trim();

  const loadFiles = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const response = await api.editor.files.list({ page: 1, limit: 100 });
      const items = response?.data?.files || response?.files || [];

      const hydrated = await Promise.all(
        items.map(async (file) => {
          try {
            const detail = await api.editor.files.get(file._id);
            const fresh = detail?.data?.file || detail?.file;
            return fresh || file;
          } catch {
            return file;
          }
        }),
      );

      setFiles(hydrated);
      if (!hydrated.length) setDraft("");
      setActiveFileId((currentId) =>
        hydrated.some((file) => file._id === currentId)
          ? currentId
          : hydrated[0]?._id || "",
      );
    } catch (err) {
      setError(err.message || "Unable to load files");
      toast(err.message || "Unable to load files", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  useEffect(() => {
    if (!activeFile) {
      setDraft("");
      return;
    }
    setDraft(activeFile.content || "");
  }, [activeFile]);

  const handleSave = async () => {
    if (!activeFile) return;

    try {
      setSaving(true);
      const payload = {
        title: activeFile.title || activeFile.path || "Untitled",
        path: activeFile.path,
        language: activeFile.language || "javascript",
        content: draft,
      };
      const response = await api.editor.files.update(activeFile._id, payload);
      const updated = response?.data?.file || response?.file || activeFile;
      setFiles((prev) => prev.map((file) => (file._id === activeFile._id ? { ...file, ...updated } : file)));
      toast(`Saved ${updated.path || activeFile.path}`, "success");
    } catch (err) {
      toast(err.message || "Save failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFile = async () => {
    const cleanedName = normalizeFileName(newFileName);
    if (!cleanedName) {
      toast("Please enter a file name before creating the file.", "error");
      return;
    }

    if (cleanedName.length > MAX_FILE_NAME_LENGTH) {
      toast(`File name is too long. Keep it under ${MAX_FILE_NAME_LENGTH} characters.`, "error");
      return;
    }

    const safeName = cleanedName.includes("/") ? cleanedName.split("/").pop() : cleanedName;
    const path = `src/${safeName}`;

    try {
      const response = await api.editor.files.create({
        title: safeName,
        path,
        language: safeName.endsWith(".css") ? "css" : safeName.endsWith(".json") ? "json" : safeName.endsWith(".md") ? "markdown" : "javascript",
        content: "",
      });

      const created = response?.data?.file || response?.file;
      if (!created) return;

      setFiles((prev) => [created, ...prev]);
      setActiveFileId(created._id);
      setDraft(created.content || "");
      setNewFileName("");
      toast(`Created ${path}`, "success");
    } catch (err) {
      toast(err.message || "Unable to create file", "error");
    }
  };

  const confirmDeleteFile = async () => {
    if (!activeFile) return;

    try {
      await api.editor.files.delete(activeFile._id);
      const remaining = files.filter((file) => file._id !== activeFile._id);
      setFiles(remaining);
      setDeleteDialogOpen(false);
      if (remaining.length) {
        setActiveFileId(remaining[0]._id);
      } else {
        setActiveFileId("");
        setDraft("");
      }
      toast("File deleted", "success");
    } catch (err) {
      toast(err.message || "Delete failed", "error");
    }
  };

  const runAIReview = async () => {
    if (!activeFile || !draft.trim()) {
      toast("Open a file with code before running an AI review.", "warning");
      return;
    }
    setAiAnalyzing(true);
    try {
      const response = await api.ai.tools.reviewCode({
        code: draft,
        language: activeFile.language || "plaintext",
        reviewFocus: "Correctness, security, performance, maintainability, and readability",
      });
      const result = response?.data?.result;
      const findings = result?.findings || [];
      setTerminalOutput([
        result?.summary || "Review complete.",
        ...findings.map((finding) => `${finding.severity || "Finding"}: ${finding.title}`),
        ...(findings.length ? [] : ["No findings were returned."]),
      ]);
      setShowTerminal(true);
      toast(`AI review complete: ${findings.length} finding${findings.length === 1 ? "" : "s"}.`, "success");
    } catch (err) {
      toast(err.message || "AI review failed", "error");
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleEditorKeyDown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      handleSave();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const input = event.currentTarget;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      setDraft(`${draft.slice(0, start)}  ${draft.slice(end)}`);
      requestAnimationFrame(() => input.setSelectionRange(start + 2, start + 2));
    }
  };

  const handleSelectFile = async (fileId) => {
    const file = files.find((item) => item._id === fileId);
    if (!file) return;

    setActiveFileId(fileId);
    if (file.content !== undefined) {
      setDraft(file.content || "");
      return;
    }

    try {
      const detail = await api.editor.files.get(fileId);
      const fresh = detail?.data?.file || detail?.file;
      if (fresh) {
        setFiles((prev) => prev.map((item) => (item._id === fileId ? { ...item, ...fresh } : item)));
        setDraft(fresh.content || "");
      }
    } catch (err) {
      toast(err.message || "Unable to load file contents", "error");
    }
  };

  const fileTree = files.length ? files : [];

  if (loading) {
    return (
      <div className="card editor-loading"><span className="editor-loading-spinner" />Loading workspace files...</div>
    );
  }

  return (
    <div className="editor-workspace">
      <div className="editor-toolbar">
        <div className="editor-brand">
          <Code2 size={20} style={{ color: "var(--primary)" }} />
          <span className="editor-brand-title">Devflow Editor</span>
          {activeFile ? (
            <span className="editor-current-path">
              {activeFile.path}
            </span>
          ) : null}
          {hasUnsavedChanges && <span className="editor-unsaved-indicator">Unsaved changes</span>}
        </div>

        <div className="editor-toolbar-actions">
          <input
            className="editor-new-file-input"
            value={newFileName}
            onChange={(event) => setNewFileName(event.target.value)}
            placeholder="filename.js"
          />
          <button className="btn btn-outline editor-toolbar-button" onClick={handleCreateFile} type="button">
            <Plus size={14} /> New File
          </button>
          <button className="btn btn-outline editor-toolbar-button" onClick={runAIReview} disabled={aiAnalyzing || !activeFile} type="button">
            <Sparkles size={14} /> {aiAnalyzing ? "Reviewing..." : "Review with AI"}
          </button>
          <button className="btn btn-primary editor-toolbar-button" onClick={handleSave} disabled={!activeFile || saving || !hasUnsavedChanges} type="button">
            <Save size={14} /> {saving ? "Saving..." : "Save"}
          </button>
          {activeFile ? (
            <button className="btn btn-ghost editor-toolbar-button" onClick={() => setDeleteDialogOpen(true)} type="button">
              <Trash2 size={14} /> Delete
            </button>
          ) : null}
        </div>
      </div>

      {error ? <div className="editor-error" role="alert">{error}</div> : null}

      <div className="editor-workspace-body">
        <aside className="editor-explorer">
          <div className="editor-explorer-heading">
            Workspace Explorer
          </div>

          <div className="editor-file-list">
            {fileTree.length === 0 ? (
              <div className="muted text-sm">No files yet.</div>
            ) : (
              fileTree.map((file) => (
                <button
                  key={file._id}
                  onClick={() => handleSelectFile(file._id)}
                  className={`editor-file-button${activeFileId === file._id ? " active" : ""}`}
                  type="button"
                >
                  <FileCode size={15} />
                  {file.path.split("/").pop()}
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="editor-code-pane" aria-label="Code editor">
          {activeFile ? (
            <>
              <div className="editor-tabs">
                <div className="editor-tab">
                  <FileCode size={14} />
                  {activeFile.path}
                </div>
              </div>

              <textarea
                className="editor-textarea"
                aria-label={`Editor content for ${activeFile.path}`}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
              />
            </>
          ) : (
            <div className="editor-empty-state">
              <FileCode size={28} />
              <strong>Create or select a file</strong>
              <span>Your code will appear here when a file is open.</span>
            </div>
          )}

          {showTerminal ? (
            <div className="editor-output-panel">
              <div className="editor-output-heading">
                <span><Terminal size={14} /> Editor output</span>
                <button onClick={() => setShowTerminal(false)} aria-label="Hide editor output" type="button"><X size={14} /></button>
              </div>

              <div className="editor-output-content">
                {terminalOutput.map((line, index) => (
                  <div key={`${line}-${index}`}>{line}</div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <div className="editor-statusbar">
        <div>
          <span>main</span>
          <span>UTF-8</span>
          <span>{activeFile?.language || "JavaScript"}</span>
        </div>
        <div>
          <button onClick={() => setShowTerminal(!showTerminal)} type="button">
            Output {showTerminal ? "Hide" : "Show"}
          </button>
          <span>{activeFile ? `${lineCount} lines` : "No file open"}</span>
        </div>
      </div>

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Delete file"
        description={`This will permanently remove ${activeFile?.path || "this file"} from your editor workspace.`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteFile}
        onCancel={() => setDeleteDialogOpen(false)}
      />
    </div>
  );
}
