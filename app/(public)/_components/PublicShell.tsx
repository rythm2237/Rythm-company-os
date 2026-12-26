"use client";

import { Button } from "@/components/ui/Button";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import RythmBrandLogo from "@/components/brand/RythmBrandLogo";
import GuidedTour from "@/components/public-education/GuidedTour";
import PublicEducationProvider, { usePublicEducation } from "@/components/public-education/PublicEducationProvider";
import { trackPublicExperienceEvent } from "@/lib/analytics/public-events";
import { PUBLIC_NAVIGATION } from "@/lib/public-experience/content";

const NAVIGATION_GROUPS = [
  { label: "Explore", items: PUBLIC_NAVIGATION.filter((item) => ["/product", "/demo", "/solutions", "/templates"].includes(item.href)) },
  { label: "Choose", items: PUBLIC_NAVIGATION.filter((item) => ["/pricing", "/enterprise", "/live-ai-meeting"].includes(item.href)) },
  { label: "Company", items: [{ label: "About", href: "/about" }] },
] as const;

const FOOTER_GROUPS = [
  {
    label: "Explore",
    links: [
      ["Product", "/product"],
      ["Demo", "/demo"],
      ["Pricing", "/pricing"],
      ["Enterprise", "/enterprise"],
      ["Templates", "/templates"],
    ],
  },
  {
    label: "Learn",
    links: [
      ["AI Workforce", "/ai-workforce"],
      ["AI Agents", "/ai-agents-for-business"],
      ["AI Agent Platforms", "/platforms-for-building-company-with-ai-agents"],
      ["How It Works", "/how-it-works"],
      ["Product Architecture", "/product-architecture"],
      ["Use Cases", "/use-cases"],
      ["Startups", "/use-cases/startups"],
      ["Advertising Agencies", "/use-cases/agencies"],
      ["Software Companies", "/use-cases/software-companies"],
      ["Documentation", "/docs"],
      ["Comparisons", "/compare"],
      ["FAQ", "/faq"],
      ["Glossary", "/glossary"],
    ],
  },
  {
    label: "Trust",
    links: [
      ["Trust Center", "/trust"],
      ["Security", "/security"],
      ["AI Transparency", "/ai-transparency"],
      ["Subprocessors", "/subprocessors"],
    ],
  },
  {
    label: "Legal",
    links: [
      ["Legal Notice", "/legal"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Consumer Terms", "/consumer-terms"],
      ["Consumer Rights", "/consumer-rights"],
      ["Withdrawal", "/withdrawal"],
      ["Cookies & Storage", "/cookies"],
      ["DPA", "/dpa"],
      ["Data Requests", "/data-requests"],
    ],
  },
  {
    label: "Help",
    links: [
      ["About", "/about"],
      ["Press", "/press"],
      ["Support", "/support"],
      ["Contact", "/contact"],
      ["Customer sign in", "/login?force=1"],
    ],
  },
] as const;

const NAVIGATION_ICONS: Record<string, string> = {
  "/product": "⌁", "/demo": "✦", "/solutions": "⌘", "/templates": "◇", "/pricing": "€", "/enterprise": "▦", "/live-ai-meeting": "◉", "/about": "i",
};

const GUIDE_ENTRY_DELAY_MS = 3000;

function isRouteActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

type PublicShellProps = Readonly<{ children: React.ReactNode }>;

function PublicShellFrame({ children }: PublicShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const restoreMenuFocus = useRef(false);
  function closeMobileNavigation() {
    restoreMenuFocus.current = true;
    setMobileOpen(false);
  }

  const sidebarRef = useRef<HTMLDivElement>(null);
  const [showGuide, setShowGuide] = useState(false);
  const { copy, locale, tourState, experienceMode, openTour, setExperienceMode } = usePublicEducation();
  const demoRoute = pathname === "/demo";
  const immersive = demoRoute && experienceMode;

  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useLayoutEffect(() => {
    if (!mobileOpen) {
      if (!restoreMenuFocus.current) return;
      restoreMenuFocus.current = false;
      const frame = requestAnimationFrame(() => {
        const trigger = sidebarRef.current?.parentElement?.querySelector<HTMLButtonElement>(".marketing-mobile-header button");
        if (trigger && window.matchMedia("(max-width: 1100px)").matches) trigger.focus({preventScroll:true});
      });
      return () => cancelAnimationFrame(frame);
    }
    const sidebar = sidebarRef.current;
    const shell = sidebar?.parentElement;
    if (!sidebar || !shell) return;
    const media = window.matchMedia("(max-width: 1100px)");
    if (!media.matches) { setMobileOpen(false); return; }
    const outside = [
      ...Array.from(shell.children).filter(element => element !== sidebar && !element.classList.contains("marketing-mobile-backdrop")),
      ...Array.from(document.querySelectorAll(".skip-link")),
    ].filter((element): element is HTMLElement => element instanceof HTMLElement);
    const previous = outside.map(element => ({element, inert: element.inert}));
    outside.forEach(element => { element.inert = true; });
    const focusable = () => Array.from(sidebar.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]'
    )).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
    const focusSidebar = () => {
      const close = sidebar.querySelector<HTMLElement>(".marketing-sidebar-close");
      (close && focusable().includes(close) ? close : focusable()[0] ?? sidebar).focus({preventScroll:true});
      if (!sidebar.contains(document.activeElement)) sidebar.focus({preventScroll:true});
    };
    focusSidebar();
    const focusFrame = requestAnimationFrame(() => { if (!sidebar.contains(document.activeElement)) focusSidebar(); });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); restoreMenuFocus.current = true; setMobileOpen(false); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !sidebar.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !sidebar.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    const resize = () => { if (!media.matches) setMobileOpen(false); };
    document.addEventListener("keydown", handleKey);
    media.addEventListener("change", resize);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKey);
      media.removeEventListener("change", resize);
      previous.forEach(({element, inert}) => { element.inert = inert; });
    };
  }, [mobileOpen]);
  useEffect(() => { if (experienceMode && !demoRoute) setExperienceMode(false); }, [demoRoute, experienceMode, setExperienceMode]);
  useEffect(() => { if (immersive) setMobileOpen(false); }, [immersive]);
  useEffect(() => {
    // The cinematic homepage should remain visible until the visitor asks for help.
    // Its persistent Learn RYTHM launcher still opens the same guided experience.
    if (pathname === "/") {
      setShowGuide(false);
      return;
    }
    const timer = window.setTimeout(() => setShowGuide(true), GUIDE_ENTRY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    // A tour may also be launched directly from the Demo workspace header.
    if (tourState !== "closed") setShowGuide(true);
  }, [tourState]);

  function handleOpenTour() {
    setShowGuide(true);
    openTour();
  }

  return (
    <div className={`marketing-shell${mobileOpen ? " is-navigation-open" : ""}${showGuide && tourState !== "closed" ? " is-guide-open" : ""}${immersive ? " is-experience-mode" : ""}`}>
      <button className="marketing-mobile-backdrop" type="button" tabIndex={-1} aria-hidden="true" aria-label="Close navigation" onClick={closeMobileNavigation} />
      <div ref={sidebarRef} className="marketing-sidebar" id="public-navigation" role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen ? true : undefined} aria-label={mobileOpen ? "Public navigation menu" : undefined} tabIndex={mobileOpen ? -1 : undefined}>
        <div className="marketing-sidebar-topline">
          <Link className="marketing-brand" href="/" aria-label="RYTHM home"><RythmBrandLogo priority variant="inverse" /></Link>
          <Button className="marketing-sidebar-close" type="button" onClick={closeMobileNavigation} aria-label="Close navigation">×</Button>
        </div>
        <nav className="marketing-sidebar-navigation" aria-label="Public navigation">
          {pathname === "/" && mobileOpen && tourState === "closed" && (
            <Button type="button" onClick={() => { setMobileOpen(false); handleOpenTour(); }} lang={locale} dir={copy.direction}>
              {copy.ui.guideLauncherTitle}
            </Button>
          )}
          {NAVIGATION_GROUPS.map((group) => (
            <div className="marketing-nav-group" key={group.label}>
              <p>{group.label}</p>
              {group.items.map((item) => {
                const active = isRouteActive(pathname, item.href);
                return <Link className={active ? "is-active" : undefined} href={item.href} key={item.href} aria-current={active ? "page" : undefined}><span className="marketing-nav-icon" aria-hidden="true">{NAVIGATION_ICONS[item.href]}</span><span>{item.label}</span><i aria-hidden="true" /></Link>;
              })}
            </div>
          ))}
        </nav>
        <div className="marketing-sidebar-footer">
          <div className="marketing-system-state"><i aria-hidden="true" /><span>Public experience</span><strong>Safe to explore</strong></div>
          <div className="marketing-sidebar-actions">
            <Link href="/login?force=1" onClick={() => trackPublicExperienceEvent({ name: "demo_sign_in_clicked", properties: { source: "public_sidebar", locale } })}>Sign in</Link>
            <Link className="marketing-button" href="/pricing" onClick={() => trackPublicExperienceEvent({ name: "demo_get_started_clicked", properties: { source: "public_sidebar", locale } })}>Get Started <span aria-hidden="true">→</span></Link>
          </div>

        </div>
      </div>
      <div className="marketing-stage">
        {!immersive && !demoRoute && tourState === "closed" ? (
          <Button className="marketing-guide-launcher marketing-guide-floating" type="button" onClick={handleOpenTour} dir={copy.direction} lang={locale}>
            <span aria-hidden="true">?</span>
            <span><strong>{copy.ui.guideLauncherTitle}</strong><small>{copy.ui.guideLauncherDetail}</small></span>
          </Button>
        ) : null}
        <header className="marketing-mobile-header">
          <Link className="marketing-brand" href="/" aria-label="RYTHM home"><RythmBrandLogo variant="primary" /></Link>
          <div><Link href="/login?force=1" onClick={() => trackPublicExperienceEvent({ name: "demo_sign_in_clicked", properties: { source: "public_mobile_header", locale } })}>Sign in</Link><Button type="button" aria-expanded={mobileOpen} aria-controls="public-navigation" onClick={() => setMobileOpen(true)}><span>Menu</span><i aria-hidden="true" /><i aria-hidden="true" /></Button></div>
        </header>
        <div className="marketing-page-transition" key={pathname}>{children}</div>
        <footer className="marketing-footer marketing-footer-structured" aria-label="RYTHM public footer">
          <div className="marketing-footer-brand">
            <RythmBrandLogo variant="primary" />
            <p>Governed AI workforces under Human CEO authority.</p>
          </div>
          <nav className="marketing-footer-groups" aria-label="Footer navigation">
            {FOOTER_GROUPS.map((group) => (
              <section className="marketing-footer-group" key={group.label}>
                <h2>{group.label}</h2>
                <div>{group.links.map(([label, href]) => <Link href={href} key={href}>{label}</Link>)}</div>
              </section>
            ))}
          </nav>
          <div className="marketing-footer-bottom">
            <span>© 2026 RYTHM Company OS</span>
            <span>Human authority · governed AI · privacy by design</span>
          </div>
        </footer>
      </div>
      {showGuide ? <GuidedTour /> : null}
    </div>
  );
}

export default function PublicShell({ children }: PublicShellProps) {
  return <PublicEducationProvider><PublicShellFrame>{children}</PublicShellFrame></PublicEducationProvider>;
}
