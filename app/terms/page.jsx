import Link from "next/link";
import { PageHero } from "@/components/ui-blocks";

const sections = [
  {
    id: "using-the-service",
    title: "Using the service",
    body: "By using Devflow AI, you agree to use the service lawfully and follow these terms. If you use it for an organization, you confirm that you are authorized to accept these terms on its behalf.",
  },
  {
    id: "accounts-workspaces",
    title: "Accounts and workspaces",
    body: "Keep your account details accurate and protect your sign-in credentials. You are responsible for activity under your account and for managing who can access your workspaces. Tell us promptly if you believe an account has been compromised.",
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: "Do not misuse the service, interfere with its operation, attempt to access accounts or data without authorization, or use it in a way that violates applicable law or the rights of others. You are responsible for the content you submit and your authority to use it.",
  },
  {
    id: "your-content",
    title: "Your content and integrations",
    body: "You retain your rights to content you provide. You allow Devflow AI to process that content as needed to provide the features you choose. Connected services are also governed by their own terms, and you control the permissions you grant to them.",
  },
  {
    id: "plans-and-payment",
    title: "Plans and payment",
    body: "Plan features, prices, billing periods, and applicable taxes are presented during purchase or in your account. Paid plans renew and may be changed or canceled according to the options and timing shown in your billing settings.",
  },
  {
    id: "availability-and-changes",
    title: "Availability and changes",
    body: "We may update the service to maintain or improve it, and features may change over time. We will use appropriate notice for material changes where required. We do not promise uninterrupted availability.",
  },
  {
    id: "suspension-and-termination",
    title: "Suspension and termination",
    body: "You may stop using the service and close your account through the available account controls or by contacting us. We may suspend or end access when needed to protect the service or users, address a serious breach, or comply with legal requirements.",
  },
  {
    id: "disclaimers-and-liability",
    title: "Disclaimers and liability",
    body: "To the extent permitted by law, the service is provided without warranties beyond those expressly stated. Nothing in these terms limits rights or remedies that cannot legally be excluded. Any applicable liability limits are subject to local law.",
  },
  {
    id: "contact",
    title: "Contact",
    body: "If you have questions about these terms, contact the Devflow AI team through our contact page.",
  },
];

export default function TermsPage() {
  return (
    <>
      <PageHero
        eyebrow="Terms"
        title="Terms of Service"
        description="The basic terms for accessing and using Devflow AI."
      />

      <section className="section-tight" id="top">
        <div className="container legal-layout">
          <aside className="legal-toc card card-pad" aria-label="On this page">
            <span className="eyebrow">On this page</span>
            <nav>
              {sections.map(({ id, title }) => (
                <a href={`#${id}`} key={id}>{title}</a>
              ))}
            </nav>
          </aside>

          <article className="article legal-article">
            <div className="legal-updated card card-pad">
              <span className="eyebrow">Terms details</span>
              <p><strong>Last updated</strong><span>November 29, 2026</span></p>
              <p className="muted">These terms should be reviewed against the products, plans, and jurisdictions where Devflow AI is offered.</p>
            </div>

            {sections.map(({ id, title, body }) => (
              <section id={id} key={id}>
                <h2>{title}</h2>
                <p>{body}</p>
              </section>
            ))}

            <Link className="btn btn-primary legal-contact" href="/contact">Contact us</Link>
            <a className="legal-back-top" href="#top">Back to top</a>
          </article>
        </div>
      </section>
    </>
  );
}
