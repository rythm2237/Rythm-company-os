"use client";

import { Button } from "@/components/ui/Button";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import RythmBrandMark from "@/components/brand/RythmBrandMark";
import { trackPublicExperienceEvent } from "@/lib/analytics/public-events";
import { TOUR_STEPS } from "@/lib/public-education/types";
import LanguageSelector from "./LanguageSelector";
import {
  getActiveTourStep,
  getSuggestedLanguageLabel,
  usePublicEducation,
} from "./PublicEducationProvider";

function formatTemplate(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    template,
  );
}

type SpotlightRect = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

function intersectionArea(
  first: { top: number; right: number; bottom: number; left: number },
  second: { top: number; right: number; bottom: number; left: number },
) {
  const width = Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left));
  const height = Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
  return width * height;
}

/**
 * The tour is a compact floating guide, not a third workspace column.
 * Prefer a viewport corner clear of the highlighted content and toolbar.
 * Never squeeze DemoWorkspace or render over the public sidebar.
 */
function getGuidePosition(target: DOMRect, dialog: DOMRect): CSSProperties {
  const margin = 20;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const sidebar = viewportWidth > 1100
    ? document.querySelector<HTMLElement>(".marketing-sidebar")?.getBoundingClientRect()
    : null;
  const minimumLeft = (sidebar?.right ?? 0) + margin;
  const left = clamp(viewportWidth - dialog.width - margin, minimumLeft, viewportWidth - dialog.width - margin);
  const upperTop = Math.min(96, Math.max(margin, viewportHeight - dialog.height - margin));
  const lowerTop = Math.max(margin, viewportHeight - dialog.height - margin);
  const toolbar = document.querySelector<HTMLElement>(".demo-education-toolbar")?.getBoundingClientRect();
  const paddedTarget = {
    top: target.top - 14,
    right: target.right + 14,
    bottom: target.bottom + 14,
    left: target.left - 14,
  };

  const candidates = [upperTop, lowerTop].map((top, index) => {
    const rectangle = { top, left, right: left + dialog.width, bottom: top + dialog.height };
    const targetOverlap = intersectionArea(rectangle, paddedTarget);
    const toolbarOverlap = toolbar ? intersectionArea(rectangle, toolbar) : 0;
    return { top, score: targetOverlap * 100 + toolbarOverlap * 20 + index };
  });
  candidates.sort((first, second) => first.score - second.score);
  return { top: candidates[0].top, left, right: "auto", bottom: "auto" };
}

