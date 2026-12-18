"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  text: string;
  className?: string;
  /** ms between characters */
  step?: number;
  as?: "span" | "p";
};

/**
 * Types characters in left-to-right each time the element scrolls into view
 * (the hero copy and CTA labels do this in the recording).
 */
export default function TextReveal({ text, className, step = 14, as = "span" }: Props) {
  const ref = useRef<HTMLElement | null>(null);
  const [count, setCount] = useState(text.length);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: number | undefined;
    const run = () => {
      window.clearInterval(timer);
      let n = 0;
      setCount(0);
      timer = window.setInterval(() => {
        n += 1;
        setCount(n);
        if (n >= text.length) window.clearInterval(timer);
      }, step);
    };
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && run()),
      { threshold: 0.6 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearInterval(timer);
    };
  }, [text, step]);

  const Tag = as;
  return (
    <Tag ref={ref as never} className={className} aria-label={text}>
      {text.split("").map((ch, i) => (
        <span key={i} aria-hidden="true" style={{ opacity: i < count ? 1 : 0 }}>
          {ch}
        </span>
      ))}
    </Tag>
  );
}
