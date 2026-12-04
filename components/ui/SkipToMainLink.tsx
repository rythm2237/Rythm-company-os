"use client";

import type { MouseEvent } from "react";

export default function SkipToMainLink({ label }: { label: string }) {
  function skip(event: MouseEvent<HTMLAnchorElement>) {
    const target = Array.from(document.querySelectorAll<HTMLElement>("main, [role='main']"))
      .find(element => element.getClientRects().length > 0 && !element.closest("[inert]"))
      ?? document.getElementById("main-content");
    if (!target) return;
    event.preventDefault();
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start",behavior:"instant"});
  }
  return <a className="skip-link" href="#main-content" onClick={skip}>{label}</a>;
}
