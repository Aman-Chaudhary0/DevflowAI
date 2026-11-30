"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageSquare, Send, Users } from "lucide-react";
import { Avatar, EmptyState, PageHeader, toast } from "@/components/dashboard-ui";
import { Crumb } from "@/components/workspace-primitives";
import { api } from "@/lib/api";
import { connectRealtime } from "@/lib/realtime";

export default function TeamChatPage() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Team chat");
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);
  const workspaceIdRef = useRef("");
  const workspaceNameRef = useRef("Team chat");

  const loadMessages = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      let selectedId = workspaceIdRef.current;
      let selectedName = workspaceNameRef.current;
      if (!selectedId) {
        const response = await api.projects.list({ page: 1, limit: 100 });
        const projects = response?.data?.projects || response?.projects || [];
        const workspace = projects[0]?.workspace;
        selectedId = String(workspace?._id || workspace || "");
        selectedName = workspace?.name || "Team chat";
      }
      if (!selectedId) throw new Error("Create or join a workspace project before starting team chat.");
      const response = await api.teamChat.list(selectedId, { limit: 100 });
      workspaceIdRef.current = selectedId;
      workspaceNameRef.current = selectedName;
      setWorkspaceId(selectedId);
      setWorkspaceName(selectedName);
      setMessages(response?.data?.messages || []);
    } catch (err) {
      setError(err.message || "Unable to load team chat");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadMessages(); }, [loadMessages]);

  useEffect(() => {
    const socket = connectRealtime();
    const handleMessage = (event) => {
      if (String(event?.workspaceId || "") !== String(workspaceId)) return;
      const message = event?.message;
      if (!message?._id) return;
      setMessages((current) => current.some((item) => String(item._id) === String(message._id)) ? current : [...current, message]);
    };
    socket.on("team.message", handleMessage);
    return () => socket.off("team.message", handleMessage);
  }, [workspaceId]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function sendMessage(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !workspaceId || sending) return;
    setSending(true);
    try {
      const response = await api.teamChat.send(workspaceId, content);
      const message = response?.data?.message;
      if (message?._id) setMessages((current) => current.some((item) => String(item._id) === String(message._id)) ? current : [...current, message]);
      setDraft("");
    } catch (err) {
      toast(err.message || "Unable to send message", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="team-chat-page">
      <Crumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Team", href: "/dashboard/team" }, { label: "Chat" }]} />
      <PageHeader title={workspaceName} subtitle="Workspace-wide team chat">
        <Link className="btn btn-outline" href="/dashboard/team"><ArrowLeft size={15} /> Team overview</Link>
      </PageHeader>
      {error ? <EmptyState icon={MessageSquare} title="Team chat unavailable" description={error} action="Retry" onAction={() => loadMessages()} /> : (
        <section className="stat-card team-chat-panel" aria-label="Team chat">
          <header className="team-chat-header"><div><MessageSquare size={17} /><strong>Team Chat</strong><span className="muted">Messages are visible to workspace members.</span></div><Link href="/dashboard/team/members"><Users size={15} /> Members</Link></header>
          <div className="team-chat-messages" aria-live="polite">
            {loading ? <p className="muted">Loading messages…</p> : messages.length ? messages.map((message) => (
              <article className="team-chat-message" key={message._id}>
                <Avatar name={message.sender?.name || "Team member"} size={34} />
                <div className="team-chat-message-body"><div><strong>{message.sender?.name || "Team member"}</strong><time>{new Date(message.createdAt).toLocaleString()}</time></div><p>{message.content}</p></div>
              </article>
            )) : <div className="team-chat-empty"><MessageSquare size={24} /><strong>No messages yet</strong><span>Start the conversation with your workspace team.</span></div>}
            <div ref={bottomRef} />
          </div>
          <form className="team-chat-composer" onSubmit={sendMessage}>
            <textarea aria-label="Message your team" placeholder="Write a message to your team…" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={2} disabled={!workspaceId || loading} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
            <button className="btn btn-primary" type="submit" disabled={sending || !draft.trim() || !workspaceId}><Send size={15} /> {sending ? "Sending…" : "Send"}</button>
          </form>
          <p className="team-chat-hint">Press Enter to send · Shift+Enter for a new line</p>
        </section>
      )}
    </div>
  );
}
