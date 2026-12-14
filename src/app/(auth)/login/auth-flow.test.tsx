import test from "node:test";
import assert from "node:assert/strict";
import { act, startTransition } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { LoginForm } from "./login-form";
import { getPostLoginRedirectPath } from "./post-login-redirect";
import {
  PASSWORD_RESET_UNAVAILABLE_MESSAGE,
  getLoginErrorMessage,
  getLoginNotice,
} from "@/lib/auth-password";
import { FakeElement, FakeEvent, FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";

const loginPageSource = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

function makeRouter(): AppRouterInstance {
  return {
    back() {},
    forward() {},
    refresh() {},
    push() {},
    replace() {},
    prefetch() {},
    bfcacheId: "auth-flow-test",
  };
}

function setupGlobalSelf() {
  const prevSelf = (globalThis as Record<string, unknown>).self;
  Object.defineProperty(globalThis, "self", {
    value: globalThis.window,
    configurable: true,
    writable: true,
  });
  return () => {
    if (prevSelf === undefined) {
      delete (globalThis as Record<string, unknown>).self;
    } else {
      Object.defineProperty(globalThis, "self", {
        value: prevSelf,
        configurable: true,
        writable: true,
      });
    }
  };
}

test("登录表单会保留传入邮箱并显示忘记密码入口", () => {
  const html = renderToStaticMarkup(
    <LoginForm
      action={async () => ({ error: null, email: "kept@example.com" })}
      initialEmail="kept@example.com"
      notice="密码已重置，请重新登录"
    />,
  );

  assert.match(html, /value="kept@example.com"/);
  assert.match(html, /忘记密码/);
  assert.match(html, /href="\/forgot-password"/);
});

test("登录表单包含保持登录选项", () => {
  const html = renderToStaticMarkup(
    <LoginForm action={async () => ({ error: null, email: "" })} />,
  );

  assert.match(html, /type="checkbox"/);
  assert.match(html, /name="keepLoggedIn"/);
  assert.match(html, /保持登录状态（30天免密）/);
});

test("登录表单首屏显示归档账号提示", () => {
  const html = renderToStaticMarkup(
    <LoginForm action={async () => ({ error: null, email: "" })} archived />,
  );

  assert.match(html, /账号已归档，请联系 owner 恢复/);
});

test("登录成功后所有角色都默认进入 dashboard", () => {
  assert.equal(getPostLoginRedirectPath("owner"), "/dashboard");
  assert.equal(getPostLoginRedirectPath("admin"), "/dashboard");
  assert.equal(getPostLoginRedirectPath("member"), "/dashboard");
});

test("登录成功后优先回到安全的 next 路径", () => {
  assert.equal(getPostLoginRedirectPath("member", "/violations"), "/violations");
  assert.equal(getPostLoginRedirectPath("member", "/violations?date=2026-06-14"), "/violations?date=2026-06-14");
  assert.equal(getPostLoginRedirectPath("member", "https://evil.com"), "/dashboard");
  assert.equal(getPostLoginRedirectPath("member", "//evil.com"), "/dashboard");
  assert.equal(getPostLoginRedirectPath("member", "/\\review-example.invalid"), "/dashboard");
  assert.equal(getPostLoginRedirectPath("member", "/\t/review-example.invalid"), "/dashboard");
});

test("登录页提示文案会按 query 参数返回", () => {
  assert.equal(getLoginNotice({ registered: "1" }), "注册成功，请登录");
  assert.equal(getLoginNotice({ reset: "success" }), "密码已重置，请重新登录");
  assert.equal(getLoginNotice({ reset: "expired" }), PASSWORD_RESET_UNAVAILABLE_MESSAGE);
  assert.equal(getLoginNotice({ archived: "1" }), "账号已归档，请联系 owner 恢复");
  assert.equal(getLoginNotice({}), null);
});

test("登录失败提示不会直接暴露认证服务原始错误", () => {
  assert.equal(getLoginErrorMessage("Invalid login credentials"), "邮箱或密码不正确");
  assert.equal(getLoginErrorMessage("User is banned"), "账号已归档，请联系 owner 恢复");
  assert.equal(getLoginErrorMessage("账号已归档，请联系 owner 恢复"), "账号已归档，请联系 owner 恢复");
  assert.equal(getLoginErrorMessage("unexpected backend detail"), "登录失败，请稍后重试");
});

test("登录成功后仍会检查 membership_status，并登出归档账号", () => {
  assert.match(loginPageSource, /select\("role, membership_status"\)/);
  assert.match(loginPageSource, /isMissingMembershipStatusError/);
  assert.match(loginPageSource, /membership_status[\s\S]*archived/);
  assert.match(loginPageSource, /supabase\.auth\.signOut\(\)/);
});

test("忘记密码入口明确提示联系管理员，不承诺已发送邮件", () => {
  assert.equal(
    PASSWORD_RESET_UNAVAILABLE_MESSAGE,
    "修改密码渠道暂时还没启用，请联系管理员为你重置密码。",
  );
});

test("旧密码恢复链接的登录提示同样引导联系管理员", () => {
  assert.equal(getLoginNotice({ reset: "pkce" }), PASSWORD_RESET_UNAVAILABLE_MESSAGE);
});

test("移动端自动填充未触发 onChange 时，切换免密/显隐不会清空输入框且提交能兜底读到 DOM 值", async () => {
  const env = setupDomTestEnv();
  const cleanupSelf = setupGlobalSelf();
  const submittedPayloads: Array<{ email: string; password: string }> = [];

  const mounted = await env.mount(
    <AppRouterContext.Provider value={makeRouter()}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <LoginForm
          action={async (_prev, formData) => {
            const email = formData.get("email")?.toString() ?? "";
            const password = formData.get("password")?.toString() ?? "";
            submittedPayloads.push({ email, password });
            if (!email || !password) {
              return { error: "邮箱和密码还没填。", email };
            }
            return { error: null, email };
          }}
        />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );

  try {
    const emailInput = mounted.container.querySelector("#email") as HTMLInputElement | null;
    const pwdInput = mounted.container.querySelector("#password") as HTMLInputElement | null;
    const toggleBtn = mounted.container.querySelector('button[aria-label="显示密码"]');
    assert.ok(emailInput);
    assert.ok(pwdInput);
    assert.ok(toggleBtn);

    // 模拟浏览器/iOS WebView 自动填充直接写入 DOM.value 且不触发 React onChange
    emailInput.value = "10839653@qq.com";
    pwdInput.value = "secret-pass";

    // 切换显示密码触发重渲染，不应覆盖或清空自动填充的 DOM 值
    await act(async () => {
      toggleBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(emailInput.value, "10839653@qq.com");
    assert.equal(pwdInput.value, "secret-pass");

    // 模拟 FormData 未带上自动填充字段时，submitAction 仍会从 DOM ref 兜底读取
    const form = mounted.container.querySelector("form") as unknown as FakeElement & Record<string, unknown>;
    const reactPropsKey = Object.keys(form).find((k) => k.startsWith("__reactProps$"));
    const formProps = reactPropsKey ? (form[reactPropsKey] as { action?: (fd: FormData) => unknown }) : undefined;
    await act(async () => {
      assert.equal(typeof formProps?.action, "function");
      const emptyFormData = new FormData();
      startTransition(() => {
        void formProps!.action!(emptyFormData);
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    assert.deepEqual(submittedPayloads, [{ email: "10839653@qq.com", password: "secret-pass" }]);
    assert.equal(mounted.container.querySelector('[role="alert"]'), null);
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});

test("登录报错后密码 DOM 清空、邮箱仍可编辑，且用户重新输入时立即清除错误提示", async () => {
  const env = setupDomTestEnv();
  const cleanupSelf = setupGlobalSelf();

  const mounted = await env.mount(
    <AppRouterContext.Provider value={makeRouter()}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <LoginForm
          action={async (_prev, formData) => ({
            error: "邮箱和密码还没填。",
            email: formData.get("email")?.toString() ?? "",
          })}
        />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );

  try {
    const emailInput = mounted.container.querySelector("#email") as HTMLInputElement | null;
    const pwdInput = mounted.container.querySelector("#password") as HTMLInputElement | null;
    assert.ok(emailInput);
    assert.ok(pwdInput);

    emailInput.value = "10839653@qq.com";
    pwdInput.value = "autofilled-pass";

    const form = mounted.container.querySelector("form") as unknown as FakeElement & Record<string, unknown>;
    const reactPropsKey = Object.keys(form).find((k) => k.startsWith("__reactProps$"));
    const formProps = reactPropsKey ? (form[reactPropsKey] as { action?: (fd: FormData) => unknown }) : undefined;
    await act(async () => {
      const fd = new FormData();
      fd.set("email", "10839653@qq.com");
      startTransition(() => {
        void formProps!.action!(fd);
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    assert.equal(mounted.container.querySelector('[role="alert"]')?.textContent, "邮箱和密码还没填。");
    assert.equal(pwdInput.value, "");
    assert.equal(pwdInput.getAttribute("aria-invalid"), "true");

    // 报错后邮箱不被 state.email 锁死，且输入密码会立即清除报错态
    emailInput.value = "other@qq.com";
    assert.equal(emailInput.value, "other@qq.com");

    pwdInput.value = "new-pass";
    await act(async () => {
      const fakePwd = pwdInput as unknown as FakeElement & Record<string, unknown>;
      const pwdPropsKey = Object.keys(fakePwd).find((k) => k.startsWith("__reactProps$"));
      const pwdProps = pwdPropsKey ? (fakePwd[pwdPropsKey] as { onInput?: (e: unknown) => void }) : undefined;
      if (typeof pwdProps?.onInput === "function") {
        pwdProps.onInput({ target: fakePwd, currentTarget: fakePwd });
      } else {
        fakePwd.dispatchEvent(new FakeEvent("input", { bubbles: true }));
      }
    });

    assert.equal(mounted.container.querySelector('[role="alert"]'), null);
    assert.equal(pwdInput.getAttribute("aria-invalid"), "false");
  } finally {
    await mounted.unmount();
    cleanupSelf();
    env.cleanup();
  }
});
