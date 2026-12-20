'use client';

/**
 * Vertical cobalt tracing rail inspired by Aceternity UI `Tracing Beam`.
 * Uses `useScroll` + `useSpring` with GPU-only transforms and honors `prefers-reduced-motion`.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import { cn } from '../../lib/cn';

export function TracingBeam({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [trackHeight, setTrackHeight] = useState(0);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 72%', 'end 58%'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 300,
    damping: 36,
    mass: 0.45,
  });

  const dotY = useTransform(smoothProgress, [0, 1], [0, Math.max(trackHeight - 10, 0)]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setTrackHeight(el.getBoundingClientRect().height);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div ref={containerRef} className={cn('pane-tracing-beam', className)}>
      <div ref={trackRef} className="pane-tracing-rail" aria-hidden="true">
        <span className="pane-tracing-track" />
        <motion.span
          className="pane-tracing-fill"
          style={
            prefersReducedMotion
              ? { scaleY: 1 }
              : { scaleY: smoothProgress }
          }
        />
        <motion.span
          className="pane-tracing-dot"
          style={prefersReducedMotion ? undefined : { y: dotY }}
        />
      </div>
      <div className="pane-tracing-content">{children}</div>
    </div>
  );
}
