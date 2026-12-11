import assert from "node:assert/strict";
import { act } from "react";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AnimatedNumber, resolveAnimatedNumberTransition } from "@/components/animated-number";
import { setupDomTestEnv } from "@/lib/testing/dom-harness";

test("resolveAnimatedNumberTransition：首屏与水合阶段直接定格真实值不重滚，仅当数值真正变化时触发过渡", () => {
  // 服务端未水合：定格目标值，不动画
  assert.deepEqual(
    resolveAnimatedNumberTransition({
      previousValue: 1280,
      nextValue: 1280,
      isHydrated: false,
      reduceMotion: false,
    }),
    { shouldAnimate: false, from: 1280, to: 1280 },
  );

  // 客户端首次水合（previousValue === nextValue）：定格真实值，绝不跳回 0 重滚
  assert.deepEqual(
    resolveAnimatedNumberTransition({
      previousValue: 1280,
      nextValue: 1280,
      isHydrated: true,
      reduceMotion: false,
    }),
    { shouldAnimate: false, from: 1280, to: 1280 },
  );

  // 后续筛选或翻月导致真实值变化（1280 -> 2560）：从旧值平滑过渡到新值
  assert.deepEqual(
    resolveAnimatedNumberTransition({
      previousValue: 1280,
      nextValue: 2560,
      isHydrated: true,
      reduceMotion: false,
    }),
    { shouldAnimate: true, from: 1280, to: 2560 },
  );

  // 减弱动态效果开启时：数值变化也直接到位
  assert.deepEqual(
    resolveAnimatedNumberTransition({
      previousValue: 1280,
      nextValue: 2560,
      isHydrated: true,
      reduceMotion: true,
    }),
    { shouldAnimate: false, from: 2560, to: 2560 },
  );
});

test("AnimatedNumber：服务端渲染与客户端挂载首帧均直接呈现真实数值，不闪回 0", async () => {
  const ssrHtml = renderToStaticMarkup(<AnimatedNumber value={3456} />);
  assert.match(ssrHtml, />3,456</);

  const env = setupDomTestEnv();
  const mounted = await env.mount(<AnimatedNumber value={3456} duration={0.01} />);
  try {
    assert.equal(mounted.container.textContent?.trim(), "3,456");
    assert.notEqual(mounted.container.textContent?.trim(), "0");

    // 数值变化后平滑更新到新数值
    await mounted.rerender(<AnimatedNumber value={4096} duration={0} />);
    await act(async () => {
      env.flushAnimationFrames();
      await new Promise((resolve) => setTimeout(resolve, 30));
      env.flushAnimationFrames();
    });
    assert.equal(mounted.container.textContent?.trim(), "4,096");
  } finally {
    await mounted.unmount();
    env.cleanup();
  }
});
