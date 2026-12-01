const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

async function parseJsonSafely(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function getErrorMessage(data) {
  if (!data) return "Something went wrong";

  if (typeof data.message === "string" && data.message && data.message !== "Validation failed") {
    return data.message;
  }

  if (Array.isArray(data.errors) && data.errors.length > 0) {
    return data.errors
      .map((item) => {
        const path = item?.path ? String(item.path) : "field";
        const message = item?.message ? String(item.message) : "Invalid value";
        return `${path}: ${message}`;
      })
      .join("; ");
  }

  if (typeof data.message === "string" && data.message) {
    return data.message;
  }

  return "Something went wrong";
}

async function request(path, options = {}, retryCount = 0) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    ...options
  });

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await parseJsonSafely(res) : null;

  if (res.status === 401 && retryCount === 0 && !path.startsWith("/api/auth")) {
    try {
      const refreshRes = await fetch(`${BASE}/api/auth/refresh-token`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" }
      });

      if (refreshRes.ok) {
        return request(path, options, 1);
      }
    } catch {
      // ignore and fall through to the normal error handling below
    }
  }

  if (!res.ok) {
    const message = getErrorMessage(data);
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  return data || {};
}

async function requestFormData(path, options = {}, retryCount = 0) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    ...options
  });

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await parseJsonSafely(res) : null;

  if (res.status === 401 && retryCount === 0 && !path.startsWith("/api/auth")) {
    try {
      const refreshRes = await fetch(`${BASE}/api/auth/refresh-token`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" }
      });

      if (refreshRes.ok) {
        return requestFormData(path, options, 1);
      }
    } catch {
      // ignore and fall through to the normal error handling below
    }
  }

  if (!res.ok) {
    const message = getErrorMessage(data);
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  return data || {};
}

