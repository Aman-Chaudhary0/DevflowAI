"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MessageSquare, Sparkles } from "lucide-react";
import { AIMessage, UserMessage, TypingIndicator, ChatInput, ChatHistory, ModelSelector, ExportMenu } from "@/components/ai-ui";
import { api } from "@/lib/api";
import { toast } from "@/components/dashboard-ui";

const folders = [];
const formatMessage = (message) => ({ ...message, id: message._id, type: message.role === "assistant" ? "ai" : "user" });

export default function AIChatPage() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelOptions, setModelOptions] = useState([]);
  const [modelAvailabilityMessage, setModelAvailabilityMessage] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [messages, setMessages] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState("");
  const messagesEndRef = useRef(null);
  const activeRef = useRef(null);
  const requestRef = useRef(null);
  const pendingNewRef = useRef(false);
  const retryRef = useRef(null);

  const handleAttachFiles = async (files) => {
    const allowedExtensions = new Set(["txt", "md", "markdown", "json", "csv", "tsv", "js", "jsx", "ts", "tsx", "html", "css", "scss", "py", "java", "go", "rs", "sql", "yml", "yaml", "xml", "sh", "env", "log"]);
    const accepted = [];
    for (const file of files) {
      if (attachments.length + accepted.length >= 5) {
        toast("A message can include up to 5 files", "warning");
        break;
      }
      const extension = file.name.split(".").pop()?.toLowerCase();
      if (!allowedExtensions.has(extension)) {
        toast(`${file.name}: choose a text, data, or source code file`, "warning");
        continue;
      }
      if (file.size > 512 * 1024) {
        toast(`${file.name}: files must be 512 KB or smaller`, "warning");
        continue;
      }
      try {
        const content = await file.text();
        if (content.includes("\0")) {
          toast(`${file.name}: this file is not readable as text`, "warning");
          continue;
        }
        accepted.push({ id: crypto.randomUUID(), name: file.name, content });
      } catch {
        toast(`Could not read ${file.name}`, "error");
      }
    }
    if (accepted.length) setAttachments((current) => [...current, ...accepted].slice(0, 5));
  };

  const loadConversations = useCallback(async (search = "") => {
    const result = await api.ai.conversations(search);
    setConversations(result.data?.conversations || []);
    return result.data?.conversations || [];
  }, []);

  useEffect(() => {
    let current = true;
    Promise.all([api.ai.models(), loadConversations()]).then(async ([models, list]) => {
      if (!current) return;
      const available = models.data?.models || [];
      setModelAvailabilityMessage(models.data?.availabilityMessage || "");
      setModelOptions(available.map((model) => ({ id: model.id, name: model.name, description: `${model.provider} · configured`, icon: model.name.slice(0, 2).toUpperCase() })));
      const model = available[0]?.id || "";
      setSelectedModel(model);
      const requestedId = new URLSearchParams(window.location.search).get("conversation");
      setLoadingHistory(false);
      const prompt = new URLSearchParams(window.location.search).get("prompt");
      if (prompt && model) {
        const created = await api.ai.createConversation({ model });
        const conversation = created.data.conversation;
        setConversations((previous) => [conversation, ...previous]);
        activeRef.current = conversation._id;
        setActiveConversation(conversation._id);
        window.history.replaceState(null, "", `/dashboard/ai/chat?conversation=${encodeURIComponent(conversation._id)}`);
      } else if (requestedId) {
        const requested = list.find((conversation) => conversation._id === requestedId);
        if (requested?.model) setSelectedModel(requested.model);
        selectConversation(requestedId);
      }
      else if (list[0]) { if (list[0].model) setSelectedModel(list[0].model); selectConversation(list[0]._id); }
      else setLoadingHistory(false);
    }).catch((loadError) => { if (current) { setError(loadError.message); setLoadingHistory(false); } });
    return () => { current = false; };
    // conversations are populated by loadConversations above; this runs only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadConversations]);

  useEffect(() => {
    const prompt = new URLSearchParams(window.location.search).get("prompt");
    if (prompt) setInputValue(prompt);
  }, []);

  const selectConversation = useCallback(async (id) => {
    requestRef.current?.abort();
    requestRef.current = null;
    setIsGenerating(false);
    activeRef.current = id;
    setActiveConversation(id);
    setMessages([]);
    setLoadingMessages(true);
    setError("");
    try {
      const result = await api.ai.messages(id, { limit: 100 });
      if (activeRef.current !== id) return;
      setMessages((result.data?.messages || []).map(formatMessage));
      const conversation = conversations.find((item) => item._id === id);
      if (conversation?.model) setSelectedModel(conversation.model);
      window.history.replaceState(null, "", `/dashboard/ai/chat?conversation=${encodeURIComponent(id)}`);
    } catch (loadError) {
      if (activeRef.current === id) setError(loadError.message);
    } finally { if (activeRef.current === id) setLoadingMessages(false); }
  }, [conversations]);

  const handleSelectConversation = (id) => {
    selectConversation(id);
    if (window.matchMedia("(max-width: 760px)").matches) setSidebarCollapsed(true);
  };

  // Refresh history after searches without substituting fixture data on failure.
  useEffect(() => {
    if (!activeRef.current && !loadingHistory) return;
    const timer = setTimeout(() => {
      loadConversations(searchQuery).catch((loadError) => setError(loadError.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, loadConversations, loadingHistory]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const handleNewChat = async () => {
    if (pendingNewRef.current || (activeConversation && messages.length === 0)) return;
    if (!selectedModel) { setError("No AI model is configured. Configure the backend AI provider to start a chat."); return; }
    pendingNewRef.current = true;
    requestRef.current?.abort();
    requestRef.current = null;
    setIsGenerating(false);
    setError("");
    try {
      const result = await api.ai.createConversation({ model: selectedModel });
      const conversation = result.data.conversation;
      setConversations((previous) => [conversation, ...previous]);
      activeRef.current = conversation._id;
      setActiveConversation(conversation._id);
      setMessages([]);
      setInputValue("");
      setLoadingHistory(false);
      if (window.matchMedia("(max-width: 760px)").matches) setSidebarCollapsed(true);
      window.history.replaceState(null, "", `/dashboard/ai/chat?conversation=${encodeURIComponent(conversation._id)}`);
    } catch (createError) { setError(createError.message); }
    finally { pendingNewRef.current = false; }
  };

  const handleSendMessage = async (content, existingRequestId) => {
    if ((!content.trim() && !attachments.length) || isGenerating) return;
    const userPrompt = content.trim() || "Please review the attached file(s).";
    let attachmentBudget = 14000;
    const attachmentContext = attachments.map((file) => {
      const excerpt = file.content.slice(0, attachmentBudget);
      attachmentBudget -= excerpt.length;
      return `Attached file: ${file.name}\n\n${excerpt}${excerpt.length < file.content.length ? "\n[File excerpt truncated to fit the chat context.]" : ""}`;
    }).join("\n\n---\n\n");
    const requestContent = attachmentContext ? `${userPrompt}\n\n--- Attached file context ---\n${attachmentContext}`.slice(0, 20000) : userPrompt;
    const conversationId = activeConversation;
    if (!selectedModel) { setInputValue(content); setError("No AI model is configured. Configure the backend AI provider to start a chat."); return; }
    if (!conversationId) {
      setInputValue(content);
      setError("Start a new chat before sending a message.");
      return;
    }
    const requestId = existingRequestId || (retryRef.current?.content === requestContent ? retryRef.current.requestId : crypto.randomUUID());
    const tempId = `pending-${requestId}`;
    setError("");
    setInputValue("");
    setMessages((previous) => [...previous, { id: tempId, type: "user", content: requestContent, pending: true }]);
    setIsGenerating(true);
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const result = await api.ai.sendMessage({ conversationId, content: requestContent, model: selectedModel, requestId }, { signal: controller.signal });
      if (activeRef.current !== conversationId) return;
      const { userMessage, assistant, conversation } = result.data;
      retryRef.current = null;
      setAttachments([]);
      setMessages((previous) => [...previous.filter((message) => message.id !== tempId), formatMessage(userMessage), formatMessage(assistant)]);
      setConversations((previous) => [conversation, ...previous.filter((item) => item._id !== conversation._id)]);
    } catch (sendError) {
      if (sendError.name !== "AbortError" && activeRef.current === conversationId) {
        setMessages((previous) => previous.filter((message) => message.id !== tempId));
        setInputValue(userPrompt);
        retryRef.current = { content: requestContent, requestId };
        setError(sendError.message);
      } else if (sendError.name === "AbortError" && activeRef.current === conversationId) {
        setMessages((previous) => previous.filter((message) => message.id !== tempId));
        api.ai.messages(conversationId, { limit: 100 }).then((result) => {
          if (activeRef.current === conversationId) setMessages((result.data?.messages || []).map(formatMessage));
        }).catch(() => {});
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  const handleRegenerate = async (messageId) => {
    if (!activeConversation || isGenerating || !selectedModel) return;
    const conversationId = activeConversation;
    const controller = new AbortController();
    requestRef.current = controller;
    setIsGenerating(true);
    setError("");
    try {
      const result = await api.ai.regenerate(conversationId, messageId, { model: selectedModel }, { signal: controller.signal });
      if (activeRef.current !== conversationId) return;
      const { assistant } = result.data;
      setMessages((previous) => previous.map((message) => message.id === messageId ? formatMessage(assistant) : message));
    } catch (regenerateError) { if (regenerateError.name !== "AbortError") setError(regenerateError.message); }
    finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  const handleCopy = async (content) => {
    try { await navigator.clipboard.writeText(content); toast("Copied to clipboard", "success"); }
    catch { toast("Could not copy this message", "error"); }
  };

  const handleLike = () => toast("Thanks for your feedback!", "success");
  const handleDislike = () => toast("Feedback is not saved yet", "info");

  const handleExport = (format) => {
    const conversation = conversations.find((item) => item._id === activeConversation);
    const title = conversation?.title || "conversation";
    if (!messages.length) { toast("There are no messages to export yet", "info"); return; }
    if (format === "pdf") {
      const printWindow = window.open("", "_blank", "width=900,height=700");
      if (!printWindow) { toast("Allow pop-ups for this site to export the PDF", "warning"); return; }
      const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
      const transcript = messages.map((message) => `<article><h2>${message.type === "user" ? "You" : "Assistant"}</h2><div>${escapeHtml(message.content || "")}</div></article>`).join("");
      printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:14px/1.6 Inter,Arial,sans-serif;color:#202124;max-width:760px;margin:40px auto;padding:0 24px}h1{font-size:24px;border-bottom:1px solid #ddd;padding-bottom:14px;margin-bottom:24px}article{break-inside:avoid;margin:0 0 22px}h2{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#666;margin:0 0 6px}article div{white-space:pre-wrap;overflow-wrap:anywhere} @page{margin:18mm} @media print{body{margin:0;max-width:none}}</style></head><body><h1>${escapeHtml(title)}</h1>${transcript}<script>window.addEventListener('load',()=>{window.focus();window.print()})<\/script></body></html>`);
      printWindow.document.close();
      toast("In the print window, choose Save as PDF", "info");
      return;
    }
    const body = messages.map((message) => `${message.type === "user" ? "User" : "Assistant"}: ${message.content}`).join("\n\n");
    const markdown = messages.map((message) => `### ${message.type === "user" ? "User" : "Assistant"}\n\n${message.content}`).join("\n\n");
    const content = format === "txt" ? body : `# ${title}\n\n${markdown}`;
    const blob = new Blob([content], { type: format === "txt" ? "text/plain;charset=utf-8" : "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "conversation"}.${format === "txt" ? "txt" : "md"}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const active = conversations.find((item) => item._id === activeConversation);
  const suggestions = ["Explain this code", "Help me debug an issue", "Suggest an implementation"];

  return <div className="ai-chat-workspace" style={{ display: "flex", height: "calc(100vh - 64px - 56px)", margin: "-28px", overflow: "hidden", position: "relative", isolation: "isolate" }}>
    {!sidebarCollapsed && <div className="ai-chat-history-column" style={{ flex: "0 0 260px", width: 260, minWidth: 260, height: "100%", position: "relative", zIndex: 2, overflow: "hidden", pointerEvents: "auto" }}><ChatHistory conversations={conversations.map((item) => ({ ...item, id: item._id, updatedAt: item.updatedAt }))} folders={folders} activeId={activeConversation} onSelect={handleSelectConversation} onNew={handleNewChat} search={searchQuery} onSearch={setSearchQuery} collapsed={sidebarCollapsed} /></div>}
    <div className="ai-chat-main-column" style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, position: "relative", zIndex: 0, borderLeft: sidebarCollapsed ? "none" : "1px solid var(--border)" }}>
      <div className="ai-chat-topbar" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 20px", borderBottom: "1px solid var(--border)", background: "var(--card)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button className="ai-chat-icon-button" onClick={() => setSidebarCollapsed(!sidebarCollapsed)} type="button" aria-label="Toggle chat history" style={{ width: 32, height: 32, borderRadius: 8, background: "var(--surface)", border: "none", cursor: "pointer", display: "grid", placeItems: "center", color: "var(--muted)" }}>{sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
          <ModelSelector value={selectedModel} onChange={setSelectedModel} options={modelOptions} />
          <div className="ai-chat-title-chip"><MessageSquare size={14} color="var(--muted)" /><span>{active?.title || "New Chat"}</span></div>
        </div>
        <div className="ai-chat-toolbar-actions" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ExportMenu onExport={handleExport} />
        </div>
      </div>
      <div className="ai-chat-message-scroll" style={{ flex: 1, overflowY: "auto", padding: 20, display: "flex", flexDirection: "column" }}>
        {(loadingHistory || loadingMessages) && <div role="status" style={{ color: "var(--muted)", padding: 16 }}>Loading conversations…</div>}
        {!loadingHistory && !modelOptions.length && <div role="alert" style={{ margin: "8px 0", padding: 12, borderRadius: 10, background: "color-mix(in srgb, var(--warning) 12%, transparent)", color: "var(--warning)" }}>{modelAvailabilityMessage || "No AI model is configured. Set up the backend AI provider to enable chat."}</div>}
        {!loadingHistory && !loadingMessages && !error && !messages.length && <div className="ai-chat-empty-state"><div className="ai-chat-empty-icon"><Sparkles size={22} /></div><h2>{activeConversation ? "What are you working on?" : "Start a conversation"}</h2><p>{activeConversation ? "Ask a question, share code, or describe the problem you want to solve." : "Create a chat and work through your next development task."}</p><div className="ai-chat-empty-prompts">{suggestions.map((suggestion) => <button key={suggestion} onClick={() => setInputValue(suggestion)} type="button">{suggestion}<ChevronRight size={14} /></button>)}</div></div>}
        {error && <div role="alert" style={{ margin: "8px 0", padding: 12, borderRadius: 10, background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}>{error}<button onClick={() => activeConversation ? selectConversation(activeConversation) : loadConversations().then(() => setError(""))} type="button" style={{ marginLeft: 8, textDecoration: "underline", background: "none", border: 0, color: "inherit", cursor: "pointer" }}>Retry</button></div>}
        {messages.map((message) => <div key={message.id}>{message.type === "user" ? <UserMessage message={message} /> : <AIMessage message={message} onCopy={handleCopy} onRegenerate={handleRegenerate} onLike={handleLike} onDislike={handleDislike} />}</div>)}
        {isGenerating && <TypingIndicator />}
        <div ref={messagesEndRef} />
      </div>
      <div className="ai-chat-composer-shell" style={{ padding: "16px 20px", borderTop: "1px solid var(--border)", background: "var(--card)" }}>
        <ChatInput value={inputValue} onChange={setInputValue} onSend={handleSendMessage} onAttach={handleAttachFiles} attachments={attachments} onRemoveAttachment={(id) => setAttachments((current) => current.filter((file) => file.id !== id))} isGenerating={isGenerating} onStop={() => requestRef.current?.abort()} placeholder="Ask AI anything about your code..." suggestions={suggestions} />
        <div style={{ textAlign: "center", marginTop: 8, fontSize: 11, color: "var(--soft)" }}>AI can make mistakes. Review generated code carefully.</div>
      </div>
    </div>
  </div>;
}
