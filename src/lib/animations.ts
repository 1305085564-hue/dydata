"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MotionProps, Variants } from "framer-motion";

/**
 * 动效节奏（与 globals.css 的 --ease-smooth、《美学宝典》§5 同一套）：
 * 150 即时反馈 · 200 弹层 · 240 面板与入场 · 封顶 300；只有数字滚动等仪式节点可超出。
 */
export const ANIMATION_TIMINGS = {
  micro: 150,
  fast: 200,
  normal: 240,
  slow: 300,
  number: 600,
} as const;

const DEFAULT_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EXIT_EASE: [number, number, number, number] = [0.4, 0, 1, 1];
/** 历史名保留；规范禁浮夸弹跳，已改为与默认曲线一致、不过冲。 */
export const SPRING_EASE: [number, number, number, number] = DEFAULT_EASE;

export const containerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.05,
      delayChildren: 0.02,
    },
  },
};

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: ANIMATION_TIMINGS.normal / 1000,
      ease: DEFAULT_EASE,
    },
  },
};

export const cardVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    boxShadow: "var(--shadow-card-ring)",
    transition: {
      duration: ANIMATION_TIMINGS.normal / 1000,
      ease: DEFAULT_EASE,
    },
  },
  hover: {
    y: -2,
    boxShadow: "var(--shadow-claude-float)",
    transition: {
      duration: ANIMATION_TIMINGS.fast / 1000,
      ease: SPRING_EASE,
    },
  },
};

/**
 * 列表条目落位：新条目从下方 4px 淡入，处理完的条目淡出并收起高度，其余条目平滑补位。
 * 参考 OpenMausBot（Apache-2.0）msg-in：translateY(4px) 0.18s。
 * 用法：<motion.div {...listItemMotion}>（不要加 layout：会在面板缩放入场时把卡片拉伸），外层包 <AnimatePresence initial={false}>（不用 popLayout，让退场高度收起自然带动补位），
 * 首屏已有条目不做动画，只有真实新增/移除时才动。
 */
export const listItemMotion: Pick<MotionProps, "initial" | "animate" | "exit" | "transition"> = {
  initial: { opacity: 0, y: 10, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.24, ease: DEFAULT_EASE } },
  exit: {
    opacity: 0,
    height: 0,
    marginTop: 0,
    marginBottom: 0,
    transition: { duration: ANIMATION_TIMINGS.fast / 1000, ease: DEFAULT_EASE },
  },
  transition: { layout: { duration: ANIMATION_TIMINGS.fast / 1000, ease: DEFAULT_EASE } },
};

export const toastVariants: Variants = {
  initial: {
    opacity: 0,
    y: 12,
    scale: 0.98,
    filter: "blur(8px)",
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: {
      duration: ANIMATION_TIMINGS.fast / 1000,
      ease: DEFAULT_EASE,
    },
  },
  exit: {
    opacity: 0,
    y: -8,
    scale: 0.96,
    transition: {
      duration: ANIMATION_TIMINGS.micro / 1000,
      ease: EXIT_EASE,
    },
  },
};

export const modalVariants: Variants = {
  initial: {
    opacity: 0,
    y: 20,
    scale: 0.96,
    filter: "blur(10px)",
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: {
      duration: ANIMATION_TIMINGS.normal / 1000,
      ease: DEFAULT_EASE,
    },
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.98,
    transition: {
      duration: ANIMATION_TIMINGS.fast / 1000,
      ease: EXIT_EASE,
    },
  },
};

export const barVariants: Variants = {
  hidden: { opacity: 0, scaleX: 0, transformOrigin: "left center" },
  visible: {
    opacity: 1,
    scaleX: 1,
    transformOrigin: "left center",
    transition: {
      duration: ANIMATION_TIMINGS.number / 1000,
      ease: DEFAULT_EASE,
    },
  },
};

export const shakeVariants: Variants = {
  initial: { x: 0 },
  animate: {
    x: [0, -4, 4, -4, 4, -4, 4, 0],
    transition: {
      duration: 0.2,
      ease: "easeInOut",
      times: [0, 0.17, 0.33, 0.5, 0.67, 0.83, 0.92, 1],
    },
  },
};

