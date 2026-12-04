"use client";

import { Button } from "@/components/ui/Button";
import { SignOutForm } from "@/components/auth/SignOutForm";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import RythmBrandLogo from "@/components/brand/RythmBrandLogo";

const groups = [
  { label: "Workspace", items: [
    { label: "Home", href: "/home", icon: "⌂" },
    { label: "My AI Company", href: "/company", icon: "▣" },
    { label: "Customers", href: "/crm", icon: "♧" },
    { label: "Projects", href: "/projects", icon: "◇" },
    { label: "Meetings", href: "/meetings", icon: "◉" },
    { label: "Inbox", href: "/inbox", icon: "✉" },
  ]},
  { label: "Manage", items: [{ label: "Reports", href: "/reports", icon: "▥" }, { label: "Billing", href: "/billing", icon: "▤" }, { label: "Settings", href: "/settings", icon: "⚙" }] },
  { label: "Platform", items: [{ label: "Admin", href: "/admin", icon: "◆" }] },
] as const;

const legacySections: Record<string, string[]> = {
  "/home": ["/command-center", "/ai"],
  "/inbox": ["/attention", "/approvals", "/decisions"],
  "/company": ["/agents", "/studio/agents", "/studio/templates", "/studio/builder", "/company-library"],
  "/reports": ["/executive-review", "/finance", "/operations", "/agency/seo", "/evaluations"],
  "/settings": ["/integrations", "/notifications"],
};

const productLabel: Record<string, string> = { ready_company: "Ready Company", custom_company: "Custom Company", company_studio: "Company Studio" };
const DESKTOP_NAV_STORAGE_KEY = "rythm_workspace_nav_collapsed";

type Props = {
  access: { active: boolean; agentStudio: boolean; templates: boolean; companyBuilder: boolean; companyLaunch: boolean; platformAdmin: boolean };
  organization: { activeOrganizationId: string; activeOrganizationName: string; activeRole: string; userName: string; userEmail?: string; productCode?: string | null; entitlementStatus?: string | null; organizations: Array<{ id: string; name: string; role: string }> } | null;
};

