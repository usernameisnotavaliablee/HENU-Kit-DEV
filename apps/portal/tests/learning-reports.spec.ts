import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { SIGNED_IN_SESSION, mockSignedInGateway } from "./support/gateway";

/**
 * 学习报告界面（LF-06）。浏览器开关默认关闭，这一组用专用配置把
 * catalog / V2 读 / 学习报告三个开关都打开，并 mock 网关响应，
 * 断言「设置 → 生成 → 报告 → 按建议练习 → 清除」这条会员路径。
 */

const BANK_ID = "10ca9b18-c303-4b7a-ab14-1241e41b665a";
const BANK_VERSION_ID = "11111111-1111-4111-8111-111111111111";
const SECOND_BANK_ID = "5ca9b18c-303c-4b7a-ab14-1241e41b665b";
const REPORT_ID = "9f8e7d6c-5b4a-4938-8271-6a5b4c3d2e1f";
const TASK_ID = "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";

const catalog = {
  request_id: "req_catalog",
  banks: [
    {
      bank_id: BANK_ID,
      bank_version_id: BANK_VERSION_ID,
      name: "高等数学",
      question_count: 42,
      available: true,
      chapters: [
        { id: "ch01", name: "第一章 极限" },
        { id: "ch02", name: "第二章 导数" },
      ],
    },
  ],
};

const preferences = {
  request_id: "req_preferences",
  data: {
    enabled: true,
    interval_days: 7,
    goal: "follow_course",
    chapter_ids: [],
    external_analysis_consent: true,
    bank_id: BANK_ID,
    revision: 3,
  },
};

const report = {
  request_id: "req_report",
  data: {
    report_id: REPORT_ID,
    bank_id: BANK_ID,
    content_version_id: BANK_VERSION_ID,
    status: "ready",
    goal: "follow_course",
    evidence_until: "2026-10-01T00:00:00Z",
    created_at: "2026-10-02T00:00:00Z",
    statistics: [
      {
        tag_id: "math.limit",
        tag_kind: "knowledge",
        label: "极限",
        attempt_count: 6,
        unique_question_count: 4,
        first_correct_count: 2,
        repeat_attempt_count: 2,
        repeat_correct_count: 1,
        latest_correct_count: 3,
      },
    ],
    evidence: [
      {
        evidence_id: "ev-1",
        question_id: "33333333-3333-4333-8333-333333333333",
        question_version_id: "44444444-4444-4444-8444-444444444444",
        submitted_at: "2026-10-01T00:00:00Z",
        correct: false,
        question: "求 lim(x→0) sin x / x",
        submitted_answer: "1/2",
        expected_answer: "1",
      },
    ],
    findings: [
      {
        tag_id: "math.limit",
        status: "supported",
        observation: "极限的独立作答里错题集中在等价无穷小替换。",
        possible_reason: "可能在替换条件不满足时直接套用公式。",
        evidence_ids: ["ev-1"],
      },
    ],
    next_step: {
      kind: "practice",
      reason: "先用同类型的极限题确认替换条件。",
      tag_id: "math.limit",
      lesson: {
        lesson_id: "lesson-1",
        title: "等价无穷小替换的前提",
        body: "只在乘除结构中使用等价替换，加减结构要先通分或提取公因子。",
        sources: [
          {
            source_id: "src-1",
            title: "高等数学（上）",
            version: "2024 版",
            locator: "第 1 章 1.4 节",
          },
        ],
      },
      question_ids: ["33333333-3333-4333-8333-333333333333"],
    },
  },
};

const reportSession = {
  request_id: "req_session",
  data: {
    session_id: SESSION_ID,
    bank_id: BANK_ID,
    bank_version_id: BANK_VERSION_ID,
    mode: "report",
    excluded_unavailable_count: 0,
    questions: [
      {
        question_id: "33333333-3333-4333-8333-333333333333",
        question_version_id: "44444444-4444-4444-8444-444444444444",
        type: "single",
        chapter_id: "ch01",
        chapter: "第一章 极限",
        content: "求 lim(x→0) sin x / x",
        options: ["0", "1", "不存在", "无穷"],
      },
    ],
  },
};

type Mocks = {
  report?: unknown | null;
  preferences?: unknown;
  /** Status for the preferences read, so tests can pin unreadable settings. */
  preferencesStatus?: number;
  taskStatus?: string;
  /** Records request bodies/headers so tests can assert the writes. */
};

