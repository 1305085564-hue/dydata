"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type NetworkState = "online" | "offline" | "recovered";

export const NETWORK_BAR_TRANSITION_MS = 150;
export const NETWORK_RECOVERED_HOLD_MS = 2000;

export function NetworkStatusBar() {
  const [state, setState] = useState<NetworkState>("online");
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const scheduleEnter = () => {
      if (typeof requestAnimationFrame === "function") {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          setVisible(true);
        });
      } else {
        setVisible(true);
      }
    };

    const handleOffline = () => {
      clearTimers();
      setState("offline");
      setMounted(true);
      scheduleEnter();
    };

    const handleOnline = () => {
      clearTimers();
      setState("recovered");
      setMounted(true);
      setVisible(true);
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        setVisible(false);
        exitTimerRef.current = setTimeout(() => {
          exitTimerRef.current = null;
          setMounted(false);
          setState("online");
        }, NETWORK_BAR_TRANSITION_MS + 20);
      }, NETWORK_RECOVERED_HOLD_MS);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    if (!navigator.onLine) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState("offline");
      setMounted(true);
      setVisible(true);
    }

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      clearTimers();
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--network-bar-offset", visible ? "2rem" : "0px");
    return () => {
      document.documentElement.style.setProperty("--network-bar-offset", "0px");
    };
  }, [visible]);

  if (!mounted) return null;

  const isOffline = state === "offline";

  return (
    <div
      data-visible={visible ? "true" : "false"}
      aria-hidden={!visible || undefined}
      className={cn(
        "fixed inset-x-0 top-0 z-[60] flex h-8 items-center justify-center gap-2 border-b border-[#E2E2DF] bg-white px-4 text-[14px] text-[#1F1E1D] transition-[transform,opacity] duration-150 ease-smooth",
        visible
          ? "translate-y-0 opacity-100"
          : "-translate-y-full opacity-0 pointer-events-none",
      )}
      role="status"
      aria-live="polite"
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          isOffline ? "bg-current text-status-danger" : "bg-current text-status-success",
        )}
      />
      <span className="text-[#141413]">
        {isOffline ? "网络已断开" : "网络已恢复"}
      </span>
      {isOffline && (
        <span className="text-[#78716C]">· 部分功能可能暂不可用</span>
      )}
    </div>
  );
}