function isRouteActive(pathname: string, href: string) {
  if (pathname === href || pathname.startsWith(`${href}/`)) return true;
  if (href === "/admin" && pathname.startsWith("/admin/")) return true;
  return (legacySections[href] ?? []).some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function canShowItem(href: string, access: Props["access"]) {
  if (href.startsWith("/admin")) return access.platformAdmin;
  if (href === "/studio/agents") return access.agentStudio;
  if (href === "/studio/templates") return access.templates;
  if (href === "/studio/builder") return access.companyBuilder;
  if (href === "/company/launch") return access.companyLaunch;
  return true;
}

function isAIWorkspacePath(pathname: string) {
  return pathname === "/ai" || pathname.startsWith("/ai/");
}

export default function ProductNav({ access, organization }: Props) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const restoreMenuFocus = useRef(false);
  function closeMobileNavigation() {
    restoreMenuFocus.current = true;
    setMobileOpen(false);
  }

  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [desktopPreferenceLoaded, setDesktopPreferenceLoaded] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const navigationRef = useRef<HTMLDivElement>(null);
  const aiAutoCollapseActive = useRef(false);
  const preAiCollapsedPreference = useRef(false);

  useEffect(() => setMobileOpen(false), [pathname]);
  useLayoutEffect(() => {
    if (!mobileOpen) {
      if (!restoreMenuFocus.current) return;
      restoreMenuFocus.current = false;
      const frame = requestAnimationFrame(() => {
        const trigger = navigationRef.current?.querySelector<HTMLButtonElement>(".app-mobile-header button");
        if (trigger && window.matchMedia("(max-width: 1100px)").matches) trigger.focus({preventScroll:true});
      });
      return () => cancelAnimationFrame(frame);
    }
    const drawer = drawerRef.current;
    const navigation = navigationRef.current;
    if (!drawer || !navigation) return;
    const media = window.matchMedia("(max-width: 1100px)");
    if (!media.matches) { setMobileOpen(false); return; }
    const focusable = () => Array.from(drawer.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]'
    )).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
    const outside = [
      ...Array.from(navigation.parentElement?.children ?? []).filter(element => element !== navigation),
      ...Array.from(navigation.querySelectorAll(".app-mobile-header, .app-mobile-bottom")),
      ...Array.from(document.querySelectorAll(".skip-link")),
    ].filter((element): element is HTMLElement => element instanceof HTMLElement);
    const previous = outside.map(element => ({element, inert: element.inert}));
    outside.forEach(element => { element.inert = true; });
    const focusDrawer = () => {
      const close = drawer.querySelector<HTMLElement>(".product-nav-close");
      // Prefer a named visible action; the focusable dialog is a safe fallback.
      const target = close && focusable().includes(close) ? close : focusable()[0] ?? drawer;
      target.focus({preventScroll:true});
      if (!drawer.contains(document.activeElement)) drawer.focus({preventScroll:true});
    };
    focusDrawer();
    const focusFrame = requestAnimationFrame(() => { if (!drawer.contains(document.activeElement)) focusDrawer(); });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); restoreMenuFocus.current = true; setMobileOpen(false); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    const handleResize = () => { if (!media.matches) setMobileOpen(false); };
    document.addEventListener("keydown", handleKey);
    media.addEventListener("change", handleResize);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKey);
      media.removeEventListener("change", handleResize);
      previous.forEach(({element, inert}) => { element.inert = inert; });
    };
  }, [mobileOpen]);
  useEffect(() => {
    try {
      const storedCollapsed = window.localStorage.getItem(DESKTOP_NAV_STORAGE_KEY) === "1";
      preAiCollapsedPreference.current = storedCollapsed;
      if (isAIWorkspacePath(pathname)) {
        aiAutoCollapseActive.current = true;
        setDesktopCollapsed(true);
      } else {
        setDesktopCollapsed(storedCollapsed);
      }
    } catch {
      preAiCollapsedPreference.current = false;
      if (isAIWorkspacePath(pathname)) {
        aiAutoCollapseActive.current = true;
        setDesktopCollapsed(true);
      } else {
        setDesktopCollapsed(false);
      }
    } finally {
      setDesktopPreferenceLoaded(true);
    }
  }, []);
  useEffect(() => {
    if (!desktopPreferenceLoaded) return;
    const inAIWorkspace = isAIWorkspacePath(pathname);
    if (inAIWorkspace && !aiAutoCollapseActive.current) {
      preAiCollapsedPreference.current = desktopCollapsed;
      aiAutoCollapseActive.current = true;
      setDesktopCollapsed(true);
      return;
    }
    if (!inAIWorkspace && aiAutoCollapseActive.current) {
      aiAutoCollapseActive.current = false;
      setDesktopCollapsed(preAiCollapsedPreference.current);
    }
  }, [desktopCollapsed, desktopPreferenceLoaded, pathname]);
  useEffect(() => {
    if (!desktopPreferenceLoaded) return;
    document.documentElement.classList.toggle("rythm-nav-collapsed", desktopCollapsed);
    if (!aiAutoCollapseActive.current) {
      preAiCollapsedPreference.current = desktopCollapsed;
      try { window.localStorage.setItem(DESKTOP_NAV_STORAGE_KEY, desktopCollapsed ? "1" : "0"); } catch { /* storage may be unavailable */ }
    }
    return () => document.documentElement.classList.remove("rythm-nav-collapsed");
  }, [desktopCollapsed, desktopPreferenceLoaded]);

  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => canShowItem(item.href, access)) })).filter((group) => group.items.length > 0);

  return <div ref={navigationRef} className={`app-navigation${mobileOpen ? " is-open" : ""}${desktopCollapsed ? " is-desktop-collapsed" : ""}`}>
    <button className="app-nav-backdrop" type="button" tabIndex={-1} aria-hidden="true" aria-label="Close workspace navigation" onClick={closeMobileNavigation} />
    <div ref={drawerRef} className="product-nav" id="workspace-navigation" role={mobileOpen ? "dialog" : "navigation"} aria-modal={mobileOpen ? true : undefined} aria-label="RYTHM workspace navigation" tabIndex={mobileOpen ? -1 : undefined}>
      <div className="product-nav-inner" role={mobileOpen ? "navigation" : undefined} aria-label={mobileOpen ? "Workspace links" : undefined}>
        <div className="product-nav-topline">
          <Link className="product-brand" href="/home" aria-label="RYTHM Home">
            <RythmBrandLogo className="product-brand-full" priority variant="inverse" />
            <Image className="product-brand-compact" src="/brand/mark-inverse.svg" width={38} height={38} alt="RYTHM" priority />
          </Link>
          <Button iconOnly className="product-nav-collapse" type="button" aria-label={desktopCollapsed ? "Expand workspace navigation" : "Collapse workspace navigation"} aria-pressed={desktopCollapsed} title={desktopCollapsed ? "Expand navigation" : "Collapse navigation"} onClick={() => setDesktopCollapsed(value => !value)}>{desktopCollapsed ? "›" : "‹"}</Button>
          <Button iconOnly className="product-nav-close" type="button" onClick={closeMobileNavigation} aria-label="Close navigation">×</Button>
        </div>
        <div className="product-nav-groups">{visibleGroups.map((group) => <div className="product-nav-group" key={group.label}>{group.label ? <span className="product-nav-label">{group.label}</span> : null}<div className="product-nav-links">{group.items.map((item) => { const active = isRouteActive(pathname, item.href); return <Link key={item.href} href={item.href} aria-label={item.label} title={desktopCollapsed ? item.label : undefined} className={active ? "product-nav-link is-active" : "product-nav-link"} aria-current={active ? "page" : undefined}><span className="product-nav-icon" aria-hidden="true">{item.icon}</span><span className="product-nav-text">{item.label}</span><i aria-hidden="true" /></Link>; })}</div></div>)}</div>
        <div className="product-nav-footer">
          {organization ? <section className="workspace-context-card" aria-label="Active organization context" title={desktopCollapsed ? `${organization.activeOrganizationName} · ${organization.userName} · ${organization.activeRole}` : undefined}><div className="workspace-context-heading"><span className="workspace-context-avatar" aria-hidden="true">{organization.activeOrganizationName.slice(0, 1).toUpperCase()}</span><span className="workspace-context-copy"><strong>{organization.activeOrganizationName}</strong><small>{organization.userName} · {organization.activeRole}</small></span></div><div className="workspace-context-meta"><span>{organization.productCode ? productLabel[organization.productCode] ?? organization.productCode : "Workspace"}</span><span className={`workspace-status workspace-status-${organization.entitlementStatus ?? "unavailable"}`}><i aria-hidden="true" />{organization.entitlementStatus ?? "Not provisioned"}</span></div>{organization.organizations.length > 1 ? <form action="/organization-context/switch" method="post" className="workspace-switcher"><label><span className="sr-only">Active company</span><select name="organizationId" key={organization.activeOrganizationId} defaultValue={organization.activeOrganizationId} aria-label="Active company">{organization.organizations.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.role}</option>)}</select></label><Button type="submit">Switch</Button></form> : null}</section> : null}
          <Link className="product-onboarding-link" href={access.active ? "/onboarding" : "/activation"} title={desktopCollapsed ? (access.active ? "Workspace guide" : "Activation required") : undefined}><span aria-hidden="true">?</span><span className="product-onboarding-copy"><strong>{access.active ? "Workspace guide" : "Activation required"}</strong><small>{access.active ? "Review the operating flow" : "Commercial tools remain locked"}</small></span></Link>
          <div className="workspace-system-state"><i aria-hidden="true" /><span>Tenant isolated</span><strong>{access.platformAdmin ? "Platform admin" : access.active ? "Entitlement active" : "Fail-closed"}</strong></div>
          <SignOutForm className="product-signout" title={desktopCollapsed ? "Sign out" : undefined}/>
        </div>
      </div>
    </div>
    <nav className="app-mobile-bottom" aria-label="Mobile workspace navigation">{groups[0].items.filter(item => ["/home", "/company", "/crm", "/projects"].includes(item.href)).map(item => <Link key={item.href} href={item.href} aria-current={isRouteActive(pathname, item.href) ? "page" : undefined}><span aria-hidden="true">{item.icon}</span><small>{item.label === "My AI Company" ? "Company" : item.label}</small></Link>)}<Link href="/more" aria-current={(["/more", "/settings", "/reports", "/meetings", "/billing", "/inbox"].some(route => isRouteActive(pathname, route))) ? "page" : undefined}><span aria-hidden="true">•••</span><small>More</small></Link></nav>
    <header className="app-mobile-header"><Link className="product-brand" href="/home" aria-label="RYTHM Home"><RythmBrandLogo variant="primary" /></Link><Button type="button" aria-expanded={mobileOpen} aria-controls="workspace-navigation" onClick={() => setMobileOpen(true)}><span>Menu</span><i aria-hidden="true" /><i aria-hidden="true" /></Button></header>
  </div>;
}
