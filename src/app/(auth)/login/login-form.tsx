"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { feedbackToast } from "@/components/ui/feedback-toast";
import { buildAuthPathWithNext, getLoginErrorMessage, sanitizeNextPath } from "@/lib/auth-password";
import { cn } from "@/lib/utils";

import { AuthShell } from "../_components/auth-shell";

type LoginFormState = {
  error: string | null;
  email: string;
};

type LoginFormProps = {
  action: (state: LoginFormState, formData: FormData) => Promise<LoginFormState>;
  initialEmail?: string;
  notice?: string | null;
  archived?: boolean;
};

const initialState: LoginFormState = {
  error: null,
  email: "",
};

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      size="l"
      className="w-full font-normal relative overflow-hidden rounded-md active:scale-[0.99] shadow-input"
      disabled={pending}
      type="submit"
    >
      {pending ? (
        <span className="inline-flex items-center gap-2">
          <Loader2 className="size-4 animate-spin text-white" />
          <span>正在开启工作台...</span>
        </span>
      ) : (
        "登录"
      )}
    </Button>
  );
}

export function LoginForm({
  action,
  initialEmail = "",
  notice,
  archived = false,
}: LoginFormProps) {
  const searchParams = useSearchParams();
  const next = sanitizeNextPath(searchParams?.get("next"), "");
  const forgotPasswordHref = buildAuthPathWithNext("/forgot-password", next);
  const registerHref = buildAuthPathWithNext("/register", next);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const shakeResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeRafRef = useRef<number | null>(null);
  const isFirstRender = useRef(true);

  const submitAction = async (
    prevState: LoginFormState,
    formData: FormData,
  ): Promise<LoginFormState> => {
    // 移动端 WebView（如百度 App / iOS WKWebView）自动填充可能不触发 React onChange，
    // 提交时兜底从 DOM ref 读取真实值写回 FormData，避免出现输入框有值却提示“邮箱和密码还没填。”
    const resolvedEmail =
      formData.get("email")?.toString().trim() ||
      emailInputRef.current?.value.trim() ||
      "";
    const resolvedPassword =
      formData.get("password")?.toString() ||
      passwordInputRef.current?.value ||
      "";

    formData.set("email", resolvedEmail);
    formData.set("password", resolvedPassword);

    return action(prevState, formData);
  };

  const [state, formAction] = useActionState(submitAction, {
    ...initialState,
    email: initialEmail,
  });

  const [keepLoggedIn, setKeepLoggedIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordShaking, setPasswordShaking] = useState(false);
  const [dismissedErrorState, setDismissedErrorState] = useState<LoginFormState | null>(null);
  const [showArchivedAlert, setShowArchivedAlert] = useState(archived);
  const [showExpiredAlert, setShowExpiredAlert] = useState(
    searchParams?.get("error") === "expired"
  );

  const visibleError = state.error && dismissedErrorState !== state ? state.error : null;

  const clearVisibleError = () => {
    if (visibleError) {
      setDismissedErrorState(state);
    }
  };

  useEffect(() => {
    return () => {
      if (shakeResetTimerRef.current) clearTimeout(shakeResetTimerRef.current);
      if (shakeRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(shakeRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (state.email && emailInputRef.current && emailInputRef.current.value !== state.email) {
      emailInputRef.current.value = state.email;
    }
    if (state.error) {
      if (passwordInputRef.current) {
        passwordInputRef.current.value = "";
        passwordInputRef.current.focus();
      }
      feedbackToast.error(getLoginErrorMessage(state.error));

      if (shakeResetTimerRef.current) clearTimeout(shakeResetTimerRef.current);
      if (shakeRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(shakeRafRef.current);
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 登录失败后触发水平轻抖，属错误响应的一次性反馈
      setPasswordShaking(false);
      const startShake = () => {
        shakeRafRef.current = null;
        setPasswordShaking(true);
        shakeResetTimerRef.current = setTimeout(() => {
          shakeResetTimerRef.current = null;
          setPasswordShaking(false);
        }, 320);
      };
      if (typeof requestAnimationFrame === "function") {
        shakeRafRef.current = requestAnimationFrame(startShake);
      } else {
        startShake();
      }
    }
  }, [state]);

  useEffect(() => {
    if (notice) feedbackToast.success(notice);
  }, [notice]);

  return (
    <AuthShell title="回到工作台" subtitle="翻开今日篇章，记录每一次真实表达">
      <form action={formAction} className="space-y-5">
        {showArchivedAlert && (
          <Alert variant="error">
            <span className="text-[14px] font-normal text-[#1F1E1D]">
              账号已归档，请联系 owner 恢复
            </span>
            <button
              type="button"
              onClick={() => setShowArchivedAlert(false)}
              className="shrink-0 text-[#78716C] transition-colors hover:text-[#141413] p-0.5 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="size-3.5" />
            </button>
          </Alert>
        )}
        {showExpiredAlert && (
          <Alert variant="warning">
            <span className="text-[14px] font-normal text-status-warning">
              登录会话已过期，请重新登录
            </span>
            <button
              type="button"
              onClick={() => setShowExpiredAlert(false)}
              className="shrink-0 text-status-warning p-0.5 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="size-3.5" />
            </button>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="email">邮箱</Label>
          <Input
            autoComplete="email"
            defaultValue={initialEmail}
            id="email"
            name="email"
            onChange={clearVisibleError}
            onInput={clearVisibleError}
            placeholder="you@dydata.cc"
            ref={emailInputRef}
            required
            type="email"
            className="h-9 text-[14px]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">密码</Label>
            <Link
              prefetch={false}
              className="text-[12px] text-[#78716C] hover:text-[#D97757] transition-colors"
              href={forgotPasswordHref}
            >
              忘记密码
            </Link>
          </div>
          <div className="relative">
            <Input
              autoComplete="current-password"
              id="password"
              name="password"
              onChange={clearVisibleError}
              onInput={clearVisibleError}
              placeholder="输入密码"
              required
              type={showPassword ? "text" : "password"}
              ref={passwordInputRef}
              aria-invalid={Boolean(visibleError)}
              onAnimationEnd={() => setPasswordShaking(false)}
              className={cn(
                "h-9 pr-9 text-[14px]",
                passwordShaking && "animate-shake-horizontal",
              )}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1F1E1D] outline-none focus-visible:ring-2 focus-visible:ring-[#1F1E1D]/10 focus-visible:text-[#141413] transition-colors p-0.5 rounded-md cursor-pointer"
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
            >
              {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
          {visibleError ? (
            <p className="text-[12px] font-normal text-status-danger animate-in fade-in duration-200" role="alert">
              {getLoginErrorMessage(visibleError)}
            </p>
          ) : null}
        </div>

        <label
          className="flex items-center gap-2 text-[14px] text-[#78716C] cursor-pointer select-none"
          htmlFor="keep-logged-in"
        >
          <Checkbox
            checked={keepLoggedIn}
            id="keep-logged-in"
            name="keepLoggedIn"
            onCheckedChange={(checked) => setKeepLoggedIn(checked === true)}
          />
          保持登录状态（30天免密）
        </label>

        <SubmitButton />

        <p className="text-center text-[14px] text-[#78716C]">
          还没有账号？
          <Link prefetch={false} className="ml-1 text-[#1F1E1D] hover:text-[#D97757] underline underline-offset-4 transition-colors" href={registerHref}>
            去注册
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