function buildQueryString(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    search.set(key, String(value));
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

export const api = {
  contact: {
    send: (body) => request("/api/contact", { method: "POST", body: JSON.stringify(body) })
  },
  feedback: {
    submit: (body) => request("/api/feedback", { method: "POST", body: JSON.stringify(body) }),
    mine: () => request("/api/feedback/mine")
  },
  register: (body) => request("/api/auth/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body) => request("/api/auth/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
  me: () => request("/api/auth/me"),
  dashboard: {
    summary: () => request("/api/dashboard/summary")
  },
  teamChat: {
    list: (workspaceId, params = {}) => request(`/api/team-chat/${encodeURIComponent(workspaceId)}/messages${buildQueryString(params)}`),
    send: (workspaceId, content) => request(`/api/team-chat/${encodeURIComponent(workspaceId)}/messages`, { method: "POST", body: JSON.stringify({ content }) })
  },
  analytics: {
    summary: (params = {}) => request(`/api/analytics/summary${buildQueryString(params)}`),
    leaderboard: (params = {}) => request(`/api/analytics/leaderboard${buildQueryString(params)}`)
  },
  forgotPassword: (email) => request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (body) => request("/api/auth/reset-password", { method: "POST", body: JSON.stringify(body) }),
  verifyEmail: (token) => request("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) }),
  resendVerification: (email, invitationToken) => request("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({ email, ...(invitationToken ? { invitationToken } : {}) }) }),
  projects: {
    list: (params = {}) => {
      return request(`/api/projects${buildQueryString(params)}`);
    },
    get: (projectId) => request(`/api/projects/${projectId}`),
    activity: (projectId) => request(`/api/projects/${projectId}/activity`),
    members: {
      updateRole: (projectId, memberId, role) => request(`/api/projects/${projectId}/members/${memberId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
      remove: (projectId, memberId) => request(`/api/projects/${projectId}/members/${memberId}`, { method: "DELETE" })
    },
    create: (payload) => request("/api/projects", { method: "POST", body: JSON.stringify(payload) }),
    update: (projectId, payload) => request(`/api/projects/${projectId}`, { method: "PATCH", body: JSON.stringify(payload) }),
    archive: (projectId) => request(`/api/projects/${projectId}/archive`, { method: "POST" }),
    restore: (projectId) => request(`/api/projects/${projectId}/restore`, { method: "POST" }),
    delete: (projectId) => request(`/api/projects/${projectId}`, { method: "DELETE" }),
    tasks: (projectId) => {
      // Try direct lookup by key (slug-like)
      if (mockTasks.projectTasks && mockTasks.projectTasks[projectId]) return withDelay(mockTasks.projectTasks[projectId], 300);
      // Try resolving from mockProjects by _id or slug
      const proj = mockProjects.find((p) => p._id === projectId || p.slug === projectId);
      if (proj && mockTasks.projectTasks && mockTasks.projectTasks[proj.slug]) return withDelay(mockTasks.projectTasks[proj.slug], 300);
      // Fallbacks
      return withDelay((mockTasks.projectTasks && (mockTasks.projectTasks.mediqueue || mockTasks.projectTasks["devflow-ai"])) || [], 300);
    },
    analytics: (projectId) => {
      if (mockAnalytics.projectAnalytics && mockAnalytics.projectAnalytics[projectId]) return withDelay(mockAnalytics.projectAnalytics[projectId], 400);
      const proj = mockProjects.find((p) => p._id === projectId || p.slug === projectId);
      if (proj && mockAnalytics.projectAnalytics && mockAnalytics.projectAnalytics[proj.slug]) return withDelay(mockAnalytics.projectAnalytics[proj.slug], 400);
      return withDelay(null, 400);
    }
  },
  tasks: {
    list: (params = {}) => request(`/api/tasks${buildQueryString(params)}`),
    get: (taskId) => request(`/api/tasks/${taskId}`),
    create: (payload) => request("/api/tasks", { method: "POST", body: JSON.stringify(payload) }),
    update: (taskId, payload) => request(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(payload) }),
    delete: (taskId) => request(`/api/tasks/${taskId}`, { method: "DELETE" }),
    comments: {
      list: (taskId) => request(`/api/tasks/${taskId}/comments`),
      create: (taskId, payload) => request(`/api/tasks/${taskId}/comments`, { method: "POST", body: JSON.stringify(payload) })
    },
    activity: (taskId) => request(`/api/tasks/${taskId}/activity`),
    activityWorkspace: (workspaceId) => request(`/api/tasks/workspace/${workspaceId}/activity`),
    members: {
      workspace: (workspaceId) => request(`/api/tasks/workspace/${workspaceId}/members`),
      updateWorkspaceRole: (workspaceId, memberId, role) => request(`/api/tasks/workspace/${workspaceId}/members/${memberId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
      project: (projectId) => request(`/api/tasks/project/${projectId}/members`)
    }
  },
  notifications: {
    list: () => request("/api/notifications"),
    markRead: (notificationId) => request(`/api/notifications/${notificationId}/read`, { method: "PATCH" }),
    markUnread: (notificationId) => request(`/api/notifications/${notificationId}/unread`, { method: "PATCH" }),
    markAllRead: () => request("/api/notifications/read-all", { method: "PATCH" }),
    delete: (notificationId) => request(`/api/notifications/${notificationId}`, { method: "DELETE" })
  },
  invitations: {
    createWorkspace: (workspaceId, payload) => request(`/api/invitations/workspaces/${workspaceId}`, { method: "POST", body: JSON.stringify(payload) }),
    listWorkspace: (workspaceId) => request(`/api/invitations/workspaces/${workspaceId}`),
    createProject: (projectId, payload) => request(`/api/invitations/projects/${projectId}`, { method: "POST", body: JSON.stringify(payload) }),
    listProject: (projectId) => request(`/api/invitations/projects/${projectId}`),
    revoke: (invitationId) => request(`/api/invitations/${invitationId}`, { method: "DELETE" }),
    details: (token) => request("/api/invitations/details", { method: "POST", body: JSON.stringify({ token }) }),
    accept: (token) => request("/api/invitations/accept", { method: "POST", body: JSON.stringify({ token }) }),
    decline: (token) => request("/api/invitations/decline", { method: "POST", body: JSON.stringify({ token }) })
  },
  github: {
    status: () => request("/api/github/status"),
    connectUrl: () => `${BASE}/api/github/connect`,
    disconnect: () => request("/api/github/connection", { method: "DELETE" }),
    repositories: (params = {}, options = {}) => request(`/api/github/repositories${buildQueryString(params)}`, options),
    repositoryById: (repositoryId, options = {}) => request(`/api/github/repositories/by-id/${encodeURIComponent(repositoryId)}`, options),
    sync: () => request("/api/github/sync", { method: "POST" }),
    resource: (owner, repo, resource, params = {}, options = {}) => request(`/api/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${resource}${buildQueryString(params)}`, options)
  },
  ai: {
    tools: {
      generateCode: (body, options = {}) => request("/api/ai/tools/code-generator", { method: "POST", body: JSON.stringify(body), ...options }),
      reviewCode: (body, options = {}) => request("/api/ai/tools/code-review", { method: "POST", body: JSON.stringify(body), ...options }),
      documentation: (body, options = {}) => request("/api/ai/tools/documentation", { method: "POST", body: JSON.stringify(body), ...options }),
      fixBug: (body, options = {}) => request("/api/ai/tools/bug-fixer", { method: "POST", body: JSON.stringify(body), ...options }),
      backendBlueprint: (body, options = {}) => request("/api/ai/tools/backend-generator", { method: "POST", body: JSON.stringify(body), ...options }),
      generateSQL: (body, options = {}) => request("/api/ai/tools/sql-generator", { method: "POST", body: JSON.stringify(body), ...options })
    },
    models: (options = {}) => request("/api/ai/models", options),
    conversations: (search = "", options = {}) => request(`/api/ai/conversations${buildQueryString({ search })}`, options),
    createConversation: (payload = {}, options = {}) => request("/api/ai/conversations", { method: "POST", body: JSON.stringify(payload), ...options }),
    conversation: (id, options = {}) => request(`/api/ai/conversations/${encodeURIComponent(id)}`, options),
    updateConversation: (id, payload, options = {}) => request(`/api/ai/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload), ...options }),
    deleteConversation: (id, options = {}) => request(`/api/ai/conversations/${encodeURIComponent(id)}`, { method: "DELETE", ...options }),
    messages: (id, params = {}, options = {}) => request(`/api/ai/conversations/${encodeURIComponent(id)}/messages${buildQueryString(params)}`, options),
    sendMessage: (payload, options = {}) => request("/api/ai/chat", { method: "POST", body: JSON.stringify(payload), ...options }),
    regenerate: (conversationId, messageId, payload, options = {}) => request(`/api/ai/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/regenerate`, { method: "POST", body: JSON.stringify(payload), ...options }),
    history: {
      list: (params = {}, options = {}) => request(`/api/ai/history${buildQueryString(params)}`, options),
      get: (id, options = {}) => request(`/api/ai/history/${encodeURIComponent(id)}`, options),
      delete: (id, options = {}) => request(`/api/ai/history/${encodeURIComponent(id)}`, { method: "DELETE", ...options })
    },
    usage: {
      summary: (params = {}, options = {}) => request(`/api/ai/usage/summary${buildQueryString(params)}`, options),
      timeseries: (params = {}, options = {}) => request(`/api/ai/usage/timeseries${buildQueryString(params)}`, options),
      byTool: (params = {}, options = {}) => request(`/api/ai/usage/by-tool${buildQueryString(params)}`, options),
      byModel: (params = {}, options = {}) => request(`/api/ai/usage/by-model${buildQueryString(params)}`, options),
      byProject: (params = {}, options = {}) => request(`/api/ai/usage/by-project${buildQueryString(params)}`, options)
    }
  },
  files: {
    listWorkspace: (params = {}) => request(`/api/files/workspace${buildQueryString(params)}`),
    listProject: (projectId, params = {}) => request(`/api/files/projects/${projectId}/files${buildQueryString(params)}`),
    getProject: (projectId, fileId) => request(`/api/files/projects/${projectId}/files/${fileId}`),
    uploadProject: (projectId, formData) => requestFormData(`/api/files/projects/${projectId}/files/upload`, { method: "POST", body: formData }),
    downloadProject: (projectId, fileId) => request(`/api/files/projects/${projectId}/files/${fileId}/download`),
    contentUrl: (projectId, fileId, disposition = "attachment") => `${BASE}/api/files/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/download?disposition=${encodeURIComponent(disposition)}`,
    renameProject: (projectId, fileId, payload) => request(`/api/files/projects/${projectId}/files/${fileId}`, { method: "PATCH", body: JSON.stringify(payload) }),
    deleteProject: (projectId, fileId) => request(`/api/files/projects/${projectId}/files/${fileId}`, { method: "DELETE" }),
    docs: {
      list: (projectId, params = {}) => request(`/api/files/projects/${projectId}/docs${buildQueryString(params)}`),
      get: (projectId, documentId) => request(`/api/files/projects/${projectId}/docs/${documentId}`),
      create: (projectId, payload) => request(`/api/files/projects/${projectId}/docs`, { method: "POST", body: JSON.stringify(payload) }),
      update: (projectId, documentId, payload) => request(`/api/files/projects/${projectId}/docs/${documentId}`, { method: "PATCH", body: JSON.stringify(payload) }),
      delete: (projectId, documentId) => request(`/api/files/projects/${projectId}/docs/${documentId}`, { method: "DELETE" })
    }
  },
  editor: {
    files: {
      list: (params = {}) => request(`/api/editor/files${buildQueryString(params)}`),
      get: (fileId) => request(`/api/editor/files/${encodeURIComponent(fileId)}`),
      create: (payload) => request("/api/editor/files", { method: "POST", body: JSON.stringify(payload) }),
      update: (fileId, payload) => request(`/api/editor/files/${encodeURIComponent(fileId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
      delete: (fileId) => request(`/api/editor/files/${encodeURIComponent(fileId)}`, { method: "DELETE" })
    }
  },
  snippets: {
    list: (params = {}) => request(`/api/snippets${buildQueryString(params)}`),
    stats: () => request("/api/snippets/stats"),
    get: (snippetId) => request(`/api/snippets/${encodeURIComponent(snippetId)}`),
    create: (payload) => request("/api/snippets", { method: "POST", body: JSON.stringify(payload) }),
    update: (snippetId, payload) => request(`/api/snippets/${encodeURIComponent(snippetId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
    delete: (snippetId) => request(`/api/snippets/${encodeURIComponent(snippetId)}`, { method: "DELETE" }),
    favorite: (snippetId, isFavorite) => request(`/api/snippets/${encodeURIComponent(snippetId)}/favorite`, { method: "PATCH", body: JSON.stringify({ isFavorite }) })
  },
  playgrounds: {
    list: (params = {}) => request(`/api/playgrounds${buildQueryString(params)}`),
    get: (playgroundId) => request(`/api/playgrounds/${encodeURIComponent(playgroundId)}`),
    create: (payload) => request("/api/playgrounds", { method: "POST", body: JSON.stringify(payload) }),
    update: (playgroundId, payload) => request(`/api/playgrounds/${encodeURIComponent(playgroundId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
    delete: (playgroundId) => request(`/api/playgrounds/${encodeURIComponent(playgroundId)}`, { method: "DELETE" })
  },
  workflows: {
    list: (params = {}) => request(`/api/workflows${buildQueryString(params)}`),
    get: (workflowId) => request(`/api/workflows/${encodeURIComponent(workflowId)}`),
    create: (payload) => request("/api/workflows", { method: "POST", body: JSON.stringify(payload) }),
    update: (workflowId, payload) => request(`/api/workflows/${encodeURIComponent(workflowId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
    delete: (workflowId) => request(`/api/workflows/${encodeURIComponent(workflowId)}`, { method: "DELETE" }),
    setStatus: (workflowId, status) => request(`/api/workflows/${encodeURIComponent(workflowId)}/status`, { method: "POST", body: JSON.stringify({ status }) }),
    run: (workflowId, payload = {}) => request(`/api/workflows/${encodeURIComponent(workflowId)}/run`, { method: "POST", body: JSON.stringify(payload) }),
    runs: {
      list: (workflowId, params = {}) => request(`/api/workflows/${encodeURIComponent(workflowId)}/runs${buildQueryString(params)}`),
      get: (workflowId, runId) => request(`/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`),
      retry: (workflowId, runId) => request(`/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/retry`, { method: "POST" })
    }
  },
  deployments: {
    list: (params = {}) => request(`/api/deployments${buildQueryString(params)}`),
    get: (deploymentId, options = {}) => request(`/api/deployments/${encodeURIComponent(deploymentId)}${buildQueryString(options)}`, {}),
    stats: (options = {}) => request("/api/deployments/stats", options),
    create: (payload, options = {}) => request("/api/deployments", { method: "POST", body: JSON.stringify(payload), ...options }),
    redeploy: (deploymentId, options = {}) => request(`/api/deployments/${encodeURIComponent(deploymentId)}/redeploy`, { method: "POST", ...options }),
    rollback: (deploymentId, payload = {}, options = {}) => request(`/api/deployments/${encodeURIComponent(deploymentId)}/rollback`, { method: "POST", body: JSON.stringify(payload), ...options }),
    cancel: (deploymentId, options = {}) => request(`/api/deployments/${encodeURIComponent(deploymentId)}/cancel`, { method: "POST", ...options }),
    logs: (deploymentId, params = {}, options = {}) => request(`/api/deployments/${encodeURIComponent(deploymentId)}/logs${buildQueryString(params)}`, options)
  },
  domains: {
    list: (params = {}) => request(`/api/domains${buildQueryString(params)}`),
    get: (domainId, options = {}) => request(`/api/domains/${encodeURIComponent(domainId)}`, options),
    create: (payload, options = {}) => request("/api/domains", { method: "POST", body: JSON.stringify(payload), ...options }),
    verify: (domainId, options = {}) => request(`/api/domains/${encodeURIComponent(domainId)}/verify`, { method: "POST", ...options }),
    delete: (domainId, options = {}) => request(`/api/domains/${encodeURIComponent(domainId)}`, { method: "DELETE", ...options })
  },
  apiKeys: {
    list: (params = {}) => request(`/api/api-keys${buildQueryString(params)}`),
    get: (keyId) => request(`/api/api-keys/${encodeURIComponent(keyId)}`),
    create: (payload) => request("/api/api-keys", { method: "POST", body: JSON.stringify(payload) }),
    update: (keyId, payload) => request(`/api/api-keys/${encodeURIComponent(keyId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
    revoke: (keyId) => request(`/api/api-keys/${encodeURIComponent(keyId)}`, { method: "DELETE" }),
    usage: (keyId) => request(`/api/api-keys/${encodeURIComponent(keyId)}/usage`)
  },
  integrations: {
    catalog: () => request("/api/integrations/catalog"),
    list: (params = {}) => request(`/api/integrations${buildQueryString(params)}`),
    get: (provider) => request(`/api/integrations/${encodeURIComponent(provider)}`),
    connect: (provider, payload) => request(`/api/integrations/${encodeURIComponent(provider)}/connect`, { method: "POST", body: JSON.stringify(payload) }),
    updateSettings: (provider, payload) => request(`/api/integrations/${encodeURIComponent(provider)}/settings`, { method: "PATCH", body: JSON.stringify(payload) }),
    disconnect: (provider) => request(`/api/integrations/${encodeURIComponent(provider)}`, { method: "DELETE" })
  },
  billing: {
    getPlans: () => request("/api/billing/plans"),
    getSubscription: (workspaceId) => request(`/api/billing/${encodeURIComponent(workspaceId)}/subscription`),
    createCheckout: (workspaceId, payload) => request(`/api/billing/${encodeURIComponent(workspaceId)}/checkout`, { method: "POST", body: JSON.stringify(payload) }),
    verifyPayment: (workspaceId, payload) => request(`/api/billing/${encodeURIComponent(workspaceId)}/verify-payment`, { method: "POST", body: JSON.stringify(payload) }),
    changePlan: (workspaceId, payload) => request(`/api/billing/${encodeURIComponent(workspaceId)}/change-plan`, { method: "POST", body: JSON.stringify(payload) }),
    cancelSubscription: (workspaceId, payload = {}) => request(`/api/billing/${encodeURIComponent(workspaceId)}/cancel`, { method: "POST", body: JSON.stringify(payload) }),
    resumeSubscription: (workspaceId) => request(`/api/billing/${encodeURIComponent(workspaceId)}/resume`, { method: "POST" }),
    getUsage: (workspaceId) => request(`/api/billing/${encodeURIComponent(workspaceId)}/usage`),
    getInvoices: (workspaceId, params = {}) => request(`/api/billing/${encodeURIComponent(workspaceId)}/invoices${buildQueryString(params)}`),
    getInvoice: (workspaceId, invoiceId) => request(`/api/billing/${encodeURIComponent(workspaceId)}/invoices/${encodeURIComponent(invoiceId)}`)
  },
  admin: {
    overview: () => request("/api/admin/overview"),
    users: (params = {}) => request(`/api/admin/users${buildQueryString(params)}`),
    userDetail: (userId) => request(`/api/admin/users/${encodeURIComponent(userId)}`),
    suspendUser: (userId) => request(`/api/admin/users/${encodeURIComponent(userId)}/suspend`, { method: "POST" }),
    activateUser: (userId) => request(`/api/admin/users/${encodeURIComponent(userId)}/activate`, { method: "POST" }),
    aiUsage: (params = {}) => request(`/api/admin/ai-usage${buildQueryString(params)}`),
    subscriptions: (params = {}) => request(`/api/admin/subscriptions${buildQueryString(params)}`),
    reports: (params = {}) => request(`/api/admin/reports${buildQueryString(params)}`),
    auditLogs: (params = {}) => request(`/api/admin/audit-logs${buildQueryString(params)}`)
  }
};
