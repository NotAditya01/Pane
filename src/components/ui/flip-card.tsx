'use client';

/**
 * Compact 3D flip card inspired by Kokonut UI `Card Flip`.
 * GPU-only rotateY flip with accessible hidden-face isolation and instant crossfade
 * fallback when `prefers-reduced-motion` is enabled.
 */

import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/cn';

const FLIP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface FlipCardProps {
  flipped: boolean;
  front: ReactNode;
  back: ReactNode;
  className?: string;
}

export function FlipCard({ flipped, front, back, className }: FlipCardProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;

  if (prefersReducedMotion) {
    return (
      <div className={cn('pane-flip-reduced', className)}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={flipped ? 'back' : 'front'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            {flipped ? back : front}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className={cn('pane-flip-scene', className)}>
      <motion.div
        className="pane-flip-inner"
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={{ duration: 0.52, ease: FLIP_EASE }}
      >
        <div
          className="pane-flip-face pane-flip-front"
          aria-hidden={flipped}
          data-inactive={flipped ? 'true' : 'false'}
        >
          {front}
        </div>
        <div
          className="pane-flip-face pane-flip-back"
          aria-hidden={!flipped}
          data-inactive={!flipped ? 'true' : 'false'}
        >
          {back}
        </div>
      </motion.div>
    </div>
  );
}
