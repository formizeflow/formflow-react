"use client";
/**
 * React bindings for public/embed.js. SSR-safe: nothing touches `window` during render; the script loads once on demand.
 * Types for the underlying SDK live in ../embed/types.d.ts.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import type { EmbedMode, EmbedOptions, EmbedWidget } from "./embed-types";

type Common = Omit<EmbedOptions, "mode">;
export type FormFlowEmbedProps = Common & {
  /** Form slug (the part after /f/). */
  slug: string;
  /** Instance origin, e.g. https://forms.example.com. Defaults to NEXT_PUBLIC_FORMFLOW_URL, then the page origin. */
  baseUrl?: string;
  mode?: EmbedMode;
  className?: string;
  style?: CSSProperties;
  /** Filled with the live widget (and cleared on unmount): call `widgetRef.current?.setErrors(...)` / `setValues(...)` after your own checks. */
  widgetRef?: { current: EmbedWidget | undefined };
};

const scriptPromises = new Map<string, Promise<void>>();

/** Loads `<baseUrl>/embed-js/latest` once (auto-init disabled; React owns the widgets). Resolves immediately if already present. */
export function loadFormFlowScript(baseUrl: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.FormFlow) return Promise.resolve();
  let p = scriptPromises.get(baseUrl);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `${baseUrl.replace(/\/$/, "")}/embed-js/latest`;
      s.async = true;
      s.setAttribute("data-auto-init", "false");
      s.onload = () => resolve();
      s.onerror = () => { scriptPromises.delete(baseUrl); reject(new Error("FormFlow: could not load embed.js")); };
      document.head.appendChild(s);
    });
    scriptPromises.set(baseUrl, p);
  }
  return p;
}

const defaultBase = () => (typeof process !== "undefined" ? process.env.NEXT_PUBLIC_FORMFLOW_URL : undefined) ?? (typeof window !== "undefined" ? window.location.origin : "");

