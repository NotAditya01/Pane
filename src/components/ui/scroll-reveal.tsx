'use client';

/**
 * Calm, GPU-only scroll reveal wrapper (`0.34s`, `viewport={{ once: true, amount: 0.18 }}`).
 * Disables movement immediately when `prefers-reduced-motion` is enabled.
 */

import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/cn';

const REVEAL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function ScrollReveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const prefersReducedMotion = useReducedMotion() ?? false;

  if (prefersReducedMotion) {
    return <div className={cn('min-w-0', className)}>{children}</div>;
  }

  return (
    <motion.div
      className={cn('min-w-0', className)}
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: 0.36, delay, ease: REVEAL_EASE }}
    >
      {children}
    </motion.div>
  );
}