async function mockLearningReportGateway(page: Page, mocks: Mocks = {}) {
  await mockSignedInGateway(page, SIGNED_IN_SESSION);
  await page.route("**/api/v1/practice/catalog", (route) =>
    route.fulfill({ json: catalog })
  );
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/preferences`,
    async (route) => {
      if (route.request().method() === "PUT") {
        await route.fulfill({ json: preferences });
        return;
      }
      if (mocks.preferencesStatus) {
        await route.fulfill({
          status: mocks.preferencesStatus,
          json: { error: "learning reports unavailable", message: "学习报告暂时不可用" },
        });
        return;
      }
      await route.fulfill({ json: mocks.preferences ?? preferences });
    }
  );
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/latest`,
    async (route) => {
      const value = mocks.report === undefined ? report : mocks.report;
      if (value === null) {
        await route.fulfill({
          status: 404,
          json: { error: "learning report not found", message: "暂时没有可查看的学习报告" },
        });
        return;
      }
      await route.fulfill({ json: value });
    }
  );
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/tasks/${TASK_ID}`,
    (route) =>
      route.fulfill({
        json: {
          request_id: "req_task",
          data: {
            task_id: TASK_ID,
            bank_id: BANK_ID,
            status: mocks.taskStatus ?? "ready",
            created_at: "2026-10-02T00:00:00Z",
            report_id: REPORT_ID,
          },
        },
      })
  );
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports`,
    async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 202,
          json: {
            request_id: "req_task",
            data: {
              task_id: TASK_ID,
              bank_id: BANK_ID,
              status: "queued",
              created_at: "2026-10-02T00:00:00Z",
            },
          },
        });
        return;
      }
      await route.fulfill({
        json: { request_id: "req_clear", data: { cleared: true, revision: 4 } },
      });
    }
  );
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/results/${REPORT_ID}/practice-sessions`,
    (route) => route.fulfill({ status: 201, json: reportSession })
  );
}

test("会员从报告练习查看错答反馈，并返回当前课程报告", async ({ page }) => {
  let ordinarySessionCreates = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/practice/sessions") {
      ordinarySessionCreates += 1;
    }
  });
  await mockLearningReportGateway(page);
  await page.route(`**/api/v1/practice/banks/${BANK_ID}/favorites`, (route) =>
    route.fulfill({ json: { request_id: "req_report_favorites", data: [] } })
  );
  await page.route(`**/api/v1/practice/sessions/${SESSION_ID}/answers`, (route) =>
    route.fulfill({
      json: {
        request_id: "req_report_answer",
        data: {
          question_id: "33333333-3333-4333-8333-333333333333",
          question_version_id: "44444444-4444-4444-8444-444444444444",
          correct: false,
          replayed: false,
          expected_answer: 1,
          analysis: "sin x 与 x 在零点附近等价，极限为 1。",
        },
      },
    })
  );
  await page.goto("/practice/reports");

  // 入口只在开关打开时出现，且当前页高亮。
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: /学习报告/ })).toBeVisible();

  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();
  await expect(page.getByTestId("practice-reports-report")).toBeVisible();
  await expect(page.getByText("极限的独立作答里错题集中在等价无穷小替换。")).toBeVisible();
  // 会员看到标签名，不是内部 tag id。
  await expect(page.getByTestId("practice-reports-report")).not.toContainText("math.limit");
  await expect(page.getByText("求 lim(x→0) sin x / x")).toBeVisible();
  await expect(page.getByText("等价无穷小替换的前提")).toBeVisible();
  await expect(page.getByTestId("practice-reports-report")).toContainText("这门课里的作答");

  const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 1400 });
  }

  await page.getByTestId("practice-reports-start").click();
  await expect(page).toHaveURL(
    new RegExp(`/practice/quiz\\?session_id=${SESSION_ID}&from=report`)
  );

  await expect(page.getByRole("heading", { name: "求 lim(x→0) sin x / x" })).toBeVisible();
  await page.getByRole("button", { name: /^A\s+0/ }).click();
  await page.getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.getByTestId("practice-verdict")).toHaveText(/回答错误/);
  await expect(page.getByRole("button", { name: /^A\s+0/ })).toContainText("✗");
  await expect(page.getByRole("button", { name: /^A\s+0/ })).toContainText("你的选择，错误");
  await expect(page.getByRole("button", { name: /^B\s+1/ })).toContainText("正确答案");

  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.screenshot({ path: `${screenshotDir}/learning-reports-answer-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${screenshotDir}/learning-reports-answer-mobile.png`, fullPage: true });
  }

  await page.getByRole("button", { name: "查看结算 →" }).click();
  await page.getByRole("button", { name: "再来一组" }).click();
  await expect(page).toHaveURL(new RegExp(`/practice/reports\\?bank_id=${BANK_ID}$`));
  await expect(page.getByTestId("practice-reports-report")).toBeVisible();
  expect(ordinarySessionCreates).toBe(0);
});

test("Final Review 题库题干可呈现并提交（答案未核验）", async ({ page }) => {
  // Source: jry21223/HENU-Final-Review@4ead062d921515e65532b95ed3dcff1e08303753,
  // 大学生心理健康教育/题库练习/大学生心理健康教育答案.txt. The repository
  // records the provider's public-use authorization; the file warns answers may be wrong.
  const question = {
    question_id: "33333333-3333-4333-8333-333333333334",
    question_version_id: "44444444-4444-4444-8444-444444444445",
    type: "judge" as const,
    chapter_id: "ch01",
    chapter: "第一章节 1.1 何为心理健康",
    content: "WHO认为健康不仅是没有疾病和身体的虚弱,而是一种身体上,心理上和社会上的完美状态。",
  };
  const finalReviewSessionId = "22222222-2222-4222-8222-222222222223";
  await mockSignedInGateway(page);
  await page.addInitScript((session) => {
    window.sessionStorage.setItem(
      `henukit.practice.session.v1:${session.session_id}`,
      JSON.stringify(session)
    );
  }, {
    session_id: finalReviewSessionId,
    bank_id: BANK_ID,
    bank_version_id: BANK_VERSION_ID,
    mode: "random",
    excluded_unavailable_count: 0,
    questions: [question],
  });
  await page.route(`**/api/v1/practice/banks/${BANK_ID}/favorites`, (route) =>
    route.fulfill({ json: { request_id: "req_synthetic_favorites", data: [] } })
  );
  await page.route(`**/api/v1/practice/sessions/${finalReviewSessionId}/answers`, (route) =>
    route.fulfill({
      json: {
        request_id: "req_synthetic_answer",
        data: {
          question_id: question.question_id,
          question_version_id: question.question_version_id,
          correct: false,
          replayed: false,
          expected_answer: "未核验",
          analysis: "仅用于验证答题反馈界面；未核验题库答案。",
        },
      },
    })
  );

  await page.goto(`/practice/quiz?session_id=${finalReviewSessionId}`);
  await expect(page.getByRole("heading", { name: question.content })).toBeVisible();
  await expect(page.getByText("判断题")).toBeVisible();
  await page.getByRole("button", { name: "错误", exact: true }).click();
  await page.getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.getByTestId("practice-verdict")).toBeVisible();
  await expect(page.getByText("参考答案：未核验")).toBeVisible();
});

test("设置卡的授权说明与模型实际做的事一致", async ({ page }) => {
  await mockLearningReportGateway(page);
  await page.goto("/practice/reports");

  const settings = page.getByTestId("practice-reports-settings");
  // 模型只给标签/假设；观察文案由服务器按统计拼、讲解取自已审核内容包（spec:43/45）。
  await expect(settings).toContainText("用于判断需要优先加强的内容并给出可能的原因");
  // 外发里还有课程标签与会员自己选的学习目标（LearningModelInput）。
  await expect(settings).toContainText("课程标签、你选择的学习目标");
  // 有控件时这句话必须在：暗态用例只钉了「不出现」，全站硬写成 false 也能全绿。
  await expect(page.getByText("随时可以关闭或清除。")).toBeVisible();
});

test("没选到课程时页头不承诺关闭与清除", async ({ page }) => {
  await mockLearningReportGateway(page);
  // 覆盖上面的目录 mock：目录里没有课程可选时，页面上没有任何关闭/清除控件。
  await page.route("**/api/v1/practice/catalog", (route) =>
    route.fulfill({ json: { ...catalog, banks: [] } })
  );
  await page.goto("/practice/reports");

  await expect(page.getByTestId("practice-reports-no-bank")).toBeVisible();
  await expect(page.getByText("随时可以关闭或清除。")).toHaveCount(0);
});

test("保存设置会带着会员的选择写入", async ({ page }) => {
  await mockLearningReportGateway(page);
  let body = "";
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("learning-reports")) {
      body = request.postData() ?? "";
    }
  });
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();

  await page.getByTestId("practice-reports-consent").uncheck();
  await page.getByTestId("practice-reports-save").click();
  await expect(page.getByTestId("practice-reports-saved")).toBeVisible();
  expect(JSON.parse(body)).toMatchObject({
    enabled: true,
    external_analysis_consent: false,
    interval_days: 7,
  });
});

test("偏好重试 key 按课程隔离", async ({ page }) => {
  await mockLearningReportGateway(page);
  await page.route("**/api/v1/practice/catalog", (route) =>
    route.fulfill({
      json: {
        ...catalog,
        banks: [
          ...catalog.banks,
          {
            bank_id: SECOND_BANK_ID,
            bank_version_id: "21111111-1111-4111-8111-111111111112",
            name: "线性代数",
            question_count: 24,
            available: true,
            chapters: [{ id: "ch01", name: "矩阵" }],
          },
        ],
      },
    })
  );

  let firstKey = "";
  let secondKey = "";
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/preferences`,
    async (route) => {
      if (route.request().method() === "PUT") {
        firstKey = route.request().headers()["idempotency-key"] ?? "";
        await route.fulfill({
          status: 503,
          json: { error: "learning reports unavailable", message: "学习报告暂时不可用" },
        });
        return;
      }
      await route.fulfill({ json: preferences });
    }
  );
  await page.route(
    `**/api/v1/practice/banks/${SECOND_BANK_ID}/learning-reports/preferences`,
    async (route) => {
      if (route.request().method() === "PUT") {
        secondKey = route.request().headers()["idempotency-key"] ?? "";
        await route.fulfill({
          json: {
            ...preferences,
            data: { ...preferences.data, bank_id: SECOND_BANK_ID },
          },
        });
        return;
      }
      await route.fulfill({
        json: {
          ...preferences,
          data: { ...preferences.data, bank_id: SECOND_BANK_ID },
        },
      });
    }
  );

  await page.goto(`/practice/reports?bank_id=${BANK_ID}`);
  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();
  await page.getByTestId("practice-reports-save").click();
  await expect(page.getByTestId("practice-reports-command-error")).toBeVisible();
  expect(firstKey).not.toBe("");

  const secondPreferencesRead = page.waitForRequest(
    (request) =>
      request.method() === "GET" &&
      request.url().endsWith(`/practice/banks/${SECOND_BANK_ID}/learning-reports/preferences`)
  );
  await page.getByTestId("practice-reports-bank").selectOption(SECOND_BANK_ID);
  await secondPreferencesRead;
  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();
  await page.getByTestId("practice-reports-save").click();
  await expect.poll(() => secondKey).not.toBe("");
  expect(secondKey).not.toBe(firstKey);
});

