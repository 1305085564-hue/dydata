import assert from "node:assert/strict";
import { act, useState } from "react";
import test from "node:test";
import { PremiumSettingsModal, SETTINGS_MODAL_TRANSITION } from "@/components/premium-settings-modal";
import { initDashboardStore, getDashboardSnapshot } from "@/lib/dashboard-store";
import { FakeMouseEvent, setupDomTestEnv } from "@/lib/testing/dom-harness";

const SAMPLE_ACCOUNTS = [
  {
    id: "acc-1",
    name: "ip_alpha",
    display_name: "一号主理人",
    content_direction: "财经干货",
    remark: null,
  },
  {
    id: "acc-2",
    name: "ip_beta",
    display_name: "二号观察室",
    content_direction: "收盘复盘",
    remark: null,
  },
];

test("清单 13：设置弹窗使用 200ms 无回弹过渡、未保存改名关闭重开自动恢复真实姓名、切换账号展示原地轻确认", async () => {
  assert.equal(SETTINGS_MODAL_TRANSITION.duration, 0.2);
  assert.deepEqual(SETTINGS_MODAL_TRANSITION.ease, [0.22, 1, 0.36, 1]);
  assert.equal("type" in SETTINGS_MODAL_TRANSITION, false, "严禁使用 spring 弹簧回弹曲线");

  initDashboardStore({ accounts: SAMPLE_ACCOUNTS });
  const env = setupDomTestEnv();

  function Harness({ initialOpen = true }: { initialOpen?: boolean }) {
    const [open, setOpen] = useState(initialOpen);
    const [selectedId, setSelectedId] = useState("acc-1");
    return (
      <div>
        <button type="button" data-slot="reopen-btn" onClick={() => setOpen(true)}>
          打开
        </button>
        <button type="button" data-slot="close-btn" onClick={() => setOpen(false)}>
          关闭
        </button>
        <PremiumSettingsModal
          open={open}
          onOpenChange={setOpen}
          profileName="张小北"
          profileRole="member"
          accounts={SAMPLE_ACCOUNTS}
          selectedAccountId={selectedId}
        />
        <button
          type="button"
          data-slot="sync-selected"
          onClick={() => setSelectedId(getDashboardSnapshot().selectedAccountId || "acc-1")}
        >
          同步
        </button>
      </div>
    );
  }

  const mounted = await env.mount(<Harness />);
  try {
    // 1. 修改显示名称但未点保存，关闭后重开，输入框自动恢复为真实已保存姓名「张小北」
    const nameInput = mounted.container.querySelector("#settings-display-name") as HTMLInputElement | null;
    assert.ok(nameInput);
    assert.equal(nameInput.value, "张小北");

    await act(async () => {
      const target = nameInput as unknown as Record<string, unknown>;
      nameInput.value = "临时改名未保存";
      const propsKey = Object.keys(target).find((k) => k.startsWith("__reactProps$"));
      const props = propsKey ? (target[propsKey] as { onChange?: (e: unknown) => void } | undefined) : undefined;
      props?.onChange?.({ target: nameInput, currentTarget: nameInput });
    });
    assert.equal(nameInput.value, "临时改名未保存");

    const closeBtn = mounted.container.querySelector('[data-slot="close-btn"]')!;
    const reopenBtn = mounted.container.querySelector('[data-slot="reopen-btn"]')!;
    await act(async () => {
      closeBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      reopenBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });

    const reopenedNameInput = mounted.container.querySelector("#settings-display-name") as HTMLInputElement | null;
    assert.ok(reopenedNameInput);
    assert.equal(reopenedNameInput.value, "张小北", "未保存关闭重开后应自动恢复为真实已保存姓名");

    // 2. 切到「矩阵账号管理」点击「切换为该账号」展示原地轻确认提示
    const tabButtons = Array.from(mounted.container.querySelectorAll("button"));
    const accountsTabBtn = tabButtons.find((b) => b.textContent?.includes("矩阵账号管理"));
    assert.ok(accountsTabBtn);
    await act(async () => {
      accountsTabBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });

    const switchBtn = Array.from(mounted.container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("切换为该账号"),
    );
    assert.ok(switchBtn);
    await act(async () => {
      switchBtn.dispatchEvent(new FakeMouseEvent("click", { bubbles: true }));
    });

    const confirmedNotice = mounted.container.querySelector('[data-slot="account-switch-confirmed"]');
    assert.ok(confirmedNotice, "点击切换账号后应展示原地轻确认状态提示");
    assert.match(confirmedNotice.textContent ?? "", /已切换为当前账号/);
    assert.equal(getDashboardSnapshot().selectedAccountId, "acc-2");
  } finally {
    await mounted.unmount();
    env.cleanup();
  }
});
