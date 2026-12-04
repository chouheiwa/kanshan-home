"use client";

// Zero-dependency IntersectionObserver scroll-reveal hook.
// Safe by default: immediately reveals under prefers-reduced-motion, without IO support,
// or after a generous safety timeout so content is NEVER trapped at opacity: 0.
import { useEffect, useRef, useState } from "react";

export function useScrollReveal<T extends HTMLElement = HTMLElement>(options?: {
  threshold?: number;
  rootMargin?: string;
  fallbackMs?: number;
}) {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    // Immediate visibility check if already in or above viewport
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        threshold: options?.threshold ?? 0.06,
        rootMargin: options?.rootMargin ?? "0px 0px -24px 0px",
      },
    );

    observer.observe(el);

    const fallback = window.setTimeout(() => {
      setVisible(true);
      observer.disconnect();
    }, options?.fallbackMs ?? 1400);

    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
    };
  }, [options?.threshold, options?.rootMargin, options?.fallbackMs]);

  return { ref, visible };
}