test("还没有报告时给出去处，而不是空面板", async ({ page }) => {
  await mockLearningReportGateway(page, { report: null });
  await page.goto("/practice/reports");

  const empty = page.getByTestId("practice-reports-empty");
  await expect(empty).toBeVisible();
  await expect(empty.getByRole("link")).toBeVisible();
  await expect(page.getByTestId("practice-reports-report")).toHaveCount(0);

  // The empty state names the fix that is on this page, so its wording is
  // evidence too: capture it in both viewports like the other report states.
  const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-empty-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-empty-mobile.png`,
      fullPage: true,
    });
  }
});

test("生成报告会排队并跟随任务进度", async ({ page }) => {
  await mockLearningReportGateway(page, { report: null, taskStatus: "ready" });
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-empty")).toBeVisible();

  const request = page.waitForRequest(
    (req) =>
      req.method() === "POST" &&
      req.url().endsWith(`/practice/banks/${BANK_ID}/learning-reports`)
  );
  await page.getByTestId("practice-reports-generate").click();
  const posted = await request;
  expect(posted.headers()["idempotency-key"]).toBeTruthy();
  await expect(page.getByTestId("practice-reports-task")).toBeVisible();
});

test("清除报告需要二次确认", async ({ page }) => {
  await mockLearningReportGateway(page);
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-report")).toBeVisible();

  const clear = page.waitForRequest(
    (req) =>
      req.method() === "DELETE" &&
      req.url().endsWith(`/practice/banks/${BANK_ID}/learning-reports`)
  );
  await page.getByTestId("practice-reports-clear").click();
  await expect(page.getByTestId("practice-reports-clear")).toHaveText("确认清除报告");
  await page.getByTestId("practice-reports-clear").click();
  await clear;
});

test("读不到设置时依然可以关闭学习报告并清除报告", async ({ page }) => {
  await mockLearningReportGateway(page, { preferencesStatus: 503 });
  const writes: Array<{ method: string; url: string; body: unknown }> = [];
  page.on("request", (request) => {
    if (request.method() === "GET") return;
    writes.push({
      method: request.method(),
      url: request.url(),
      body: request.postDataJSON?.(),
    });
  });
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-preferences-error")).toBeVisible();
  await expect(page.getByTestId("practice-reports-opt-out")).toBeVisible();

  const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-opt-out-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-opt-out-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 1400 });
  }

  await page.getByTestId("practice-reports-opt-out-close").click();
  // Closing without readable settings sends the full default schedule, so the
  // test pins every field: dropping one would silently keep the old schedule.
  await expect
    .poll(() => writes.find((write) => write.method === "PUT")?.body)
    .toEqual({
      enabled: false,
      external_analysis_consent: false,
      interval_days: 7,
      goal: "follow_course",
      chapter_ids: [],
    });

  await page.getByTestId("practice-reports-opt-out-clear").click();
  await expect(page.getByTestId("practice-reports-opt-out-clear")).toHaveText("确认清除报告");
  await page.getByTestId("practice-reports-opt-out-clear").click();
  await expect
    .poll(() =>
      writes.some(
        (write) =>
          write.method === "DELETE" && write.url.includes("/learning-reports")
      )
    )
    .toBe(true);
});

test("暂停的生成任务不冒充生成失败", async ({ page }) => {
  await mockLearningReportGateway(page, { report: null, taskStatus: "paused" });
  await page.goto("/practice/reports");
  await page.getByTestId("practice-reports-generate").click();
  const paused = page.getByTestId("practice-reports-task-paused");
  await expect(paused).toBeVisible();
  await expect(page.getByTestId("practice-reports-task-failed")).toHaveCount(0);
  // 暂停的任务只把 run_after 推后，等的是显式重排（spec:69），不能承诺自动重试。
  await expect(paused).toContainText("条件恢复后再点一次「生成报告」即可重试");
  await expect(paused).not.toContainText("自动重试");

  const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-paused-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-paused-mobile.png`,
      fullPage: true,
    });
  }
});

