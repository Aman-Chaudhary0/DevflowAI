"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Code,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  Filter,
  Github,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Upload,
  Wand2,
  X,
  Zap
} from "lucide-react";
import { IssueCard } from "@/components/ai-ui";
import { toast } from "@/components/dashboard-ui";
import { api } from "@/lib/api";

const sampleCode = `const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

const router = express.Router();

// User registration endpoint
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;
  
  // Check if user exists
  const checkQuery = \`SELECT * FROM users WHERE email = '\${email}'\`;
  const existingUser = await db.query(checkQuery);
  
  if (existingUser.rows.length > 0) {
    return res.status(400).json({ error: 'User already exists' });
  }
  
  // Hash password
  const salt = await bcrypt.genSalt(12);
  const hashedPassword = await bcrypt.hash(password, salt);
  
  // Insert user
  const insertQuery = \`INSERT INTO users (name, email, password) VALUES ('\${name}', '\${email}', '\${hashedPassword}')\`;
  const result = await db.query(insertQuery);
  
  // Generate JWT
  const token = jwt.sign({ id: result.rows[0].id }, process.env.JWT_SECRET);
  
  res.status(201).json({ token, user: { id: result.rows[0].id, name, email } });
});

// User login endpoint
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  
  const query = \`SELECT * FROM users WHERE email = '\${email}'\`;
  const result = await db.query(query);
  
  if (result.rows.length === 0) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  
  const user = result.rows[0];
  const isValid = await bcrypt.compare(password, user.password);
  
  if (!isValid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  
  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '24h' });
  
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});

module.exports = router;`;

