'use client';

/**
 * Adapted from Motion Primitives `disclosure` (https://motion-primitives.com/c/disclosure.json)
 * Accessible animated disclosure panel with smooth height/opacity spring,
 * clean hairline separation, and zero layout jump.
 */

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

type DisclosureContextValue = {
  open: boolean;
  toggle: () => void;
  contentId: string;
};

const DisclosureContext = createContext<DisclosureContextValue | undefined>(undefined);

function useDisclosure() {
  const ctx = useContext(DisclosureContext);
  if (!ctx) throw new Error('Disclosure components must be rendered inside <Disclosure>');
  return ctx;
}

export function Disclosure({
  open: openProp = false,
  onOpenChange,
  children,
  className,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(openProp);
  const contentId = useId();

  useEffect(() => {
    setOpen(openProp);
  }, [openProp]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    onOpenChange?.(next);
  };

  return (
    <DisclosureContext.Provider value={{ open, toggle, contentId }}>
      <div className={cn('pane-disclosure', className)} data-open={open ? 'true' : 'false'}>
        {children}
      </div>
    </DisclosureContext.Provider>
  );
}

export function DisclosureTrigger({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { open, toggle, contentId } = useDisclosure();

  return (
    <button
      type="button"
      className={cn('pane-disclosure-trigger', className)}
      aria-expanded={open}
      aria-controls={contentId}
      data-open={open ? 'true' : 'false'}
      onClick={toggle}
    >
      <span className="pane-disclosure-label">{children}</span>
      <ChevronDown
        className={cn('pane-disclosure-chevron', open && 'pane-disclosure-chevron-open')}
        aria-hidden="true"
      />
    </button>
  );
}

export function DisclosureContent({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { open, contentId } = useDisclosure();
  const prefersReducedMotion = useReducedMotion() ?? false;

  return (
    <div id={contentId} className={cn('overflow-hidden', className)}>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : {
                    height: { type: 'spring', stiffness: 380, damping: 38, mass: 0.8 },
                    opacity: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
                  }
            }
          >
            <div className="pane-disclosure-inner">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
