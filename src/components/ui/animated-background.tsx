'use client';

/**
 * Tactile segmented tabs inspired by Kokonut UI `Swipe Tabs` & Motion Primitives.
 * Features spring layoutId active pill, full keyboard arrow/Home/End navigation,
 * and a companion `SegmentedPanel` for smooth directional crossfade transitions.
 */

import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/cn';

const PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  dotTone?: 'good' | 'warn' | 'bad' | 'neutral';
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const layoutId = useId();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = options.length;
    if (count === 0) return;

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex >= 0) {
      event.preventDefault();
      const target = options[nextIndex];
      if (target) {
        onChange(target.id);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <div className={cn('pane-segmented', className)} role="tablist" aria-label={ariaLabel}>
      {options.map((opt, idx) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            data-active={active ? 'true' : 'false'}
            className="pane-segmented-item"
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {active && (
              <motion.span
                layoutId={`pane-seg-${layoutId}`}
                className="pane-segmented-indicator"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 480, damping: 36, mass: 0.65 }
                }
              />
            )}
            <span className="pane-segmented-content">
              {opt.dotTone && (
                <span
                  className={cn('pane-seg-dot', `pane-seg-dot-${opt.dotTone}`)}
                  aria-hidden="true"
                />
              )}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Directional crossfade panel paired with `SegmentedControl`.
 * Slides gently in the tab-order direction on switch and falls back to instant swap under reduced motion.
 */
export function SegmentedPanel({
  activeKey,
  order,
  children,
  className,
}: {
  activeKey: string;
  order: readonly string[];
  children: ReactNode;
  className?: string;
}) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const prevKeyRef = useRef(activeKey);
  const directionRef = useRef(1);

  if (prevKeyRef.current !== activeKey) {
    const prevIdx = order.indexOf(prevKeyRef.current);
    const nextIdx = order.indexOf(activeKey);
    directionRef.current = prevIdx === -1 || nextIdx === -1 || nextIdx >= prevIdx ? 1 : -1;
    prevKeyRef.current = activeKey;
  }

  const direction = directionRef.current;

  return (
    <div className={cn('relative', className)}>
      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <motion.div
          key={activeKey}
          custom={direction}
          initial={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 0, x: direction * 12 }
          }
          animate={{ opacity: 1, x: 0 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: direction * -12 }
          }
          transition={{
            duration: prefersReducedMotion ? 0 : 0.2,
            ease: PANEL_EASE,
          }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