test("设置读不到时不再指向不在屏上的生成按钮", async ({ page }) => {
  await mockLearningReportGateway(page, { report: null, preferencesStatus: 503 });
  await page.goto("/practice/reports");

  // 读不到设置时页面给的是关闭/清除块，生成按钮不存在，空态就不该出现。
  await expect(page.getByTestId("practice-reports-opt-out")).toBeVisible();
  await expect(page.getByTestId("practice-reports-generate")).toHaveCount(0);
  await expect(page.getByTestId("practice-reports-empty")).toHaveCount(0);
});

test("报告交接失效时给回报告的链接，而不是必然失败的重试", async ({ page }) => {
  // 没有可读的交接记录：重试仍会读同一个空 sessionStorage，不会成功。
  await page.goto("/practice/quiz?session_id=missing_handoff&from=report");

  await expect(page.getByText("学习报告的练习会话已失效，请返回学习报告重新发起。")).toBeVisible();
  await expect(page.getByRole("link", { name: "返回学习报告", exact: true })).toHaveAttribute(
    "href",
    "/practice/reports"
  );
  await expect(page.getByRole("button", { name: "重试", exact: true })).toHaveCount(0);
});

test("报告推荐的题目练不了时，给回报告的链接而不是劝人重新生成报告", async ({ page }) => {
  const sessionID = "report_empty_handoff";
  await page.addInitScript(
    ([key, payload]) => window.sessionStorage.setItem(key, payload),
    [
      `henukit.practice.session.v1:${sessionID}`,
      JSON.stringify({ session_id: sessionID, mode: "report", questions: [] }),
    ] as const
  );

  await page.goto(`/practice/quiz?session_id=${sessionID}&from=report`);

  await expect(page.getByText("这份报告暂时没有可练习的题目")).toBeVisible();
  await expect(page.getByText("报告推荐的题目暂时练不了（可能已下架或不在当前范围）。")).toBeVisible();
  await expect(page.getByText("可以重新生成报告后再试。")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "返回学习报告", exact: true })).toHaveAttribute(
    "href",
    "/practice/reports"
  );
});

