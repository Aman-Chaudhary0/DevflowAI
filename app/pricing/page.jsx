import { BarChart3, Check } from "lucide-react";
import Link from "next/link";
import { PageHero } from "@/components/ui-blocks";
import { PricingCards } from "@/components/pricing-cards";

const rows = ["Projects", "AI reviews", "Analytics", "Team roles", "SSO"];
const plans = ["Free", "Pro", "Team", "Enterprise"];

// PricingPage is a page component that renders the "Pricing" page of the application, providing information on different subscription plans, their features, and a comparison table. It includes a hero section with a toggle for monthly and yearly billing, pricing cards for each plan, a feature comparison table, and a call-to-action for custom enterprise plans.
export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Flexible plans for AI-powered teams."
        description="Choose a plan that fits your current workflow, then scale into team controls, analytics, and enterprise security. Paid checkout grants 30 days of workspace access."
      >
        <p className="muted m-0">Prices are in INR. Each paid checkout grants 30 days of access.</p>
      </PageHero>

      <section className="section-tight">
        <div className="container">
          <PricingCards />
        </div>
      </section>

      <section className="section">
        <div className="container stack-lg">
          <h2 className="h2">Compare features</h2>
          <div className="card" style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Feature</th>
                  {plans.map((plan) => <th key={plan}>{plan}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row}>
                    <td>{row}</td>
                    {plans.map((plan) => (
                      <td key={plan}><Check size={18} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container card card-pad row between wrap" style={{ gap: 24 }}>
          <div>
            <span className="eyebrow">FAQ</span>
            <h2 className="h2">Need a custom plan?</h2>
            <p className="muted">Enterprise teams can align security, retention, and success workflows.</p>
          </div>
          <Link className="btn btn-primary" href="/contact">
            <BarChart3 size={18} /> Contact Sales
          </Link>
        </div>
      </section>
    </>
  );
}
