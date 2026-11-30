import { useEffect, useState } from "react";

/**
 * Keeps a boolean overlay mounted during its CSS exit transition so enter and
 * exit animations both run smoothly.
 */
export function usePresence(open: boolean, exitDurationMs = 240) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let frame2 = 0;
      const frame1 = window.requestAnimationFrame(() => {
        frame2 = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(frame1);
        window.cancelAnimationFrame(frame2);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, exitDurationMs]);

  return { mounted, visible };
}

/**
 * Keeps the last non-null value alive while a value-driven popover/island plays
 * its exit transition, then unmounts cleanly.
 */
export function useValuePresence<T>(value: T | null, exitDurationMs = 180) {
  const open = value !== null;
  const [cachedValue, setCachedValue] = useState<T | null>(value);
  const { mounted, visible } = usePresence(open, exitDurationMs);

  useEffect(() => {
    if (value !== null) {
      setCachedValue(value);
    }
  }, [value]);

  useEffect(() => {
    if (!mounted && value === null) {
      setCachedValue(null);
    }
  }, [mounted, value]);

  return {
    mounted: mounted && cachedValue !== null,
    visible: visible && open,
    value: value ?? cachedValue,
  };
}
