import assert from "node:assert/strict";
import { act } from "react";
import test from "node:test";
import { buildToastContent, DetailToast } from "@/components/ui/feedback-toast";
import { FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";

test("清单 08：DetailToast 不重复渲染第二遍主标题，支持 200ms 平滑展开动画与一键复制报错", async () => {
  const copiedTexts: string[] = [];
  const env = setupDomTestEnv({
    clipboardWriteText: async (text: string) => {
      copiedTexts.push(text);
    },
  });

  const built = buildToastContent(
    "保存日报失败",
    {
      description: "请稍后重试或联系管理员",
      details: "req-9921: network timeout",
    },
    "error",
  );

  const mounted = await env.mount(
    <div>
      {built.description ?? (
        <DetailToast
          description="请稍后重试或联系管理员"
          details="req-9921: network timeout"
          copyPayload="保存日报失败\n请稍后重试或联系管理员\nreq-9921: network timeout"
        />
      )}
    </div>,
  );

  try {
    // 1. 详情区内不再重复渲染第二遍主标题 "保存日报失败"
    assert.equal(mounted.container.textContent?.includes("保存日报失败"), false);
    assert.equal(mounted.container.textContent?.includes("请稍后重试或联系管理员"), true);

    // 2. 展开高度过渡使用 200ms ease-smooth 的 grid-template-rows 动画，不再 0ms 硬切
    const collapse = mounted.container.querySelector('[data-slot="detail-toast-collapse"]');
    assert.ok(collapse);
    assert.equal(collapse.getAttribute("data-expanded"), "false");
    assert.match(collapse.className, /\bduration-200\b/);
    assert.match(collapse.className, /\bease-smooth\b/);
    assert.match(collapse.className, /grid-rows-\[0fr\]/);

    const buttons = Array.from(mounted.container.querySelectorAll("button"));
    const toggleBtn = buttons.find((b) => b.textContent?.includes("查看详情"));
    const copyBtn = buttons.find((b) => b.textContent?.includes("复制报错"));
    assert.ok(toggleBtn && copyBtn);

    await act(async () => {
      toggleBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(collapse.getAttribute("data-expanded"), "true");
    assert.match(collapse.className, /grid-rows-\[1fr\]/);
    assert.match(toggleBtn.textContent ?? "", /收起详情/);

    // 3. 点击「复制报错」一键复制报错文本并反馈「已复制」
    await act(async () => {
      copyBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    assert.equal(copiedTexts.length, 1);
    assert.match(copiedTexts[0], /保存日报失败/);
    assert.match(copiedTexts[0], /req-9921: network timeout/);
    assert.match(copyBtn.textContent ?? "", /已复制/);
  } finally {
    await mounted.unmount();
    env.cleanup();
  }
});
