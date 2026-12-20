'use client';

/**
 * Stepped SDK Terminal inspired by Aceternity UI `Terminal`.
 * Features a machined window header with filename + tactile copy button,
 * subtle stepped line reveal on viewport entry (instant under reduced motion),
 * and crisp stdout arrow line styling.
 */

import type { ReactNode } from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import { cn } from '../../lib/cn';
import { CopyButton } from '../CopyButton';

const LINE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

const containerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.032,
      delayChildren: 0.02,
    },
  },
};

const lineVariants: Variants = {
  hidden: { opacity: 0, y: 4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: LINE_EASE },
  },
};

export interface TerminalProps {
  title?: string;
  copyValue?: string;
  copyLabel?: string;
  animateLines?: boolean;
  children: ReactNode;
  className?: string;
}

export function Terminal({
  title,
  copyValue,
  copyLabel = 'Copy snippet',
  animateLines = true,
  children,
  className,
}: TerminalProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const shouldAnimate = animateLines && !prefersReducedMotion;

  return (
    <div className={cn('pane-terminal', className)}>
      <div className="pane-terminal-header">
        <div className="pane-terminal-dots" aria-hidden="true">
          <span className="pane-terminal-dot pane-terminal-dot-red" />
          <span className="pane-terminal-dot pane-terminal-dot-amber" />
          <span className="pane-terminal-dot pane-terminal-dot-green" />
        </div>
        {title && <span className="pane-terminal-title mono">{title}</span>}
        {copyValue && (
          <div className="pane-terminal-copy">
            <CopyButton value={copyValue} label={copyLabel} variant="dark" />
          </div>
        )}
      </div>
      <div className="pane-terminal-body">
        <pre className="pane-terminal-pre">
          {shouldAnimate ? (
            <motion.code
              variants={containerVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.1 }}
              className="block"
            >
              {children}
            </motion.code>
          ) : (
            <code className="block">{children}</code>
          )}
        </pre>
      </div>
    </div>
  );
}

export function TerminalLine({
  children,
  variant = 'code',
  className,
}: {
  children: ReactNode;
  variant?: 'code' | 'output' | 'comment';
  className?: string;
}) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const variantClass =
    variant === 'output'
      ? 'pane-terminal-line-out'
      : variant === 'comment'
        ? 'code-cm'
        : undefined;

  if (prefersReducedMotion) {
    return <span className={cn('block', variantClass, className)}>{children}</span>;
  }

  return (
    <motion.span variants={lineVariants} className={cn('block', variantClass, className)}>
      {children}
    </motion.span>
  );
}
