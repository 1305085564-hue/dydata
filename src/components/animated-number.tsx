"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { animate, useMotionValue, useReducedMotion } from "framer-motion";

interface AnimatedNumberProps {
  value: number;
  className?: string;
  duration?: number;
  format?: (n: number) => string;
}

export interface AnimatedNumberTransitionPlan {
  shouldAnimate: boolean;
  from: number;
  to: number;
}

/**
 * 计算动态数字组件的过渡方案：
 * - 首屏渲染与客户端接管（水合）时 `previousValue === value`，直接定格真实数值，绝不归零重滚；
 * - 仅当后续页面内筛选、翻月导致数值真正变化（`previousValue !== value`）且未开启减弱动效、时长 > 0 时，才从旧值平滑过渡到新值。
 */
export function resolveAnimatedNumberTransition(args: {
  previousValue: number;
  nextValue: number;
  isHydrated: boolean;
  reduceMotion: boolean;
  duration?: number;
}): AnimatedNumberTransitionPlan {
  const { previousValue, nextValue, isHydrated, reduceMotion, duration = 0.6 } = args;
  if (!isHydrated || reduceMotion || duration <= 0 || previousValue === nextValue) {
    return {
      shouldAnimate: false,
      from: nextValue,
      to: nextValue,
    };
  }
  return {
    shouldAnimate: true,
    from: previousValue,
    to: nextValue,
  };
}

function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function AnimatedNumber({
  value,
  className = "",
  duration = 0.6,
  format = defaultFormat,
}: AnimatedNumberProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const isHydrated = useHydrated();
  // 首屏与水合阶段基准值锁死为真实 value，杜绝跳回 0 再滚回真实数的闪烁
  const motionValue = useMotionValue(value);
  const previousValueRef = useRef(value);
  const [renderedText, setRenderedText] = useState(() => format(value));
  const animationDuration = duration > 10 ? duration / 1000 : duration;

  useEffect(() => {
    const unsubscribe = motionValue.on("change", (latest) => {
      setRenderedText(format(Math.round(latest)));
    });
    return unsubscribe;
  }, [format, motionValue]);

  useEffect(() => {
    if (!isHydrated) return;

    const plan = resolveAnimatedNumberTransition({
      previousValue: previousValueRef.current,
      nextValue: value,
      isHydrated,
      reduceMotion,
      duration: animationDuration,
    });
    previousValueRef.current = value;

    if (!plan.shouldAnimate) {
      motionValue.set(plan.to);
      setRenderedText(format(Math.round(plan.to)));
      return;
    }

    motionValue.set(plan.from);
    const controls = animate(motionValue, plan.to, {
      duration: animationDuration,
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        setRenderedText(format(Math.round(plan.to)));
      },
    });

    return () => {
      controls.stop();
    };
  }, [animationDuration, format, isHydrated, motionValue, reduceMotion, value]);

  return <span className={`tabular-nums ${className}`}>{isHydrated ? renderedText : format(value)}</span>;
}

function defaultFormat(value: number) {
  return value.toLocaleString("zh-CN");
}