function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

function usePrefersReducedMotion() {
  const isHydrated = useHydrated();
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (!isHydrated || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mediaQuery.matches);

    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, [isHydrated]);

  return reduced;
}

export interface CountUpFormatOptions {
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  compactThreshold?: number;
  compactDivisor?: number;
  compactSuffix?: string;
}

const defaultFormatOptions: Required<CountUpFormatOptions> = {
  locale: "zh-CN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
  compactThreshold: Number.POSITIVE_INFINITY,
  compactDivisor: 10000,
  compactSuffix: "万",
};

export function formatCountUpValue(value: number, options: CountUpFormatOptions = {}) {
  const merged = { ...defaultFormatOptions, ...options };

  if (Math.abs(value) >= merged.compactThreshold) {
    const compactValue = value / merged.compactDivisor;
    const compact = new Intl.NumberFormat(merged.locale, {
      minimumFractionDigits: merged.minimumFractionDigits,
      maximumFractionDigits: merged.maximumFractionDigits,
    }).format(compactValue);

    return `${compact}${merged.compactSuffix}`;
  }

  return new Intl.NumberFormat(merged.locale, {
    minimumFractionDigits: merged.minimumFractionDigits,
    maximumFractionDigits: merged.maximumFractionDigits,
  }).format(value);
}

interface UseCountUpOptions extends CountUpFormatOptions {
  start?: number;
}

export function useCountUp(target: number, duration = ANIMATION_TIMINGS.number, startOnMount = false, options: UseCountUpOptions = {}) {
  const isHydrated = useHydrated();
  const prefersReducedMotion = usePrefersReducedMotion();
  const initialBaseline = startOnMount && options.start !== undefined ? options.start : target;
  const [value, setValue] = useState(initialBaseline);
  const frameRef = useRef<number | null>(null);
  const previousTargetRef = useRef(initialBaseline);
  const hasStartedRef = useRef(false);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    const from = hasStartedRef.current
      ? previousTargetRef.current
      : startOnMount && options.start !== undefined
        ? options.start
        : target;
    const to = target;
    previousTargetRef.current = to;

    if ((!startOnMount || options.start === undefined) && !hasStartedRef.current) {
      hasStartedRef.current = true;
      frameRef.current = window.requestAnimationFrame(() => setValue(to));
      return () => {
        if (frameRef.current !== null) {
          window.cancelAnimationFrame(frameRef.current);
        }
      };
    }

    if (prefersReducedMotion || duration <= 0 || from === to) {
      hasStartedRef.current = true;
      frameRef.current = window.requestAnimationFrame(() => setValue(to));
      return () => {
        if (frameRef.current !== null) {
          window.cancelAnimationFrame(frameRef.current);
        }
      };
    }

    const startTime = performance.now();
    hasStartedRef.current = true;

    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(from + (to - from) * eased);

      if (progress < 1) {
        frameRef.current = window.requestAnimationFrame(tick);
      }
    };

    frameRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, [duration, isHydrated, options.start, prefersReducedMotion, startOnMount, target]);

  const formattedValue = useMemo(() => formatCountUpValue(value, options), [options, value]);

  return {
    value,
    formattedValue,
  };
}

export const typewriterCursorClassName = "typewriter-cursor";

export function useTypewriter(text: string, speed = 25) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [displayText, setDisplayText] = useState(prefersReducedMotion ? text : "");
  const [isComplete, setIsComplete] = useState(prefersReducedMotion);

  useEffect(() => {
    if (prefersReducedMotion) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 减少动态偏好时直接显示完整文本（动画外部系统同步）
      setDisplayText(text);
      setIsComplete(true);
      return;
    }

    setDisplayText("");
    setIsComplete(text.length === 0);

    if (text.length === 0) {
      return;
    }

    let index = 0;
    const timer = window.setInterval(() => {
      index += 1;
      setDisplayText(text.slice(0, index));
      if (index >= text.length) {
        window.clearInterval(timer);
        setIsComplete(true);
      }
    }, speed);

    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, speed, text]);

  return {
    displayText,
    isComplete,
    cursorClassName: typewriterCursorClassName,
  };
}
