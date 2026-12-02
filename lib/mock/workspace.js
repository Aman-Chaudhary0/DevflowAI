export const members = [
  {
    id: "m1",
    name: "Aman Chaudhary",
    email: "aman@devflow.ai",
    role: "Admin",
    status: "active",
    projects: 4,
    tasks: 18,
    lastActive: "5 minutes ago",
    joined: "Jan 12, 2026",
    color: "#3b82f6",
  },
  {
    id: "m2",
    name: "Priya Sharma",
    email: "priya@devflow.ai",
    role: "Developer",
    status: "active",
    projects: 5,
    tasks: 14,
    lastActive: "18 minutes ago",
    joined: "Feb 03, 2026",
    color: "#8b5cf6",
  },
  {
    id: "m3",
    name: "Rahul Verma",
    email: "rahul@devflow.ai",
    role: "Developer",
    status: "active",
    projects: 3,
    tasks: 21,
    lastActive: "1 hour ago",
    joined: "Mar 21, 2026",
    color: "#14b8a6",
  },
  {
    id: "m4",
    name: "Neha Singh",
    email: "neha@devflow.ai",
    role: "Designer",
    status: "invited",
    projects: 2,
    tasks: 8,
    lastActive: "Invitation pending",
    joined: "Aug 20, 2026",
    color: "#ec4899",
  },
];
export const activities = [
  {
    id: "a1",
    member: "Aman Chaudhary",
    action: "created a pull request",
    resource: "Add live queue synchronization",
    project: "MediQueue",
    time: "10:42 PM",
    type: "Pull Request",
  },
  {
    id: "a2",
    member: "Priya Sharma",
    action: "completed a task",
    resource: "Implement appointment validation",
    project: "MediQueue",
    time: "10:17 PM",
    type: "Task",
  },
  {
    id: "a4",
    member: "Aman Chaudhary",
    action: "generated documentation for",
    resource: "Authentication API",
    project: "DevFlow AI",
    time: "9:21 PM",
    type: "AI Generation",
  },
];
export const events = [
  {
    id: "e2",
    day: "Tue 25",
    title: "API review",
    type: "Review",
    project: "DevFlow AI",
    time: "2:00 PM",
  },
  {
    id: "e3",
    day: "Wed 26",
    title: "Release v2.4.0",
    type: "Milestone",
    project: "MediQueue",
    time: "5:00 PM",
  },
];
export const snippets = [
  {
    id: "s1",
    title: "JWT Authentication Middleware",
    description: "Secure Express routes with cookie-based tokens.",
    language: "JavaScript",
    framework: "Express",
    tags: ["auth", "jwt", "middleware"],
    uses: 48,
    updated: "2 days ago",
    code: "const protect = async (req, res, next) => {\n  const token = req.cookies.token;\n  if (!token) return res.status(401).json({ message: 'Unauthorized' });\n  next();\n};",
  },
  {
    id: "s2",
    title: "Reusable async button",
    description: "Accessible loading state for form actions.",
    language: "JSX",
    framework: "React",
    tags: ["ui", "form"],
    uses: 31,
    updated: "1 week ago",
    code: "export function AsyncButton({ loading, children }) {\n  return <button disabled={loading}>{loading ? 'Saving…' : children}</button>;\n}",
  },
];
export const workflows = [
  {
    id: "deploy-production",
    name: "Deploy Production After Approval",
    status: "active",
    project: "DevFlow AI",
    runs: 142,
    successful: 136,
    failed: 6,
    lastRun: "18 minutes ago",
  },
];

export function getWorkflowById(workflowId) {
  if (!workflowId) return null;
  return workflows.find((workflow) => workflow.id === workflowId) || null;
}

export const invoices = [
  {
    id: "INV-2026-0081",
    date: "Aug 23, 2026",
    plan: "Pro",
    amount: "₹1,499",
    status: "paid",
  },
  {
    id: "INV-2026-0078",
    date: "Jul 23, 2026",
    plan: "Pro",
    amount: "₹1,499",
    status: "paid",
  },
  {
    id: "INV-2026-0082",
    date: "Sep 23, 2026",
    plan: "Pro",
    amount: "₹1,499",
    status: "pending",
  },
];