test("会员权益不足时给出会员入口，而不是把拒绝说成故障", async ({ page }) => {
  await mockLearningReportGateway(page);
  // 最新报告在 Core 里受实时会员门禁：撤权会员拿到 403，而不是 503。
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/latest`,
    (route) =>
      route.fulfill({
        status: 403,
        json: {
          error: "learning_entitlement_required",
          message: "学习报告需要有效的会员权益，请确认会员状态后再试",
          request_id: "req_denied",
        },
      })
  );
  await page.goto("/practice/reports");

  const block = page.getByTestId("practice-reports-membership");
  await expect(block).toBeVisible();
  await expect(block).toContainText("会员权益");
  await expect(block.getByRole("link", { name: "去会员中心" })).toHaveAttribute(
    "href",
    "/account/membership"
  );
  // 同一个拒绝不能既说「需要会员」又说「暂时不可用」，也不能只给一个重试按钮。
  await expect(page.getByTestId("practice-reports-error")).toHaveCount(0);

  const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-membership-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${screenshotDir}/learning-reports-membership-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 1400 });
  }
});

test("授权代次过期时指引先关闭再开启", async ({ page }) => {
  await mockLearningReportGateway(page);
  await page.route(
    `**/api/v1/practice/banks/${BANK_ID}/learning-reports/preferences`,
    async (route) => {
      if (route.request().method() === "PUT") {
        await route.fulfill({
          status: 400,
          json: {
            error: "learning_consent_outdated",
            message: "分析授权已过期，请先关闭学习报告，再重新开启",
            request_id: "req_consent",
          },
        });
        return;
      }
      await route.fulfill({ json: preferences });
    }
  );
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();

  await page.getByTestId("practice-reports-save").click();

  const failed = page.getByTestId("practice-reports-command-error");
  await expect(failed).toBeVisible();
  await expect(failed).toContainText("先关闭学习报告");
  // 该拒绝不能被会员权益区块抢走：它要的是「先关闭再开启」，不是去会员页。
  await expect(page.getByTestId("practice-reports-membership")).toHaveCount(0);
  // 关闭入口仍在，会员照着文案就能自己走出来。
  await expect(page.getByTestId("practice-reports-settings")).toBeVisible();
});

test("报告页无无障碍严重违规，键盘能走到主要操作", async ({ page }) => {
  await mockLearningReportGateway(page);
  await page.goto("/practice/reports");
  await expect(page.getByTestId("practice-reports-report")).toBeVisible();

  // 只钉 critical/serious：报告页复用全站组件，minor 级提示由全站扫描负责。
  const violations = (await new AxeBuilder({ page }).analyze()).violations.filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious"
  );
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target?.join(" ")}`)).toEqual([]);

  // 键盘顺序：Tab 应能聚焦到复选框、保存、生成/练习等操作，而不是掉进装饰。
  await page.getByTestId("practice-reports-consent").focus();
  await expect(page.getByTestId("practice-reports-consent")).toBeFocused();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => document.activeElement?.textContent ?? "");
  expect(focused.length).toBeGreaterThan(0);
  // 所有交互件都有可访问名，不能出现无名按钮。
  const unnamed = await page
    .getByTestId("practice-reports-settings")
    .locator("button, [role='button'], input, a")
    .evaluateAll((nodes) =>
      nodes
        .filter(
          (n) =>
            !(
              n.getAttribute("aria-label") ||
              n.textContent?.trim() ||
              n.getAttribute("aria-labelledby") ||
              n.closest("label") ||
              (n.id && document.querySelector(`label[for="${n.id}"]`))
            )
        )
        .map((n) => n.outerHTML.slice(0, 80))
    );
  expect(unnamed).toEqual([]);
});
