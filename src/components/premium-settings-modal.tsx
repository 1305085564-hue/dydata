"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { X, User, Shield, Check, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import { feedbackToast } from "@/components/ui/feedback-toast";
import { ItemHeading } from "@/components/ui/item-heading";
import { Button } from "@/components/ui/button";
import { updateProfile, signOut } from "@/lib/account-actions";
import { getRoleLabel } from "@/lib/role-label";
import { submitAccountPasswordForm } from "@/lib/account-password";
import {
  PremiumSettingsAccountsTab,
  type SettingsAccountItem,
} from "@/components/premium-settings-accounts-tab";

interface PremiumSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileName: string;
  profileRole: string;
  companyRole?: string | null;
  accounts: SettingsAccountItem[];
  selectedAccountId: string;
}

/** 弹窗统一 200ms --ease-smooth 无回弹过渡（《美学宝典》§5）。 */
export const SETTINGS_MODAL_TRANSITION = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1] as const,
};

export function PremiumSettingsModal({
  open,
  onOpenChange,
  profileName,
  profileRole,
  companyRole,
  accounts,
  selectedAccountId,
}: PremiumSettingsModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<"profile" | "accounts">("profile");
  const [editingName, setEditingName] = useState(profileName);
  const [isPending, startTransition] = useTransition();
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [profileError, setProfileError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);

  // 修改显示名称未保存即关闭后，重新打开或真实已保存姓名变更时自动恢复为真实已保存姓名
  const [prevSession, setPrevSession] = useState({ open, profileName });
  if (prevSession.open !== open || prevSession.profileName !== profileName) {
    const reopened = !prevSession.open && open;
    const savedNameUpdated = prevSession.profileName !== profileName;
    setPrevSession({ open, profileName });
    if (reopened || savedNameUpdated) {
      setEditingName(profileName);
      setProfileError("");
    }
  }

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [onOpenChange, open]);

  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const submittedName = editingName.trim();
    if (!submittedName) {
      setProfileError("显示名称不能为空");
      return;
    }
    if (submittedName.length > 20) {
      setProfileError("最多 20 个字符");
      return;
    }
    setProfileError("");
    if (submittedName === profileName) {
      onOpenChange(false);
      return;
    }

    startTransition(async () => {
      const result = await updateProfile(submittedName);
      if (result?.error) {
        feedbackToast.error(result.error);
      } else {
        setSaveSuccess(true);
        setTimeout(() => {
          setSaveSuccess(false);
          onOpenChange(false);
        }, 1200);
      }
    });
  };

  const handlePasswordSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordError("");
    setPasswordSuccess("");
    setPasswordPending(true);
    const result = await submitAccountPasswordForm(
      { currentPassword, newPassword, confirmPassword },
      (payload) =>
        fetch("/api/account/password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
    );
    setPasswordPending(false);
    setCurrentPassword(result.input.currentPassword);
    setNewPassword(result.input.newPassword);
    setConfirmPassword(result.input.confirmPassword);
    setPasswordError(result.error);
    if (result.ok) setPasswordSuccess("密码已修改");
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          key="premium-settings-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            data-slot="premium-settings-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SETTINGS_MODAL_TRANSITION}
            onClick={() => onOpenChange(false)}
            aria-hidden="true"
            className="absolute inset-0 bg-[#141413]/60 backdrop-blur-md"
          />

          <motion.div
            ref={dialogRef}
            data-slot="premium-settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="premium-settings-title"
            tabIndex={-1}
            initial={{ scale: 0.98, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.98, opacity: 0, y: 8 }}
            transition={SETTINGS_MODAL_TRANSITION}
            className={cn(
              "relative flex h-[min(620px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border bg-white shadow-claude-dialog sm:h-[520px] sm:flex-row",
              "border-[#E2E2DF]",
            )}
          >
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="关闭设置"
              onClick={() => onOpenChange(false)}
              className="absolute right-4 top-4 z-10 flex size-7 items-center justify-center rounded-md border border-[#E2E2DF] hover:bg-[#EBEBE9] text-[#78716C] hover:text-[#141413] transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </button>

            <div className="w-full shrink-0 border-b border-[#E2E2DF]/60 bg-[#FCFCFB]/70 p-3 pt-11 sm:flex sm:w-52 sm:flex-col sm:justify-between sm:border-b-0 sm:border-r sm:p-4 sm:pt-12">
              <div className="flex gap-1 overflow-x-auto sm:block sm:space-y-1">
                <ItemHeading
                  as="h2"
                  id="premium-settings-title"
                  className="sr-only sm:not-sr-only sm:mb-2 sm:block sm:px-3 sm:text-[12px] sm:font-normal sm:uppercase sm:tracking-wider sm:text-[#78716C]"
                >
                  账号与设置
                </ItemHeading>

                <button
                  type="button"
                  onClick={() => setActiveTab("profile")}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-[14px] font-normal transition-colors duration-150 sm:w-full cursor-pointer",
                    activeTab === "profile"
                      ? "bg-[#E4E4E1] text-[#141413] font-normal"
                      : "text-[#1F1E1D] hover:text-[#141413] hover:bg-[#EBEBE9]/70",
                  )}
                >
                  <User className="size-4 text-[#D97757]" />
                  个人资料
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("accounts")}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-[14px] font-normal transition-colors duration-150 sm:w-full cursor-pointer",
                    activeTab === "accounts"
                      ? "bg-[#E4E4E1] text-[#141413] font-normal"
                      : "text-[#1F1E1D] hover:text-[#141413] hover:bg-[#EBEBE9]/70",
                  )}
                >
                  <Shield className="size-4 text-status-info" />
                  矩阵账号管理
                </button>
              </div>

              <div className="mt-2 space-y-2 sm:mt-0">
                <form action={signOut} className="px-1">
                  <button
                    type="submit"
                    className="w-full flex items-center gap-2 px-3 py-1.5 rounded-md text-[14px] font-normal text-[#1F1E1D] hover:text-status-danger hover:bg-[#EBEBE9] transition-colors duration-150 cursor-pointer"
                  >
                    <LogOut className="size-4 text-[#78716C] group-hover:text-status-danger" />
                    退出当前系统
                  </button>
                </form>
              </div>
            </div>

            <div className="min-w-0 flex-1 overflow-y-auto p-4 pt-5 sm:p-6 sm:pt-10">
              {activeTab === "profile" && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={SETTINGS_MODAL_TRANSITION}
                  className="space-y-5"
                >
                  <div>
                    <ItemHeading as="h3">个人资料设置</ItemHeading>
                    <p className="text-[14px] text-[#1F1E1D] mt-1">
                      修改您在抖音日报平台中的显示名称。该改动将同步至数据复盘与团队日报底表。
                    </p>
                  </div>

                  <form onSubmit={handleProfileSubmit} className="space-y-4">
                    <div className="space-y-1">
                      <label htmlFor="settings-display-name" className="text-[12px] font-normal text-[#78716C]">
                        显示名称
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="settings-display-name"
                          type="text"
                          value={editingName}
                          onChange={(e) => {
                            setEditingName(e.target.value);
                            if (profileError) setProfileError("");
                          }}
                          placeholder="输入您的姓名"
                          maxLength={20}
                          className={cn(
                            "flex-1 rounded-md border border-[#E2E2DF] bg-white shadow-input py-1.5 px-3 text-[12px] tracking-tight text-[#141413] outline-none transition-colors duration-150 focus:border-[#78716C]",
                            profileError && "border-status-danger/40 ring-1 ring-status-danger/40",
                          )}
                          required
                          disabled={isPending}
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={isPending}
                          className={cn(
                            "min-w-[80px]",
                            saveSuccess && "bg-status-success/[0.12] text-status-success hover:bg-status-success/20",
                          )}
                        >
                          {isPending ? (
                            <div className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto" />
                          ) : saveSuccess ? (
                            <Check className="size-4 mx-auto" />
                          ) : (
                            "保存"
                          )}
                        </Button>
                      </div>
                      {profileError ? (
                        <p className="text-status-danger text-[12px] mt-1">{profileError}</p>
                      ) : (
                        <div className="flex justify-between items-center text-[12px] text-[#78716C]">
                          <span>支持中英文、字数不超过 20 位。</span>
                          <span>{editingName.length}/20 字符</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pt-3 border-t border-[#E2E2DF]/60">
                      <label className="text-[12px] font-normal text-[#78716C]">当前平台身份</label>
                      <div className="flex items-center gap-3 py-1">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-status-info/10 text-[12px] font-normal text-status-info shrink-0">
                          {editingName.trim().slice(0, 1).toUpperCase() || "?"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-[14px] font-normal text-[#141413]">{editingName}</p>
                          <p className="text-[12px] text-[#78716C] mt-0.5">
                            {getRoleLabel(profileRole, { companyRole })}
                          </p>
                        </div>
                      </div>
                    </div>
                  </form>

                  <form onSubmit={handlePasswordSubmit} className="space-y-3 border-t border-[#E2E2DF]/60 pt-4">
                    <div>
                      <ItemHeading as="h3">修改密码</ItemHeading>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-[12px] text-[#78716C] sm:col-span-2">
                        当前密码
                        <input
                          type="password"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(event) => {
                            setCurrentPassword(event.target.value);
                            setPasswordError("");
                            setPasswordSuccess("");
                          }}
                          maxLength={128}
                          className="w-full rounded-md border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] text-[#141413] outline-none focus:border-[#78716C]"
                          required
                          disabled={passwordPending}
                        />
                      </label>
                      <label className="space-y-1 text-[12px] text-[#78716C]">
                        新密码
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(event) => {
                            setNewPassword(event.target.value);
                            setPasswordError("");
                            setPasswordSuccess("");
                          }}
                          maxLength={128}
                          className="w-full rounded-md border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] text-[#141413] outline-none focus:border-[#78716C]"
                          required
                          disabled={passwordPending}
                        />
                      </label>
                      <label className="space-y-1 text-[12px] text-[#78716C]">
                        确认新密码
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(event) => {
                            setConfirmPassword(event.target.value);
                            setPasswordError("");
                            setPasswordSuccess("");
                          }}
                          maxLength={128}
                          className="w-full rounded-md border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] text-[#141413] outline-none focus:border-[#78716C]"
                          required
                          disabled={passwordPending}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p aria-live="polite" className={cn("text-[12px]", passwordError ? "text-status-danger" : "text-status-success")}>
                        {passwordError || passwordSuccess}
                      </p>
                      <Button type="submit" size="sm" disabled={passwordPending}>
                        {passwordPending ? "提交中..." : "修改密码"}
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}

              {activeTab === "accounts" && (
                <PremiumSettingsAccountsTab
                  accounts={accounts}
                  selectedAccountId={selectedAccountId}
                  transition={SETTINGS_MODAL_TRANSITION}
                />
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
