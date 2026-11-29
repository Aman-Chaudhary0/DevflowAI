import Link from "next/link";
import { PageHero } from "@/components/ui-blocks";

const sections = [
  {
    id: "overview",
    title: "Overview",
    body: "This page explains the information Devflow AI may handle when you use the product, why it is used, and the choices available to you. The exact information depends on the features you use and how your workspace is configured.",
  },
  {
    id: "information",
    title: "Information you provide",
    body: "Account and workspace details, content you submit, and messages you send to support may be processed to provide the features you request. Avoid adding sensitive personal information to a workspace unless it is needed and you are authorized to share it.",
  },
  {
    id: "usage",
    title: "How information is used",
    body: "Information may be used to operate and maintain the service, respond to requests, protect accounts and workspaces, and understand product usage. Access to connected services is subject to the permissions you grant and the settings you choose.",
  },
  {
    id: "cookies",
    title: "Cookies and local storage",
    body: "The site may use browser storage and similar technologies for essential functions such as keeping your session or remembering preferences. You can manage or clear site data through your browser; some features may then need to be set up again.",
  },
  {
    id: "sharing",
    title: "Sharing and service providers",
    body: "Information may be shared with service providers that help operate the product, or when disclosure is required to address legal obligations or protect users and the service. Workspace administrators may also have access to information within their workspace.",
  },
  {
    id: "retention",
    title: "Security and retention",
    body: "Information is kept for as long as needed to support the purposes described here, subject to applicable requirements. No online service can guarantee absolute security; use strong authentication and only grant integrations the access they need.",
  },
  {
    id: "choices",
    title: "Your choices",
    body: "You can review information you submit, manage available account and integration settings, and ask us about access, correction, or deletion. Some information may need to be retained where required for legitimate operational or legal reasons.",
  },
  {
    id: "contact",
    title: "Contact",
    body: "For questions about this policy or a privacy request, contact the Devflow AI team through our contact page.",
  },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHero
        eyebrow="Privacy"
        title="Privacy Policy"
        description="Learn what information may be handled when you use Devflow AI and how to manage your choices."
      />

      <section className="section-tight privacy-section" id="top">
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
              <span className="eyebrow">Policy details</span>
              <p><strong>Last updated</strong><span>November 29, 2026</span></p>
              <p className="muted">This overview should be checked against the services and settings enabled for your workspace.</p>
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
