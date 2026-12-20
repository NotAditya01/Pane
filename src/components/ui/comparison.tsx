'use client';

/**
 * Adapted from Kibo UI `comparison` (https://www.kibo-ui.com/r/comparison.json)
 * Interactive 0%-100% before/after comparison slider supporting mouse, touch, and keyboard,
 * with a machined specular divider, tactile drag knob, and pointer-capture hardening.
 */

import { ArrowLeftRight } from 'lucide-react';
import {
  type MotionValue,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  type ComponentProps,
  createContext,
  type HTMLAttributes,
  type KeyboardEventHandler,
  type PointerEventHandler,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cn } from '../../lib/cn';

type ComparisonContextType = {
  sliderPosition: number;
  setPosition: (pos: number) => void;
  motionSliderPosition: MotionValue<number>;
  mode: 'hover' | 'drag';
  isDragging: boolean;
  isHovered: boolean;
};

const ComparisonContext = createContext<ComparisonContextType | undefined>(undefined);

function useComparisonContext() {
  const context = useContext(ComparisonContext);
  if (!context) {
    throw new Error('Comparison subcomponents must be used inside <Comparison>');
  }
  return context;
}

export type ComparisonProps = HTMLAttributes<HTMLDivElement> & {
  mode?: 'hover' | 'drag';
  defaultPosition?: number;
  mobileDefaultPosition?: number;
  label?: string;
  onPositionChange?: (position: number) => void;
};

export function Comparison({
  className,
  mode = 'drag',
  defaultPosition = 50,
  mobileDefaultPosition,
  label = 'Compare raw transaction XDR with Pane summary',
  onPositionChange,
  children,
  ...props
}: ComparisonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [sliderPosition, setSliderPosition] = useState(defaultPosition);
  const motionValue = useMotionValue(defaultPosition);
  const motionSliderPosition = useSpring(motionValue, {
    bounce: 0,
    duration: prefersReducedMotion ? 0 : 80,
  });

  useEffect(() => {
    if (mobileDefaultPosition !== undefined && window.innerWidth < 760) {
      motionValue.jump(mobileDefaultPosition);
      setSliderPosition(mobileDefaultPosition);
    }
  }, [mobileDefaultPosition, motionValue]);

  const endDrag = useCallback(() => {
    activePointerIdRef.current = null;
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener('blur', endDrag);
    return () => window.removeEventListener('blur', endDrag);
  }, [isDragging, endDrag]);

  const setPosition = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.min(Math.max(next, 0), 100));
      motionValue.set(clamped);
      setSliderPosition(clamped);
      onPositionChange?.(clamped);
    },
    [motionValue, onPositionChange],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setPosition(pct);
    },
    [setPosition],
  );

  const handlePointerDown: PointerEventHandler<HTMLDivElement> = (event) => {
    if (mode !== 'drag') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
    setIsDragging(true);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove: PointerEventHandler<HTMLDivElement> = (event) => {
    if (mode === 'hover') {
      updateFromClientX(event.clientX);
      return;
    }
    if (isDragging && activePointerIdRef.current === event.pointerId) {
      updateFromClientX(event.clientX);
    }
  };

  const handlePointerUp: PointerEventHandler<HTMLDivElement> = (event) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore synthetic release errors
    }
    endDrag();
  };

  const handleKeyDown: KeyboardEventHandler<HTMLDivElement> = (event) => {
    const step = event.shiftKey ? 10 : 4;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setPosition(sliderPosition - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setPosition(sliderPosition + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setPosition(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setPosition(100);
    }
  };

  return (
    <ComparisonContext.Provider
      value={{ sliderPosition, setPosition, motionSliderPosition, mode, isDragging, isHovered }}
    >
      <div
        ref={containerRef}
        aria-label={label}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={sliderPosition}
        aria-valuetext={`${sliderPosition}% raw XDR, ${100 - sliderPosition}% Pane preview`}
        data-dragging={isDragging ? 'true' : 'false'}
        className={cn(
          'pane-compare relative isolate w-full select-none overflow-hidden touch-pan-y',
          mode === 'drag' && (isDragging ? 'cursor-grabbing' : 'cursor-ew-resize'),
          className,
        )}
        onPointerEnter={() => setIsHovered(true)}
        onPointerLeave={() => setIsHovered(false)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={endDrag}
        onKeyDown={handleKeyDown}
        role="slider"
        tabIndex={0}
        {...props}
      >
        {children}
      </div>
    </ComparisonContext.Provider>
  );
}

export type ComparisonItemProps = ComponentProps<typeof motion.div> & {
  position: 'left' | 'right';
};

export function ComparisonItem({ className, position, ...props }: ComparisonItemProps) {
  const { motionSliderPosition } = useComparisonContext();
  const clipPath = useTransform(motionSliderPosition, (raw) => {
    const value = raw <= 0.15 ? 0 : raw >= 99.85 ? 100 : raw;
    return position === 'left'
      ? `inset(0 ${100 - value}% 0 0)`
      : `inset(0 0 0 ${value}%)`;
  });

  return (
    <motion.div
      className={cn('absolute inset-0 h-full w-full overflow-hidden', className)}
      style={{ clipPath }}
      {...props}
    />
  );
}

export type ComparisonHandleProps = ComponentProps<typeof motion.div> & {
  children?: ReactNode;
};

export function ComparisonHandle({ className, children, ...props }: ComparisonHandleProps) {
  const { motionSliderPosition, isDragging, isHovered } = useComparisonContext();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const lineLeft = useTransform(motionSliderPosition, (raw) => {
    const value = raw <= 0.15 ? 0 : raw >= 99.85 ? 100 : raw;
    return `${value}%`;
  });
  const knobLeft = useTransform(motionSliderPosition, (raw) => {
    const value = raw <= 0.15 ? 0 : raw >= 99.85 ? 100 : raw;
    return `clamp(24px, ${value}%, calc(100% - 24px))`;
  });

  if (children) {
    return (
      <motion.div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-0 bottom-0 z-30 -translate-x-1/2 flex items-center justify-center',
          className,
        )}
        role="presentation"
        style={{ left: lineLeft }}
        {...props}
      >
        {children}
      </motion.div>
    );
  }

  const knobScale = prefersReducedMotion ? 1 : isDragging ? 1.09 : isHovered ? 1.04 : 1;

  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 z-30', className)}
      role="presentation"
    >
      <motion.div
        className="pane-compare-line"
        data-active={isDragging || isHovered ? 'true' : 'false'}
        style={{ left: lineLeft }}
      />
      <motion.div
        className="pane-compare-knob"
        data-dragging={isDragging ? 'true' : 'false'}
        data-hovered={isHovered ? 'true' : 'false'}
        style={{ left: knobLeft, x: '-50%', y: '-50%' }}
        animate={{ scale: knobScale }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { type: 'spring', stiffness: 500, damping: 32, mass: 0.5 }
        }
      >
        <ArrowLeftRight className="h-4 w-4" />
      </motion.div>
    </div>
  );
}