export function FormFlowEmbed({ slug, baseUrl, mode = "inline", className, style, widgetRef: outRef, ...opts }: FormFlowEmbedProps) {
  const host = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<EmbedWidget | undefined>(undefined);
  // every callback goes through this ref, so a new function each render is always the one called and never rebuilds the widget
  const cb = useRef(opts);
  useLayoutEffect(() => { cb.current = opts; });
  const base = baseUrl ?? defaultBase();
  // attributes and colorScheme change while the form is open: they are pushed, not part of what rebuilds it
  const { onReady: _a, onSubmit: _b, onProgress: _c, onError: _d, onClose: _e, onSkip: _f, onRedirect: _g, onHoldout: _h, onRequest: _i, onAnswer: _j, onEvent: _l2, onAssigned: _k, onStepEnter: _l, onUpload: _m, onNav: _n, onBeforeSubmit, onStepComplete, attributes, colorScheme, ...structuralOpts } = opts;
  const structural = JSON.stringify(structuralOpts) + (onBeforeSubmit ? "+bs" : "") + (onStepComplete ? "+sc" : ""); // having a verdict handler changes the address, so it rebuilds; a new function each render does not
  const attrKey = JSON.stringify(attributes ?? {});
  const sentAttrs = useRef<Record<string, string | number | boolean>>(attributes ?? {});

  useEffect(() => {
    let widget: EmbedWidget | undefined;
    let cancelled = false;
    const el = host.current;
    if (!el) return;
    loadFormFlowScript(base).then(() => {
      if (cancelled || !window.FormFlow) return;
      widget = window.FormFlow.createWidget(el, slug, {
        ...cb.current, mode, baseUrl: base,
        onReady: (d) => cb.current.onReady?.(d),
        onAssigned: cb.current.onAssigned ? (d) => cb.current.onAssigned?.(d) : undefined,
        onSubmit: (d) => cb.current.onSubmit?.(d),
        onProgress: (d) => cb.current.onProgress?.(d),
        onError: (d) => cb.current.onError?.(d), // includes { code: "load_timeout" }
        onClose: () => cb.current.onClose?.(),
        onSkip: (d) => cb.current.onSkip?.(d),
        onRedirect: cb.current.onRedirect ? (d) => cb.current.onRedirect?.(d) : undefined, // without a handler the widget follows the address itself
        onHoldout: cb.current.onHoldout ? (d) => cb.current.onHoldout?.(d) : undefined, // without a handler the widget removes itself
        onRequest: cb.current.onRequest ? (r) => cb.current.onRequest?.(r) : undefined,
        onStepEnter: cb.current.onStepEnter ? (id, i) => cb.current.onStepEnter?.(id, i) : undefined,
        onUpload: cb.current.onUpload ? (f) => cb.current.onUpload!(f) : undefined,
        onAnswer: (d) => cb.current.onAnswer?.(d),
        onBeforeSubmit: cb.current.onBeforeSubmit ? (a) => cb.current.onBeforeSubmit!(a) : undefined,
        onStepComplete: cb.current.onStepComplete ? (id, a) => cb.current.onStepComplete!(id, a) : undefined,
        onEvent: (d) => cb.current.onEvent?.(d),
        onNav: (d) => cb.current.onNav?.(d),
        onHeightSettled: (d) => cb.current.onHeightSettled?.(d),
        onHostHeightClamped: (d) => cb.current.onHostHeightClamped?.(d),
      });
      widgetRef.current = widget; if (outRef) outRef.current = widget;
    }).catch((e: unknown) => cb.current.onError?.({ message: e instanceof Error ? e.message : "load failed" }));
    return () => { cancelled = true; widgetRef.current = undefined; if (outRef) outRef.current = undefined; widget?.destroy(); };
  }, [slug, mode, base, structural]);

  useEffect(() => {
    const next = attributes ?? {}, prev = sentAttrs.current;
    const patch: Record<string, string | number | boolean | null> = { ...next };
    for (const k of Object.keys(prev)) if (!(k in next)) patch[k] = null;
    sentAttrs.current = next;
    if (Object.keys(patch).some((k) => prev[k] !== patch[k])) widgetRef.current?.setAttributes(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attrKey]);
  const firstScheme = useRef(colorScheme);
  useEffect(() => {
    if (colorScheme && colorScheme !== firstScheme.current) widgetRef.current?.setColorScheme(colorScheme);
    firstScheme.current = colorScheme;
  }, [colorScheme]);

  return <div ref={host} className={className} style={style} data-formflow-react="" />;
}

/** Imperative control for popups: `const { open, close, ready } = useFormFlow()`. */
export function useFormFlow(o: { baseUrl?: string } = {}) {
  const base = o.baseUrl ?? defaultBase();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadFormFlowScript(base).then(() => { if (alive) setReady(true); }).catch(() => undefined);
    return () => { alive = false; };
  }, [base]);
  const open = useCallback((slug: string, opts: EmbedOptions = {}) => {
    if (!window.FormFlow) throw new Error("FormFlow embed script is not loaded yet; check `ready`");
    return window.FormFlow.open(slug, { baseUrl: base, ...opts });
  }, [base]);
  const close = useCallback(() => window.FormFlow?.close(), []);
  return useMemo(() => ({ open, close, ready }), [open, close, ready]);
}

export type FormFlowPopupButtonProps = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onError" | "title"> & {
  slug: string; baseUrl?: string; mode?: Exclude<EmbedMode, "inline">; children?: ReactNode;
};

/** A normal <button> (style it yourself) that opens the form as a popup, slider, modal... */
export function FormFlowPopupButton(props: FormFlowPopupButtonProps) {
  const { slug, baseUrl, mode = "popup", children, onClick, prefill, hidden, hiddenSignature, styles, title, passQueryParams, transitiveSearchParams, autoClose, prefillFromUrl, prefillFromDataLayer, autoResize, locale, consent, onRedirect, onSkip, skippable, returnUrl, atlasToken, test, uid, uidSignature, onReady, onAssigned, onSubmit, onProgress, onError, onClose, onHoldout, onRequest, onAnswer, onEvent, onStepEnter, onUpload, attributes, colorScheme, startAt, channel, loadTimeoutMs, buttonText: _bt, launcher: _l, trigger: _t, ...rest } = props;
  const ff = useFormFlow({ baseUrl });
  return (
    <button type="button" {...rest} aria-haspopup="dialog" disabled={rest.disabled || !ff.ready}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) ff.open(slug, { mode, prefill, hidden, hiddenSignature, styles, title, passQueryParams, transitiveSearchParams, autoClose, prefillFromUrl, prefillFromDataLayer, autoResize, locale, consent, onRedirect, onSkip, skippable, returnUrl, atlasToken, test, uid, uidSignature, onReady, onAssigned, onSubmit, onProgress, onError, onClose, onHoldout, onRequest, onAnswer, onEvent, onStepEnter, onUpload, attributes, colorScheme, startAt, channel, loadTimeoutMs });
      }}>
      {children ?? "Open form"}
    </button>
  );
}

export type { EmbedMode, EmbedOptions, EmbedWidget };