export default function AICodeReviewPage() {
  const [inputMethod, setInputMethod] = useState("paste"); // paste, upload, github
  const [code, setCode] = useState(sampleCode);
  const [uploadedFileName, setUploadedFileName] = useState(null);
  const [githubPrUrl, setGithubPrUrl] = useState("");
  const [isLoadingPullRequest, setIsLoadingPullRequest] = useState(false);
  const [githubPrLoaded, setGithubPrLoaded] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewComplete, setReviewComplete] = useState(false);
  const [reviewData, setReviewData] = useState(null);
  const [activeSection, setActiveSection] = useState("overview");
  const [severityFilter, setSeverityFilter] = useState("all");

  const handleReview = async () => {
    if (isReviewing) return;
    if (!code.trim()) {
      toast("Please enter some code to review", "warning");
      return;
    }

    setIsReviewing(true);
    setReviewComplete(false);

    try {
      const response = await api.ai.tools.reviewCode({ code, language: "javascript", reviewFocus: "Correctness, security, performance, maintainability, readability, best practices" });
      const result = response.data?.result;
      const issues = (result.findings || []).map((item, id) => ({ id, severity: String(item.severity || "Informational").toLowerCase(), title: item.title, description: item.description, location: item.location || "Location unknown", fix: item.suggestion || "" }));
      setReviewData({ summary: result.summary, overallScore: null, categories: {}, issues, security: { checks: issues.filter((x) => /security/i.test(x.title + x.description)).map((x) => ({ name: x.title, status: "warning", details: `${x.description} Potential concern; not verified by execution or a security scanner.` })) }, performance: { suggestions: issues.filter((x) => /performance/i.test(x.title + x.description)).map((x) => ({ title: x.title, impact: x.severity, description: x.description })) }, bestPractices: { missing: (result.recommendations || []).map((x) => ({ title: typeof x === "string" ? x : x.title || "Recommendation", description: typeof x === "string" ? "" : x.description || "" })) }, positiveObservations: result.positiveObservations || [] });
      setIsReviewing(false);
      setReviewComplete(true);
      toast("Code review complete!", "success");
    } catch (error) { setIsReviewing(false); toast(error.message || "Code review failed", "error"); }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      setUploadedFileName(file.name);
      const reader = new FileReader();
      reader.onload = (ev) => {
        setCode(ev.target.result);
        setInputMethod("paste");
        toast(`${file.name} loaded`, "success");
      };
      reader.readAsText(file);
    }
  };

  const handleGitHubConnect = async () => {
    if (isLoadingPullRequest) return;
    let parsed;
    try { parsed = new URL(githubPrUrl.trim()); }
    catch { toast("Enter a valid GitHub pull request URL", "warning"); return; }

    const match = parsed.hostname.toLowerCase() === "github.com"
      ? parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/i)
      : null;
    if (!match) {
      toast("Use a GitHub URL in the format github.com/owner/repository/pull/123", "warning");
      return;
    }

    const [, owner, repo, pullNumber] = match;
    setIsLoadingPullRequest(true);
    try {
      const response = await api.github.resource(owner, repo, "pull-files", { pullNumber, page: 1, perPage: 100 });
      const files = response?.data?.["pull-files"] || [];
      const maxReviewLength = 15000;
      let diff = "";
      for (const file of files) {
        const section = `// File: ${file.filename} (${file.status || "changed"})\n${file.patch || "[No text diff available for this file.]"}`;
        const remaining = maxReviewLength - diff.length;
        if (remaining <= 0) break;
        diff += `${diff ? "\n\n" : ""}${section.slice(0, remaining)}`;
      }
      if (!files.length || !diff.trim()) throw new Error("This pull request has no reviewable text changes.");
      setCode(`// Pull request: ${owner}/${repo}#${pullNumber}\n// Review input contains GitHub diff hunks.\n\n${diff}`.slice(0, maxReviewLength));
      setUploadedFileName(`${owner}/${repo}#${pullNumber}`);
      setGithubPrLoaded(true);
      setInputMethod("paste");
      toast(`Loaded ${files.length} changed file${files.length === 1 ? "" : "s"} from the pull request`, "success");
    } catch (error) {
      const message = error?.message || "Unable to load pull request changes";
      if (/connect|authorization|integration/i.test(message)) {
        toast("Connect GitHub from the GitHub page, then try loading this PR again", "error");
      } else {
        toast(message, "error");
      }
    } finally {
      setIsLoadingPullRequest(false);
    }
  };

  const handleDownloadReport = () => {
    const report = JSON.stringify(reviewData, null, 2);
    const blob = new Blob([report], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "code-review-report.json";
    a.click();
    toast("Report downloaded", "success");
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(code);
    toast("Code copied to clipboard", "success");
  };

  const filteredIssues = severityFilter === "all"
    ? reviewData?.issues || []
    : reviewData?.issues.filter(i => i.severity === severityFilter) || [];
  const severityCounts = Object.fromEntries(["critical", "high", "medium", "low"].map((severity) => [
    severity,
    reviewData?.issues?.filter((issue) => issue.severity === severity).length || 0
  ]));
  const totalFindings = reviewData?.issues?.length || 0;

  return (
    <div className="ai-review-page" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* Page Header */}
      <div className="ai-review-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 4px", fontFamily: "Space Grotesk" }}>
            AI Code Review
          </h1>
          <p style={{ fontSize: 14, color: "var(--muted)", margin: 0 }}>
            Get AI-powered code review like a senior developer
          </p>
        </div>
        {reviewComplete && (
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={handleDownloadReport}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "10px 16px",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 10,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                color: "var(--text)"
              }}
              type="button"
            >
              <Download size={14} />
              Download Report
            </button>
            <button
              onClick={() => { setReviewComplete(false); setReviewData(null); }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "10px 16px",
                background: "var(--primary)",
                border: "none",
                borderRadius: 10,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                color: "white"
              }}
              type="button"
            >
              <RefreshCw size={14} />
              New Review
            </button>
          </div>
        )}
      </div>

      {!reviewComplete ? (
        <>
          {/* Input Method Selector */}
          <div style={{
            display: "flex",
            gap: 4,
            padding: "6px",
            background: "var(--surface)",
            borderRadius: 12,
            width: "fit-content"
          }}>
            {[
              { id: "paste", label: "Paste Code", icon: Code },
              { id: "upload", label: "Upload File", icon: Upload },
              { id: "github", label: "GitHub PR", icon: Github }
            ].map(method => (
              <button
                key={method.id}
                onClick={() => setInputMethod(method.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "10px 16px",
                  background: inputMethod === method.id ? "var(--card)" : "transparent",
                  border: "none",
                  borderRadius: 10,
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  color: inputMethod === method.id ? "var(--primary)" : "var(--muted)",
                  transition: "all 150ms ease"
                }}
                type="button"
              >
                <method.icon size={14} />
                {method.label}
              </button>
            ))}
          </div>

          {/* Code Input */}
          <div style={{
            border: "1px solid var(--border)",
            borderRadius: 16,
            overflow: "hidden",
            background: "var(--card)"
          }}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "12px 16px",
              borderBottom: "1px solid var(--border)",
              background: "var(--surface)"
            }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--muted)" }}>
                {inputMethod === "paste" ? (githubPrLoaded ? `Reviewing changes from ${uploadedFileName}` : "Paste your code below") : inputMethod === "upload" ? "Upload a code file" : "Connect GitHub PR"}
              </span>
              {inputMethod === "paste" && (
                <button
                  onClick={handleCopyCode}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "var(--muted)",
                    fontSize: 12,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 4
                  }}
                  type="button"
                >
                  <Copy size={12} />
                  Copy
                </button>
              )}
            </div>

            {inputMethod === "paste" && (
              <div style={{ position: "relative" }}>
                <textarea
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  spellCheck={false}
                  style={{
                    width: "100%",
                    minHeight: 400,
                    padding: 20,
                    border: "none",
                    outline: "none",
                    background: "#1e1e1e",
                    color: "#d4d4d4",
                    fontSize: 13,
                    fontFamily: "JetBrains Mono, monospace",
                    lineHeight: 1.6,
                    resize: "vertical",
                    boxSizing: "border-box"
                  }}
                />
              </div>
            )}

            {inputMethod === "upload" && (
              <div
                style={{
                  padding: 60,
                  display: "grid",
                  placeItems: "center",
                  textAlign: "center",
                  border: "2px dashed var(--border)",
                  margin: 20,
                  borderRadius: 12,
                  cursor: "pointer",
                  transition: "all 200ms ease"
                }}
                onClick={() => document.getElementById("fileInput").click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) {
                    setUploadedFileName(file.name);
                    const reader = new FileReader();
                    reader.onload = (ev) => { setCode(ev.target.result); setInputMethod("paste"); };
                    reader.readAsText(file);
                  }
                }}
              >
                <input
                  id="fileInput"
                  type="file"
                  accept=".js,.ts,.jsx,.tsx,.py,.java,.go,.rs,.css,.html"
                  style={{ display: "none" }}
                  onChange={handleFileUpload}
                />
                <div style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  background: "linear-gradient(135deg, color-mix(in srgb, var(--primary) 20%, transparent), color-mix(in srgb, var(--purple) 20%, transparent))",
                  display: "grid",
                  placeItems: "center",
                  margin: "0 auto 16px"
                }}>
                  <Upload size={28} color="var(--primary)" />
                </div>
                {uploadedFileName ? (
                  <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 4px", color: "var(--primary)" }}>
                    {uploadedFileName}
                  </p>
                ) : (
                  <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 4px" }}>
                    Drop your file here or click to browse
                  </p>
                )}
                <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                  Supports JS, TS, Python, Java, Go, Rust, CSS, HTML
                </p>
              </div>
            )}

            {inputMethod === "github" && (
              <div style={{ padding: 40, textAlign: "center" }}>
                <div style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  background: "var(--surface)",
                  display: "grid",
                  placeItems: "center",
                  margin: "0 auto 16px"
                }}>
                  <Github size={28} color="var(--muted)" />
                </div>
                <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 600 }}>Review a GitHub PR</h3>
                <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20, maxWidth: 440, marginInline: "auto" }}>
                  Load the changed files from a GitHub pull request, then review the imported diff with AI.
                </p>
                <div style={{ display: "flex", gap: 8, maxWidth: 500, margin: "0 auto" }}>
                  <input
                    type="text"
                    value={githubPrUrl}
                    onChange={(e) => { setGithubPrUrl(e.target.value); setGithubPrLoaded(false); }}
                    placeholder="https://github.com/owner/repo/pull/123"
                    style={{
                      flex: 1,
                      padding: "12px 16px",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      background: "var(--bg-soft)",
                      color: "var(--text)",
                      fontSize: 14
                    }}
                  />
                  <button
                    onClick={handleGitHubConnect}
                    disabled={isLoadingPullRequest}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "12px 20px",
                      background: "#24292e",
                      border: "none",
                      borderRadius: 10,
                      cursor: isLoadingPullRequest ? "wait" : "pointer",
                      opacity: isLoadingPullRequest ? 0.7 : 1,
                      fontSize: 14,
                      fontWeight: 600,
                      color: "white",
                      whiteSpace: "nowrap"
                    }}
                    type="button"
                  >
                    {isLoadingPullRequest ? <Loader2 size={16} className="spin" /> : <Github size={16} />}
                    {isLoadingPullRequest ? "Loading changes..." : githubPrLoaded ? "Reload PR changes" : "Load PR changes"}
                  </button>
                </div>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 16 }}>
                  The GitHub connection must have access to the repository. Large pull requests are limited to the first 100 changed files and the first 15,000 characters of diff.
                </p>
              </div>
            )}
          </div>

          {/* Review Button */}
          <div style={{ display: "flex", justifyContent: "center" }}>
            <button
              onClick={handleReview}
              disabled={isReviewing}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "14px 32px",
                background: isReviewing ? "var(--border)" : "linear-gradient(135deg, var(--primary), var(--purple))",
                border: "none",
                borderRadius: 14,
                color: "white",
                fontSize: 15,
                fontWeight: 700,
                cursor: isReviewing ? "not-allowed" : "pointer",
                transition: "all 200ms ease",
                minWidth: 200,
                justifyContent: "center"
              }}
              type="button"
            >
              {isReviewing ? (
                <>
                  <Loader2 size={18} className="spin" />
                  Reviewing...
                </>
              ) : (
                <>
                  <Wand2 size={18} />
                  Start Review
                </>
              )}
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Review Dashboard */}
          <div className="ai-review-results" style={{ display: "flex", gap: 24 }}>
            {/* Left - Score Cards */}
            <div className="ai-review-summary-column" style={{ width: 300, display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Overall Score */}
              <div className="ai-review-overview-card" style={{
                padding: 24,
                border: "1px solid var(--border)",
                borderRadius: 16,
                background: "var(--card)",
                textAlign: "left"
              }}>
                <div style={{ position: "relative", display: "inline-flex", marginBottom: 12 }}>
                  <svg width={120} height={120} style={{ transform: "rotate(-90deg)" }}>
                    <circle
                      cx={60}
                      cy={60}
                      r={52}
                      fill="none"
                      stroke="color-mix(in srgb, var(--border) 70%, transparent)"
                      strokeWidth={10}
                    />
                    <circle
                      cx={60}
                      cy={60}
                      r={52}
                      fill="none"
                      stroke="var(--border)"
                      strokeWidth={10}
                      strokeDasharray={326.7}
                      strokeDashoffset={326.7}
                      strokeLinecap="round"
                      style={{ transition: "stroke-dashoffset 1s ease" }}
                    />
                  </svg>
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
                    <span style={{ fontSize: 32, fontWeight: 800, fontFamily: "Space Grotesk" }}>
                      —
                    </span>
                  </div>
                </div>
                <div className="ai-review-findings-total"><strong>{totalFindings}</strong><span>{totalFindings === 1 ? "finding" : "findings"}</span></div>
                <h3 style={{ margin: "12px 0 0", fontSize: 16, fontWeight: 700 }}>Review summary</h3>
                <p style={{ fontSize: 12, color: "var(--muted)", margin: "4px 0 0" }}>
                  {reviewData.summary}
                </p>
                <div className="ai-review-severity-chips">
                  {["critical", "high", "medium", "low"].filter((severity) => severityCounts[severity] > 0).map((severity) => (
                    <span className={`ai-review-severity-chip severity-${severity}`} key={severity}>{severityCounts[severity]} {severity}</span>
                  ))}
                  {totalFindings === 0 && <span className="ai-review-no-findings"><CheckCircle2 size={14} /> No findings</span>}
                </div>
              </div>

              <div className="ai-review-breakdown-card">
                <div className="ai-review-breakdown-heading"><h3>Severity breakdown</h3><span>{totalFindings} total</span></div>
                {["critical", "high", "medium", "low"].map((severity) => (
                  <div className="ai-review-breakdown-row" key={severity}>
                    <span className={`ai-review-severity-dot severity-${severity}`} />
                    <span className="ai-review-breakdown-label">{severity}</span>
                    <div className="ai-review-breakdown-track"><span className={`ai-review-breakdown-fill severity-${severity}`} style={{ width: `${totalFindings ? (severityCounts[severity] / totalFindings) * 100 : 0}%` }} /></div>
                    <strong>{severityCounts[severity]}</strong>
                  </div>
                ))}
              </div>

              {/* Category Scores */}
              {Object.entries(reviewData.categories).map(([key, category]) => (
                <div key={key} style={{
                  padding: "16px 20px",
                  border: "1px solid var(--border)",
                  borderRadius: 14,
                  background: "var(--card)"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{category.label}</span>
                    <span style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: category.score >= 90 ? "var(--success)" : category.score >= 70 ? "var(--warning)" : "var(--danger)"
                    }}>
                      {category.score}
                    </span>
                  </div>
                  <div style={{ height: 6, background: "var(--border)", borderRadius: 3, overflow: "hidden" }}>
                    <div
                      style={{
                        height: "100%",
                        width: `${category.score}%`,
                        background: category.score >= 90 ? "var(--success)" : category.score >= 70 ? "var(--warning)" : "var(--danger)",
                        borderRadius: 3,
                        transition: "width 1s ease"
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Right - Issues & Sections */}
            <div className="ai-review-findings-column" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Section Tabs */}
              <div className="ai-review-tabs" style={{
                display: "flex",
                gap: 4,
                padding: "6px",
                background: "var(--surface)",
                borderRadius: 12,
                width: "fit-content"
              }}>
                {[
                  { id: "overview", label: "Issues", icon: AlertTriangle },
                  { id: "security", label: "Security", icon: Shield },
                  { id: "performance", label: "Performance", icon: Zap },
                  { id: "best-practices", label: "Best Practices", icon: CheckCircle2 }
                ].map(section => (
                  <button
                    key={section.id}
                    onClick={() => setActiveSection(section.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "8px 14px",
                      background: activeSection === section.id ? "var(--card)" : "transparent",
                      border: "none",
                      borderRadius: 8,
                      cursor: "pointer",
                      fontSize: 13,
                      fontWeight: 600,
                      color: activeSection === section.id ? "var(--primary)" : "var(--muted)",
                      transition: "all 150ms ease"
                    }}
                    type="button"
                  >
                    <section.icon size={14} />
                    {section.label}
                    {section.id === "overview" && (
                      <span style={{
                        padding: "2px 6px",
                        background: "var(--danger)",
                        borderRadius: 99,
                        fontSize: 11,
                        fontWeight: 700,
                        color: "white"
                      }}>
                        {reviewData.issues.length}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Filter Bar */}
              {activeSection === "overview" && (
                <div className="ai-review-filter-row" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <Filter size={14} color="var(--muted)" />
                  <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>Filter:</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    {["all", "critical", "high", "medium", "low"].map(sev => (
                      <button
                        key={sev}
                        onClick={() => setSeverityFilter(sev)}
                        style={{
                          padding: "4px 10px",
                          background: severityFilter === sev ? "var(--primary)" : "var(--surface)",
                          border: "none",
                          borderRadius: 6,
                          cursor: "pointer",
                          fontSize: 12,
                          fontWeight: 600,
                          color: severityFilter === sev ? "white" : "var(--muted)",
                          textTransform: "capitalize"
                        }}
                        type="button"
                      >
                        {sev}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Content Area */}
              <div className="ai-review-findings-list" style={{ flex: 1 }}>
                {activeSection === "overview" && (
                  <div>
                    {filteredIssues.length === 0 ? (
                      <div style={{
                        padding: 40,
                        textAlign: "center",
                        border: "1px solid var(--border)",
                        borderRadius: 16,
                        background: "var(--card)"
                      }}>
                        <CheckCircle2 size={48} color="var(--success)" style={{ marginBottom: 16 }} />
                        <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>No Issues Found</h3>
                        <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                          Great job! Your code passed all checks.
                        </p>
                      </div>
                    ) : (
                      filteredIssues.map(issue => (
                        <IssueCard
                          key={issue.id}
                          severity={issue.severity}
                          title={issue.title}
                          description={issue.description}
                          location={issue.location}
                          fix={issue.fix}
                        />
                      ))
                    )}
                  </div>
                )}

                {activeSection === "security" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {reviewData.security.checks.map((check, i) => (
                      <div key={i} style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: 16,
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                        background: "var(--card)"
                      }}>
                        {check.status === "pass" ? (
                          <CheckCircle2 size={20} color="var(--success)" />
                        ) : (
                          <AlertTriangle size={20} color="var(--warning)" />
                        )}
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{check.name}</div>
                          <div style={{ fontSize: 13, color: "var(--muted)" }}>{check.details}</div>
                        </div>
                        <span style={{
                          padding: "4px 10px",
                          background: check.status === "pass" ? "color-mix(in srgb, var(--success) 15%, transparent)" : "color-mix(in srgb, var(--warning) 15%, transparent)",
                          color: check.status === "pass" ? "var(--success)" : "var(--warning)",
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 700
                        }}>
                          {check.status === "pass" ? "Pass" : "Warning"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {activeSection === "performance" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {reviewData.performance.suggestions.map((suggestion, i) => (
                      <div key={i} style={{
                        padding: 16,
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                        background: "var(--card)"
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                          <span style={{
                            padding: "2px 8px",
                            background: suggestion.impact === "high" ? "color-mix(in srgb, var(--danger) 15%, transparent)" : suggestion.impact === "medium" ? "color-mix(in srgb, var(--warning) 15%, transparent)" : "color-mix(in srgb, var(--info) 15%, transparent)",
                            color: suggestion.impact === "high" ? "var(--danger)" : suggestion.impact === "medium" ? "var(--warning)" : "var(--info)",
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 700,
                            textTransform: "uppercase"
                          }}>
                            {suggestion.impact} impact
                          </span>
                          <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{suggestion.title}</h4>
                        </div>
                        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{suggestion.description}</p>
                      </div>
                    ))}
                  </div>
                )}

                {activeSection === "best-practices" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {reviewData.bestPractices.missing.map((item, i) => (
                      <div key={i} style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 12,
                        padding: 16,
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                        background: "var(--card)"
                      }}>
                        <div style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: "color-mix(in srgb, var(--info) 15%, transparent)",
                          display: "grid",
                          placeItems: "center"
                        }}>
                          <ArrowUpRight size={16} color="var(--info)" />
                        </div>
                        <div>
                          <h4 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600 }}>{item.title}</h4>
                          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{item.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
