"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { feedbackToast } from "@/components/ui/feedback-toast";
import { ItemHeading } from "@/components/ui/item-heading";
import { Badge } from "@/components/ui/badge";
import {
  updateAccountName,
  createAccount,
  updateAccountRemark,
} from "@/lib/account-actions";
import { selectDashboardAccount } from "@/lib/dashboard-store";

export interface SettingsAccountItem {
  id: string;
  name: string;
  display_name: string;
  content_direction: string | null;
  remark: string | null;
}

interface PremiumSettingsAccountsTabProps {
  accounts: SettingsAccountItem[];
  selectedAccountId: string;
  transition: {
    duration: number;
    ease: readonly [number, number, number, number];
  };
}

export function PremiumSettingsAccountsTab({
  accounts,
  selectedAccountId,
  transition,
}: PremiumSettingsAccountsTabProps) {
  const [, startTransition] = useTransition();
  const [newAccName, setNewAccName] = useState("");
  const [newAccRemark, setNewAccRemark] = useState("");
  const [newAccDir, setNewAccDir] = useState("");
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [accountActionPending, setAccountActionPending] = useState<string | null>(null);
  const [justSwitchedAccountId, setJustSwitchedAccountId] = useState<string | null>(null);
  const switchFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<"name" | "remark" | null>(null);
  const [editValue, setEditValue] = useState<string>("");
  const [addAccountError, setAddAccountError] = useState("");

  useEffect(() => {
    return () => {
      if (switchFeedbackTimerRef.current) {
        clearTimeout(switchFeedbackTimerRef.current);
      }
    };
  }, []);

  const handleAddAccount = () => {
    const trimmedName = newAccName.trim();
    const trimmedRemark = newAccRemark.trim();
    const trimmedDir = newAccDir.trim();
    if (!trimmedName) {
      setAddAccountError("填写账号名称");
      return;
    }
    if (trimmedName.length > 30) {
      setAddAccountError("名称最多 30 个字符");
      return;
    }
    if (trimmedRemark.length > 30) {
      setAddAccountError("备注最多 30 个字符");
      return;
    }
    setAddAccountError("");

    setAccountActionPending("add");
    startTransition(async () => {
      const result = await createAccount(
        trimmedName,
        trimmedDir || undefined,
        trimmedRemark || undefined,
      );
      setAccountActionPending(null);
      if (result?.error) {
        feedbackToast.error(result.error);
      } else {
        setNewAccName("");
        setNewAccRemark("");
        setNewAccDir("");
        setIsAddingAccount(false);
      }
    });
  };

  const handleSwitchAccount = (accountId: string) => {
    selectDashboardAccount(accountId);
    setJustSwitchedAccountId(accountId);
    if (switchFeedbackTimerRef.current) {
      clearTimeout(switchFeedbackTimerRef.current);
    }
    switchFeedbackTimerRef.current = setTimeout(() => {
      setJustSwitchedAccountId((current) => (current === accountId ? null : current));
      switchFeedbackTimerRef.current = null;
    }, 2000);
  };

  const startEditAccountName = (acc: SettingsAccountItem) => {
    setEditingAccountId(acc.id);
    setEditingField("name");
    setEditValue(acc.name);
  };

  const startEditAccountRemark = (acc: SettingsAccountItem) => {
    setEditingAccountId(acc.id);
    setEditingField("remark");
    setEditValue(acc.remark || "");
  };

  const handleCancelInlineEdit = () => {
    setEditingAccountId(null);
    setEditingField(null);
    setEditValue("");
  };

  const handleSaveInlineEdit = (accountId: string) => {
    if (!editingField) return;
    const trimmed = editValue.trim();
    if (editingField === "name") {
      if (!trimmed || trimmed.length > 30) return;
      setAccountActionPending(accountId + "-name");
      startTransition(async () => {
        const result = await updateAccountName(accountId, trimmed);
        setAccountActionPending(null);
        if (result?.error) {
          feedbackToast.error(result.error);
        } else {
          setEditingAccountId(null);
          setEditingField(null);
        }
      });
    } else if (editingField === "remark") {
      if (trimmed.length > 30) return;
      setAccountActionPending(accountId + "-remark");
      startTransition(async () => {
        const result = await updateAccountRemark(accountId, trimmed);
        setAccountActionPending(null);
        if (result?.error) {
          feedbackToast.error(result.error);
        } else {
          setEditingAccountId(null);
          setEditingField(null);
        }
      });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={transition}
      className="space-y-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <ItemHeading as="h3">账号矩阵配置</ItemHeading>
          <p className="text-[14px] text-[#1F1E1D] mt-1">
            管理绑定在该平台下的抖音企业号。你可以新增、解绑或重命名账号别称。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setIsAddingAccount(!isAddingAccount);
            setAddAccountError("");
          }}
          className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 bg-[#F1F1F0] hover:bg-[#EBEBE9] text-[#1F1E1D] px-3 py-1.5 rounded-md text-[12px] font-normal transition-colors cursor-pointer"
        >
          <Plus className="size-3.5" />
          新账号
        </button>
      </div>

      <AnimatePresence>
        {isAddingAccount && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transition}
            className="overflow-hidden rounded-xl bg-[#FCFCFB]/60 p-3 space-y-2 shadow-card-ring"
          >
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="抖音账号名 (如: dydata)"
                value={newAccName}
                onChange={(e) => {
                  setNewAccName(e.target.value);
                  if (addAccountError) setAddAccountError("");
                }}
                className={cn(
                  "rounded-md border border-[#E2E2DF] bg-white shadow-input py-1.5 px-3 text-[12px] text-[#141413] outline-none",
                  addAccountError && "border-status-danger/40 ring-1 ring-status-danger/40",
                )}
              />
              <input
                type="text"
                placeholder="账号备注名 (如: 探店主理人)"
                value={newAccRemark}
                onChange={(e) => {
                  setNewAccRemark(e.target.value);
                  if (addAccountError) setAddAccountError("");
                }}
                className="rounded-md border border-[#E2E2DF] bg-white shadow-input py-1.5 px-3 text-[12px] text-[#141413] outline-none"
              />
              <input
                type="text"
                placeholder="内容方向 (如: 美食探店)"
                value={newAccDir}
                onChange={(e) => setNewAccDir(e.target.value)}
                className="rounded-md border border-[#E2E2DF] bg-white shadow-input py-1.5 px-3 text-[12px] text-[#141413] outline-none"
              />
            </div>
            {addAccountError && <p className="text-status-danger text-[12px]">{addAccountError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsAddingAccount(false);
                  setAddAccountError("");
                }}
                className="px-2.5 py-1 text-[12px] font-normal text-[#78716C] hover:text-[#1F1E1D] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleAddAccount}
                disabled={accountActionPending === "add"}
                data-slot="confirm-add-account-button"
                className="inline-flex items-center justify-center border border-[#E2E2DF] bg-white shadow-input text-[#1F1E1D] hover:bg-[#EBEBE9] px-3 py-1 rounded-md text-[12px] font-normal min-w-[68px] cursor-pointer disabled:cursor-not-allowed"
              >
                {accountActionPending === "add" ? (
                  <div
                    data-slot="add-account-spinner"
                    aria-label="添加中"
                    className="size-3.5 rounded-full border-2 border-[#1F1E1D]/25 border-t-[#1F1E1D] animate-spin"
                  />
                ) : (
                  "确认添加"
                )}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-2">
        {accounts.map((acc) => {
          const isEditing = editingAccountId === acc.id;
          const isActive = acc.id === selectedAccountId;
          const isJustSwitched = justSwitchedAccountId === acc.id;
          return (
            <div
              key={acc.id}
              className={cn(
                "rounded-xl border px-3.5 py-2.5 transition-colors",
                isEditing
                  ? "border-[#E2E2DF] bg-[#FCFCFB]/80"
                  : "border-[#E2E2DF] bg-white hover:bg-[#EBEBE9]/60",
              )}
            >
              {isEditing ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[12px] text-[#1F1E1D]">
                    <span className="font-normal">
                      {editingField === "name" ? "修改抖音账号名称" : "修改账号备注名"}
                    </span>
                    <span className="text-[12px] text-[#78716C]">按 Enter 保存，Esc 取消</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveInlineEdit(acc.id);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          handleCancelInlineEdit();
                        }
                      }}
                      placeholder={editingField === "name" ? "如: dydata" : "如: 探店主理人"}
                      className="flex-1 rounded-md border border-[#E2E2DF] bg-white shadow-input hover:border-[#78716C]/40 px-3 py-1.5 text-[12px] text-[#141413] outline-none focus-visible:border-[#78716C] focus-visible:ring-1 focus-visible:ring-[#141413]/10 focus-visible:ring-offset-0"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveInlineEdit(acc.id)}
                      disabled={accountActionPending !== null}
                      className="rounded-md border border-[#E2E2DF] bg-white shadow-input px-3 py-1.5 text-[12px] font-normal text-[#1F1E1D] hover:bg-[#EBEBE9] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {accountActionPending ? "保存中..." : "保存"}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelInlineEdit}
                      className="rounded-md border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] font-normal text-[#1F1E1D] hover:bg-[#EBEBE9] transition-colors cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ItemHeading as="h4" className="truncate">
                        {acc.display_name}
                      </ItemHeading>
                      <span className="text-[12px] font-normal text-[#78716C] truncate">
                        @{acc.name}
                      </span>
                    </div>
                    <span className="block text-[12px] text-[#78716C] mt-1 truncate">
                      方向: {acc.content_direction || "未设置内容方向"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {isJustSwitched ? (
                      <span
                        role="status"
                        data-slot="account-switch-confirmed"
                        className="inline-flex h-5 items-center gap-1 rounded-md bg-status-success/[0.08] px-2 text-[12px] text-[#1F1E1D]"
                      >
                        <Check className="size-3 text-status-success" />
                        已切换为当前账号
                      </span>
                    ) : isActive ? (
                      <Badge variant="accent">当前活跃</Badge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchAccount(acc.id)}
                        className="text-[12px] font-normal border border-[#E2E2DF]/60 bg-white hover:bg-[#EBEBE9] text-[#1F1E1D] hover:text-[#141413] px-2.5 py-1 rounded-md transition-colors shadow-input cursor-pointer"
                      >
                        切换为该账号
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => startEditAccountName(acc)}
                      className="text-[12px] font-normal text-[#1F1E1D] hover:text-[#141413] transition-colors cursor-pointer"
                    >
                      修改账号名
                    </button>

                    <button
                      type="button"
                      onClick={() => startEditAccountRemark(acc)}
                      className="text-[12px] font-normal text-[#1F1E1D] hover:text-[#141413] transition-colors cursor-pointer"
                    >
                      修改备注
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