export default function GuidedTour() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    ready,
    copy,
    locale,
    suggestedLocale,
    acceptSuggestedLocale,
    tourState,
    tourStep,
    experienceMode,
    setTourStep,
    startTour,
    dismissTour,
    completeTour,
  } = usePublicEducation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const lastStepEventRef = useRef<string | null>(null);
  const [dialogPosition, setDialogPosition] = useState<CSSProperties | undefined>();
  const [spotlightRect, setSpotlightRect] = useState<SpotlightRect | null>(null);
  const activeDefinition = getActiveTourStep(tourStep);
  const activeCopy = copy.tour[activeDefinition.id];
  const nextArrow = copy.direction === "rtl" ? "←" : "→";
  const backArrow = copy.direction === "rtl" ? "→" : "←";
  const numberFormatter = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 2 });

  useEffect(() => {
    if (tourState === "active" && pathname !== "/demo") router.push("/demo");
  }, [pathname, router, tourState]);

  // A launcher can unmount when the prompt opens or the tour moves into Demo.
  // Do not move focus on an ordinary first visit; restore it only after an open tour.
  useLayoutEffect(() => {
    if (!ready) return;
    if (tourState !== "closed") {
      if (!returnFocusRef.current) returnFocusRef.current = document.activeElement as HTMLElement | null;
      return;
    }
    const previous = returnFocusRef.current;
    returnFocusRef.current = null;
    if (!previous) return;
    const restoreFrame = requestAnimationFrame(() => {
      const visible = (element: HTMLElement) => element.isConnected && !element.closest("[inert]") && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
      const launchers = Array.from(document.querySelectorAll<HTMLElement>(".demo-guide-entry, .marketing-guide-launcher, .demo-education-toolbar button"));
      const target = previous !== document.body && visible(previous) ? previous : launchers.find(visible);
      if (target) target.focus({preventScroll:true});
      else {
        const main = document.querySelector<HTMLElement>("main");
        if (main) { main.setAttribute("tabindex","-1"); main.focus({preventScroll:true}); }
      }
    });
    return () => cancelAnimationFrame(restoreFrame);
  }, [ready, tourState]);

  useLayoutEffect(() => {
    if (!ready || tourState === "closed") return;
    const currentDialog = dialogRef.current;
    if (!currentDialog) return;
    const dialog: HTMLDivElement = currentDialog;
    const outside = [
      ...Array.from(dialog.parentElement?.querySelectorAll<HTMLElement>(":scope > .marketing-stage, :scope > .marketing-sidebar, :scope > .marketing-mobile-backdrop") ?? []),
      ...Array.from(document.querySelectorAll<HTMLElement>(".skip-link")),
    ];
    const previous = outside.map(element => ({element,inert:element.inert}));
    outside.forEach(element => { element.inert = true; });
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      "button:not([disabled]), a[href], select:not([disabled]), [tabindex]",
    )).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
    dialog.focus({preventScroll:true});
    const focusFrame = requestAnimationFrame(() => {
      if (!dialog.contains(document.activeElement)) dialog.focus({preventScroll:true});
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissTour();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) { event.preventDefault(); return; }
      const atDialog = document.activeElement === dialog || !dialog.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || atDialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || atDialog)) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", handleKeyDown);
      previous.forEach(({element,inert}) => { element.inert = inert; });
    };
  }, [dismissTour, ready, tourState]);

  useEffect(() => {
    if (tourState !== "active") {
      lastStepEventRef.current = null;
      return;
    }
    const signature = `${tourStep}:${activeDefinition.id}:${locale}`;
    if (lastStepEventRef.current === signature) return;
    lastStepEventRef.current = signature;
    trackPublicExperienceEvent({
      name: "tour_step_viewed",
      properties: { locale, step: tourStep + 1, step_id: activeDefinition.id },
    });
  }, [activeDefinition.id, locale, tourState, tourStep]);

  useEffect(() => {
    document.querySelectorAll(".is-guide-target").forEach((element) => element.classList.remove("is-guide-target"));
    setSpotlightRect(null);
    setDialogPosition(undefined);

    if (tourState === "prompt" && pathname === "/") {
      const target = document.querySelector<HTMLElement>(".hero-system-card");
      if (!target) return;
      const promptTarget = target;

      const previousVisibility = promptTarget.style.visibility;
      const previousPointerEvents = promptTarget.style.pointerEvents;
      const previousAriaHidden = promptTarget.getAttribute("aria-hidden");
      let frame = 0;

      function restoreTarget() {
        promptTarget.style.visibility = previousVisibility;
        promptTarget.style.pointerEvents = previousPointerEvents;
        if (previousAriaHidden === null) promptTarget.removeAttribute("aria-hidden");
        else promptTarget.setAttribute("aria-hidden", previousAriaHidden);
      }

      function syncPromptPosition() {
        if (!dialogRef.current) return;

        if (window.innerWidth <= 900) {
          restoreTarget();
          setDialogPosition(undefined);
          return;
        }

        const targetRect = promptTarget.getBoundingClientRect();
        const dialogRect = dialogRef.current.getBoundingClientRect();
        const margin = 16;
        const left = clamp(
          targetRect.left + ((targetRect.width - dialogRect.width) / 2),
          margin,
          window.innerWidth - dialogRect.width - margin,
        );
        const top = clamp(
          targetRect.top + ((targetRect.height - dialogRect.height) / 2),
          margin,
          window.innerHeight - dialogRect.height - margin,
        );

        promptTarget.style.visibility = "hidden";
        promptTarget.style.pointerEvents = "none";
        promptTarget.setAttribute("aria-hidden", "true");
        setDialogPosition({ top, left, right: "auto", bottom: "auto" });
      }

      frame = window.requestAnimationFrame(syncPromptPosition);
      window.addEventListener("resize", syncPromptPosition);
      window.addEventListener("scroll", syncPromptPosition, true);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("resize", syncPromptPosition);
        window.removeEventListener("scroll", syncPromptPosition, true);
        restoreTarget();
      };
    }

    if (tourState !== "active" || pathname !== "/demo") return;

    let frame = 0;
    let attempts = 0;
    let target: HTMLElement | null = null;
    const timers: number[] = [];
    const dialogResizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => window.requestAnimationFrame(syncFloatingElements))
      : null;
    if (dialogRef.current) dialogResizeObserver?.observe(dialogRef.current);

    function syncFloatingElements() {
      if (!target || !dialogRef.current) return;
      const rect = target.getBoundingClientRect();
      const padding = 9;
      setSpotlightRect({
        top: clamp(rect.top - padding, 0, window.innerHeight),
        right: clamp(rect.right + padding, 0, window.innerWidth),
        bottom: clamp(rect.bottom + padding, 0, window.innerHeight),
        left: clamp(rect.left - padding, 0, window.innerWidth),
      });
      setDialogPosition(getGuidePosition(rect, dialogRef.current.getBoundingClientRect()));
    }

    function findTarget() {
      target = document.querySelector<HTMLElement>(`[data-tour-id="${activeDefinition.target}"]`);
      if (!target && attempts < 24) {
        attempts += 1;
        frame = window.requestAnimationFrame(findTarget);
        return;
      }
      target?.classList.add("is-guide-target");
      target?.scrollIntoView({
        block: "start",
        inline: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
      frame = window.requestAnimationFrame(syncFloatingElements);
      timers.push(window.setTimeout(syncFloatingElements, 240));
      timers.push(window.setTimeout(syncFloatingElements, 560));
    }

    findTarget();
    window.addEventListener("resize", syncFloatingElements);
    window.addEventListener("scroll", syncFloatingElements, true);
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      dialogResizeObserver?.disconnect();
      window.removeEventListener("resize", syncFloatingElements);
      window.removeEventListener("scroll", syncFloatingElements, true);
      target?.classList.remove("is-guide-target");
    };
  }, [activeDefinition.target, experienceMode, locale, pathname, tourState]);

  if (!ready || tourState === "closed") return null;

  const close = dismissTour;

  return (
    <>
      <button
        className={`marketing-guide-scrim${tourState === "active" && spotlightRect ? " has-spotlight" : ""}`}
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={close}
      />
      {tourState === "active" && spotlightRect ? (
        <div className="marketing-guide-spotlight-mask" aria-hidden="true">
          <span style={{ inset: `0 0 auto 0`, height: spotlightRect.top }} />
          <span style={{ inset: `${spotlightRect.bottom}px 0 0 0` }} />
          <span style={{ top: spotlightRect.top, left: 0, width: spotlightRect.left, height: spotlightRect.bottom - spotlightRect.top }} />
          <span style={{ top: spotlightRect.top, right: 0, width: window.innerWidth - spotlightRect.right, height: spotlightRect.bottom - spotlightRect.top }} />
        </div>
      ) : null}
      <div
        className={`marketing-guide-dialog is-${tourState}`}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marketing-guide-title"
        dir={copy.direction}
        lang={locale}
        tabIndex={-1}
        style={dialogPosition}
      >
        <Button className="marketing-guide-close" type="button" onClick={close} aria-label={copy.ui.close}>×</Button>

        {tourState === "prompt" ? (
          <>
            <div className="marketing-guide-orbit" aria-hidden="true"><span><RythmBrandMark variant="inverse" /></span><i /><i /></div>
            <p className="marketing-kicker">{copy.ui.optionalDuration}</p>
            <h2 id="marketing-guide-title">{copy.ui.promptTitle}</h2>
            <p>{copy.ui.promptDescription}</p>
            {suggestedLocale ? (
              <Button className="education-language-suggestion" type="button" onClick={() =>acceptSuggestedLocale()}>
                {formatTemplate(copy.ui.detectedLanguage, { language: getSuggestedLanguageLabel(suggestedLocale) })}
              </Button>
            ) : null}
            <LanguageSelector />
            <div className="marketing-guide-actions">
              <Button className="marketing-secondary-button" type="button" onClick={dismissTour}>{copy.ui.notNow}</Button>
              <Button className="marketing-button" type="button" onClick={startTour}>{copy.ui.startTour} <span aria-hidden="true">{nextArrow}</span></Button>
            </div>
          </>
        ) : null}

        {tourState === "active" ? (
          <>
            <div
              className="marketing-guide-progress"
              role="progressbar"
              aria-label={formatTemplate(copy.ui.stepProgress, {
                current: numberFormatter.format(tourStep + 1),
                total: numberFormatter.format(TOUR_STEPS.length),
              })}
              aria-valuemin={1}
              aria-valuemax={TOUR_STEPS.length}
              aria-valuenow={tourStep + 1}
            >
              <span aria-hidden="true">{numberFormatter.format(tourStep + 1)}</span>
              <div aria-hidden="true" style={{ gridTemplateColumns: `repeat(${TOUR_STEPS.length}, 1fr)` }}>
                {TOUR_STEPS.map((step, index) => <i className={index <= tourStep ? "is-complete" : undefined} key={step.id} />)}
              </div>
              <small aria-hidden="true">{numberFormatter.format(TOUR_STEPS.length)}</small>
            </div>
                        <p className="marketing-kicker">{activeCopy.eyebrow}</p>
            <h2 id="marketing-guide-title">{activeCopy.title}</h2>
            <p>{activeCopy.description}</p>
            <div className="marketing-guide-actions">
              <Button className="marketing-guide-skip" type="button" onClick={dismissTour}>{copy.ui.skipTour}</Button>
              <div>
                {tourStep > 0 ? (
                  <Button className="marketing-secondary-button" type="button" onClick={() => setTourStep((step) => step - 1)}>
                    <span aria-hidden="true">{backArrow}</span> {copy.ui.back}
                  </Button>
                ) : null}
                {tourStep < TOUR_STEPS.length - 1 ? (
                  <Button className="marketing-button" type="button" onClick={() => setTourStep((step) => step + 1)}>
                    {copy.ui.next} <span aria-hidden="true">{nextArrow}</span>
                  </Button>
                ) : (
                  <Button className="marketing-button" type="button" onClick={completeTour}>{copy.ui.finish} <span aria-hidden="true">✓</span></Button>
                )}
              </div>
            </div>
          </>
        ) : null}

      </div>
    </>
  );
}
