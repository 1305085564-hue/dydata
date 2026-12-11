"use client";

import { useSyncExternalStore } from "react";

export interface PlatformNavigatorLike {
  platform?: string | null;
  userAgent?: string | null;
  userAgentData?: {
    platform?: string | null;
  } | null;
}

export interface PlatformShortcutLabels {
  paste: "⌘V" | "Ctrl+V";
  submit: "⌘Enter" | "Ctrl+Enter";
}

const APPLE_PLATFORM_PATTERN = /Mac|iPhone|iPad|iPod/i;

const emptySubscribe = () => () => {};
const getClientAppleSnapshot = () => isApplePlatform();
const getServerAppleSnapshot = () => false;

/**
 * 判断当前运行环境是否为苹果系统（macOS / iOS / iPadOS）。
 * 服务端渲染或无法识别时默认按基线环境 Windows（false）处理，绝不向 Windows 用户暴露 `⌘` 符号。
 */
export function isApplePlatform(nav?: PlatformNavigatorLike | null): boolean {
  const target = nav === undefined ? (typeof navigator !== "undefined" ? (navigator as PlatformNavigatorLike) : null) : nav;
  if (!target) return false;
  const candidate = [
    target.userAgentData?.platform ?? "",
    target.platform ?? "",
    target.userAgent ?? "",
  ].join(" ");
  return APPLE_PLATFORM_PATTERN.test(candidate);
}

export function getPlatformShortcutLabels(isApple: boolean): PlatformShortcutLabels {
  return {
    paste: isApple ? "⌘V" : "Ctrl+V",
    submit: isApple ? "⌘Enter" : "Ctrl+Enter",
  };
}

/**
 * 全站用户可见快捷键文案的唯一出口：
 * - SSR 与 Windows 基线环境统一返回 `Ctrl+V` / `Ctrl+Enter`（水合零抖动，Windows 绝不闪 `⌘`）；
 * - macOS 客户端自动读取系统标识并返回 `⌘V` / `⌘Enter`。
 */
export function usePlatformShortcuts(): PlatformShortcutLabels {
  const isApple = useSyncExternalStore(
    emptySubscribe,
    getClientAppleSnapshot,
    getServerAppleSnapshot,
  );

  return getPlatformShortcutLabels(isApple);
}
