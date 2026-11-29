"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Play, RefreshCw, Save } from "lucide-react";
import { PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";

const defaultTemplate = {
  title: "Starter Playground",
  description: "A simple HTML/CSS/JS preview.",
  html: '<div class="app">\n  <h1>Hello DevFlow AI</h1>\n  <button id="btn">Click me</button>\n</div>',
  css: ".app { padding: 32px; font-family: Inter; }\nh1 { color: #3b82f6; }\nbutton { margin-top: 12px; }",
  javascript: "document.querySelector('#btn').textContent = 'Ready to build';\ndocument.querySelector('#btn').addEventListener('click', () => {\n  document.body.style.background = '#111827';\n});",
};

function getErrorMessage(error, fallback) {
  if (typeof error === "string" && error.trim()) return error;
  if (typeof error?.message === "string" && error.message.trim()) return error.message;
  return fallback;
}

function createPreviewDocument(playground) {
  const css = String(playground.css || "").replace(/<\/style/gi, "<\\/style");
  const javascript = String(playground.javascript || "").replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>${css}</style>
      </head>
      <body>
        ${playground.html || ""}
        <script>
          try {
            ${javascript}
          } catch (error) {
            console.error(error);
          }
        <\/script>
      </body>
    </html>`;
}

export default function Playground() {
  const [playgrounds, setPlaygrounds] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [activeTab, setActiveTab] = useState("html");
  const [source, setSource] = useState(defaultTemplate);
  const [previewHtml, setPreviewHtml] = useState(() => createPreviewDocument(defaultTemplate));
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewStatus, setPreviewStatus] = useState("Starter preview loaded");

  const loadPlaygrounds = useCallback(async () => {
    try {
      setLoading(true);
      const response = await api.playgrounds.list({ page: 1, limit: 50 });
      const items = response?.data?.playgrounds || response?.playgrounds || [];
      if (!Array.isArray(items)) throw new Error("The playground list response was invalid");
      setPlaygrounds(items);
      setSelectedId((currentId) =>
        items.some((item) => item._id === currentId) ? currentId : items[0]?._id || "",
      );
      if (!items.length) setSource(defaultTemplate);
    } catch (err) {
      toast(getErrorMessage(err, "Unable to load playgrounds"), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlaygrounds();
  }, [loadPlaygrounds]);

  const selectedPlayground = useMemo(
    () => playgrounds.find((item) => item._id === selectedId) || null,
    [playgrounds, selectedId],
  );

  useEffect(() => {
    if (!selectedPlayground) return;

    let isCurrentSelection = true;
    setPreviewStatus("Loading saved playground...");

    api.playgrounds.get(selectedPlayground._id)
      .then((response) => {
        if (!isCurrentSelection) return;
        const playground = response?.data?.playground || response?.playground;
        if (!playground) throw new Error("Unable to load this playground");

        const loadedSource = {
          title: playground.title || "Starter Playground",
          description: playground.description || "",
          html: playground.html || "",
          css: playground.css || "",
          javascript: playground.javascript || "",
        };
        setSource(loadedSource);
        setPreviewHtml(createPreviewDocument(loadedSource));
        setPreviewStatus("Saved playground loaded");
      })
      .catch((err) => {
        if (isCurrentSelection) {
          setPreviewStatus("Unable to load saved playground");
          toast(getErrorMessage(err, "Unable to load playground"), "error");
        }
      });

    return () => {
      isCurrentSelection = false;
    };
  }, [selectedPlayground]);

  const previewDoc = useMemo(() => {
    return createPreviewDocument(source);
  }, [source]);

  const savePlayground = async () => {
    try {
      setSaving(true);
      const payload = {
        title: source.title || selectedPlayground?.title || defaultTemplate.title,
        description: source.description || selectedPlayground?.description || defaultTemplate.description,
        html: source.html,
        css: source.css,
        javascript: source.javascript,
      };

      if (selectedPlayground) {
        const response = await api.playgrounds.update(selectedPlayground._id, payload);
        const updated = response?.data?.playground || response?.playground || { ...selectedPlayground, ...payload };
        setPlaygrounds((prev) => prev.map((item) => item._id === selectedPlayground._id ? { ...item, ...updated } : item));
        setSelectedId(updated._id || selectedPlayground._id);
      } else {
        const response = await api.playgrounds.create(payload);
        const created = response?.data?.playground || response?.playground;
        if (created) {
          setPlaygrounds((prev) => [created, ...prev]);
          setSelectedId(created._id);
        }
      }

      toast("Playground saved.", "success");
    } catch (err) {
      toast(getErrorMessage(err, "Save failed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const resetPlayground = () => {
    setSource(defaultTemplate);
    setPreviewHtml(createPreviewDocument(defaultTemplate));
    setPreviewStatus("Starter template restored");
    setSelectedId("");
    toast("Template reset.", "info");
  };

  const runPreview = () => {
    setRunning(true);
    setPreviewHtml(previewDoc);
    setTimeout(() => {
      setPreviewHtml(previewDoc);
      setRunning(false);
      setPreviewStatus("Preview refreshed just now");
      toast("Preview updated.", "success");
    }, 450);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(
        `<!-- index.html -->\n${source.html}\n\n/* style.css */\n${source.css}\n\n// script.js\n${source.javascript}`,
      );
      toast("Playground code copied.", "success");
    } catch {
      toast("Unable to copy code. Check your clipboard permissions.", "error");
    }
  };

  const handleEditorKeyDown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      savePlayground();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const input = event.currentTarget;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      setSource((previous) => ({
        ...previous,
        [activeTab]: `${previous[activeTab].slice(0, start)}  ${previous[activeTab].slice(end)}`,
      }));
      requestAnimationFrame(() => input.setSelectionRange(start + 2, start + 2));
    }
  };

  return (
    <div>
      <Crumb items={["Dashboard", "Editor", "Playground"]} />
      <PageHeader title="Code Playground" subtitle="Experiment with HTML, CSS, and JavaScript in a live workspace.">
        <button className="btn btn-outline" onClick={resetPlayground} type="button">
          <RefreshCw size={15} /> Reset
        </button>
        <button className="btn btn-outline" onClick={copyCode} type="button">
          <Copy size={15} /> Copy code
        </button>
        <button className="btn btn-primary" onClick={savePlayground} disabled={saving} type="button">
          <Save size={15} /> {saving ? "Saving..." : "Save"}
        </button>
        <button className="btn btn-primary" onClick={runPreview} disabled={running} type="button">
          <Play size={15} /> {running ? "Building…" : "Run"}
        </button>
      </PageHeader>

      {loading ? (
        <div className="card p-6 mt-6 text-sm text-(--muted)">Loading playgrounds…</div>
      ) : (
        <section className="card playground-workspace">
          <div className="playground-workspace-header">
            <label className="playground-field">
              <span>Playground name</span>
              <input
                value={source.title}
                onChange={(event) => setSource((previous) => ({ ...previous, title: event.target.value }))}
                maxLength={120}
                placeholder="Untitled playground"
              />
            </label>
            <label className="playground-field">
              <span>Saved playgrounds</span>
              <select
                value={selectedId}
                onChange={(event) => {
                  const nextId = event.target.value;
                  setSelectedId(nextId);
                  if (!nextId) {
                    setSource(defaultTemplate);
                    setPreviewHtml(createPreviewDocument(defaultTemplate));
                    setPreviewStatus("Starter preview loaded");
                  }
                }}
              >
                <option value="">New playground</option>
                {playgrounds.map((playground) => (
                  <option key={playground._id} value={playground._id}>{playground.title}</option>
                ))}
              </select>
            </label>
            <label className="playground-field playground-description-field">
              <span>Description</span>
              <input
                value={source.description}
                onChange={(event) => setSource((previous) => ({ ...previous, description: event.target.value }))}
                maxLength={500}
                placeholder="What are you experimenting with?"
              />
            </label>
          </div>
          <div className="playground-code-tabs" role="tablist" aria-label="Playground files">
            {Object.keys({ html: 1, css: 1, javascript: 1 }).map((key) => (
              <button key={key} className={`playground-code-tab${activeTab === key ? " active" : ""}`} onClick={() => setActiveTab(key)} type="button" role="tab" aria-selected={activeTab === key}>
                {key === "html" ? "index.html" : key === "css" ? "style.css" : "script.js"}
              </button>
            ))}
          </div>

          <div className="playground-grid">
            <textarea
              className="playground-editor"
              aria-label={`Edit ${activeTab === "html" ? "HTML" : activeTab === "css" ? "CSS" : "JavaScript"} source`}
              value={source[activeTab] || ""}
              onChange={(event) => setSource((prev) => ({ ...prev, [activeTab]: event.target.value }))}
              onKeyDown={handleEditorKeyDown}
              spellCheck={false}
            />

            <div className="playground-preview">
              <div className="browser-bar"><span className="browser-dots" aria-hidden="true"><i /><i /><i /></span><span>Preview</span></div>
              <iframe
                title={`Preview of ${source.title || "playground"}`}
                className="playground-iframe"
                sandbox="allow-scripts"
                srcDoc={previewHtml}
              />
            </div>
          </div>

          <div className="playground-console" role="status"><span className="playground-console-indicator" />{previewStatus}. Run to apply your latest edits. Preview scripts run in a sandbox.</div>
        </section>
      )}
    </div>
  );
}
