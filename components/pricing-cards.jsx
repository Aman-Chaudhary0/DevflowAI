"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { toast } from "@/components/dashboard-ui";
import { api } from "@/lib/api";

const planDetails = {
  free: { description: "For solo builders exploring AI workflows.", features: ["3 projects", "AI chat history", "Community support", "Basic analytics"], cta: "Start Free" },
  pro: { description: "For developers shipping serious products.", features: ["20 projects", "10 team members", "10,000 AI credits", "Extended developer features"], cta: "Upgrade Pro", popular: true },
  team: { description: "For product teams needing shared context.", features: ["Unlimited projects", "Unlimited team members", "Unlimited AI credits", "Priority support"], cta: "Start Team" },
  enterprise: { description: "For organizations with advanced controls.", features: ["SSO", "Security reviews", "Dedicated success", "Custom retention"], cta: "Contact Sales" }
};

let razorpayScriptPromise;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(true);
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => { razorpayScriptPromise = null; resolve(false); };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

export async function beginPlanCheckout({ workspaceId, planId, onSuccess, onFailure }) {
  const checkoutResponse = await api.billing.createCheckout(workspaceId, { planId });
  const checkout = checkoutResponse.data || checkoutResponse;
  if (!checkout.keyId || !checkout.orderId) throw new Error("Checkout is not configured. Check the Razorpay test keys in the backend environment.");
  const loaded = await loadRazorpay();
  if (!loaded) throw new Error("Razorpay Checkout could not be loaded. Check your network connection and try again.");

  return new Promise((resolve) => {
    const modal = new window.Razorpay({
      key: checkout.keyId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: "DevFlow AI",
      description: `${checkout.planName} plan - 30-day access`,
      order_id: checkout.orderId,
      theme: { color: "#8b5cf6" },
      handler: async (payment) => {
        try {
          await api.billing.verifyPayment(workspaceId, {
            orderId: payment.razorpay_order_id,
            paymentId: payment.razorpay_payment_id,
            signature: payment.razorpay_signature
          });
          onSuccess?.();
          resolve(true);
        } catch (error) {
          onFailure?.(error);
          resolve(false);
        }
      },
      modal: { ondismiss: () => resolve(false) }
    });
    modal.on("payment.failed", (event) => {
      const message = event?.error?.description || "Payment failed. Please try again.";
      onFailure?.(new Error(message));
      resolve(false);
    });
    modal.open();
  });
}

export function PricingCards({ compact = false }) {
  const router = useRouter();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState("");
  const startedPlan = useRef("");

  useEffect(() => {
    api.billing.getPlans()
      .then((response) => setPlans(response.data || []))
      .catch((error) => toast(error.message || "Unable to load plans", "error"))
      .finally(() => setLoading(false));
  }, []);

  const startCheckout = useCallback(async (planId) => {
    if (busyPlan) return;
    setBusyPlan(planId);
    try {
      const projectResponse = await api.projects.list({ page: 1, limit: 100, sortBy: "updatedAt", sortOrder: "desc" });
      const projects = projectResponse.data?.projects || projectResponse.projects || [];
      const workspace = projects.find((project) => project.workspace)?.workspace;
      const workspaceId = workspace?._id || workspace;
      if (!workspaceId) {
        toast("Create a project first so we can attach the subscription to its workspace.", "info");
        router.push("/dashboard/projects/create");
        return;
      }
      const success = await beginPlanCheckout({
        workspaceId,
        planId,
        onSuccess: () => {
          toast("Payment verified. Your workspace plan is active.", "success");
          router.push(`/dashboard/billing?workspaceId=${encodeURIComponent(workspaceId)}`);
        },
        onFailure: (error) => toast(error.message || "Payment verification failed", "error")
      });
      if (!success) return;
    } catch (error) {
      const planPath = `/pricing?plan=${encodeURIComponent(planId)}`;
      if (error.status === 401) {
        router.push(`/login?next=${encodeURIComponent(planPath)}`);
      } else {
        toast(error.message || "Unable to start checkout", "error");
      }
    } finally {
      setBusyPlan("");
    }
  }, [busyPlan, router]);

  useEffect(() => {
    const planId = new URLSearchParams(window.location.search).get("plan");
    if (!planId || !["pro", "team"].includes(planId) || startedPlan.current === planId || loading) return;
    startedPlan.current = planId;
    startCheckout(planId);
  }, [loading, startCheckout]);

  const availablePlans = plans.length ? plans : [
    { id: "free", name: "Free", price: 0, currency: "INR" },
    { id: "pro", name: "Pro", price: 1499, currency: "INR" },
    { id: "team", name: "Team", price: 3999, currency: "INR" }
  ];
  const displayPlans = [...availablePlans, { id: "enterprise", name: "Enterprise", price: null }];

  return (
    <div className="grid grid-4">
      {displayPlans.map((plan) => {
        const id = String(plan.id || plan.name).toLowerCase();
        const details = planDetails[id] || planDetails.enterprise;
        const price = plan.price === 0 ? "INR 0" : `INR ${Number(plan.price).toLocaleString("en-IN")}`;
        return (
          <article className="card card-pad stack" key={id} style={details.popular ? { borderColor: "var(--primary)", transform: "translateY(-6px)" } : undefined}>
            <div className="row between"><h3 className="h3">{plan.name}</h3>{details.popular ? <span className="badge">Popular</span> : null}</div>
            <p className="muted">{plan.description || details.description}</p>
            <strong className="font-display" style={{ fontSize: 42 }}>{id === "enterprise" ? "Custom" : price}</strong>
            {id !== "free" && id !== "enterprise" ? <small className="muted">30 days of access per checkout</small> : null}
            <div className="stack">{(plan.features || details.features).slice(0, compact ? 3 : undefined).map((feature) => <span className="row" key={feature} style={{ gap: 10 }}><Check color="var(--success)" size={18} /> {feature}</span>)}</div>
            {id === "enterprise" ? <a className="btn btn-outline" href="/contact">{details.cta}</a> : id === "free" ? <a className="btn btn-outline" href="/register">{details.cta}</a> : <button className={`btn ${details.popular ? "btn-primary" : "btn-outline"}`} disabled={loading || busyPlan !== ""} onClick={() => startCheckout(id)} type="button">{busyPlan === id ? "Opening checkout…" : details.cta}</button>}
          </article>
        );
      })}
    </div>
  );
}
