import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const workbenchSource = [
  "src/app/(app)/admin/collaboration/collaboration-workbench.tsx",
  "src/app/(app)/admin/collaboration/collaboration-workbench-toolbar.tsx",
  "src/app/(app)/admin/collaboration/collaboration-workbench-content.tsx",
  "src/lib/collaboration/domain/workbench-state.ts",
  "src/app/(app)/admin/collaboration/workbench-prefetch.ts",
].map((path) => readFileSync(resolve(process.cwd(), path), "utf8")).join("\n");

const collaborationWorkbenchSource = readFileSync(
  new URL("./collaboration-workbench.tsx", import.meta.url),
  "utf8",
);

const listTabSource = readFileSync(
  new URL("./work-group-list-tab.tsx", import.meta.url),
  "utf8",
);

const detailViewSource = readFileSync(
  new URL("./work-group-detail-view.tsx", import.meta.url),
  "utf8",
);

const manageDrawerSource = [
  readFileSync(new URL("./work-group-manage-drawer.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./work-group-manage-section.tsx", import.meta.url), "utf8"),
].join("\n");

const modulesContentSource = [
  readFileSync(new URL("../modules/modules-content-v3.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/member-table.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/member-inspector-body.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/module-dialogs.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/module-dialogs-team.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/module-dialogs-lifecycle.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/module-dialogs-account.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../components/modules/member-inspector-exemption.tsx", import.meta.url), "utf8"),
].join("\n");

test("P3.1: 协作管理具备按岗位与按小队双模式切换，进组用 pushState 保留返回栈、切模式用 replaceState 免服务端重取", () => {
  assert.match(workbenchSource, /handleViewChange/);
  assert.match(workbenchSource, /handleSelectGroup/);
  assert.match(workbenchSource, /handleBackToGroupList/);

  const handleViewChangeBody =
    workbenchSource.match(/const handleViewChange = \(nextView: "roles" \| "teams"\) => \{[\s\S]*?\n  \};/)?.[0] ?? "";
  assert.match(handleViewChangeBody, /history\.replaceState\(/);
  assert.doesNotMatch(handleViewChangeBody, /router\.replace\(/);
  assert.doesNotMatch(handleViewChangeBody, /router\.push\(/);

  const handleSelectGroupBody =
    workbenchSource.match(/const handleSelectGroup = \(groupId: string\) => \{[\s\S]*?\n  \};/)?.[0] ?? "";
  assert.match(handleSelectGroupBody, /history\.pushState\(/);
  assert.doesNotMatch(handleSelectGroupBody, /router\.replace\(/);
  assert.match(collaborationWorkbenchSource, /setSelectedGroupId\(nextView === "teams" \? nextGroupId : null\)/);

  const handleBackToGroupListBody =
    workbenchSource.match(/const handleBackToGroupList = \(\) => \{[\s\S]*?\n  \};/)?.[0] ?? "";
  assert.match(handleBackToGroupListBody, /history\.back\(\)/);
  assert.match(handleBackToGroupListBody, /history\.replaceState\(/);
  assert.doesNotMatch(handleBackToGroupListBody, /router\.replace\(/);
});

test("D1: 协作入口诊断把接口返回的 contentQuality 透传到详情状态", () => {
  const diagnosisHandler =
    readFileSync(new URL("./use-collaboration-diagnosis.ts", import.meta.url), "utf8").match(
      /const openDiagnosisByReportId = useCallback\(async \(reportId: string, preview\?: WorkReviewPreviewInfo\) => \{[\s\S]*?\n  \}, \[openingReportId\]\);/,
    )?.[0] ?? "";

  assert.match(diagnosisHandler, /contentQuality\?: CollaborationDiagnosisDetail\["contentQuality"\];/);
  assert.match(diagnosisHandler, /contentQuality: payload\.contentQuality \?\? null,/);
});

test("P3.2: 小队列表接共用表格，列与岗位表同名同口径（完整/简洁切换收进顶部工具栏）", () => {
  assert.match(listTabSource, /<RoleTable/);
  assert.match(listTabSource, /teamMetricColumns/);
  assert.match(listTabSource, /useCollaborationDetailMode/);
  assert.doesNotMatch(listTabSource, /<DetailToggle/);
  assert.match(workbenchSource, /<DetailToggle/);
  assert.match(listTabSource, /未分组/);
  assert.doesNotMatch(listTabSource, /sortableHead|ArrowUpDown|<p className="px-4 text-\[12px\]/);
  assert.doesNotMatch(listTabSource, /工种关键指标|组长小队|文案小队|达人小队|运营小队/);
});

test("P3.3: 小队详情接共用表格，表头下一行全队合计，组长置顶且展示岗位标签", () => {
  assert.match(detailViewSource, /<RoleTable/);
  assert.match(detailViewSource, /teamMetricColumns/);
  assert.match(detailViewSource, /useCollaborationDetailMode/);
  assert.doesNotMatch(detailViewSource, /<DetailToggle/);
  assert.match(detailViewSource, /summary=\{\{ name: "全队合计"/);
  assert.match(detailViewSource, /isPinnedFirst=\{\(row\) => Boolean\(row\.isLeader\)\}/);
  assert.match(detailViewSource, /这支小队还没有成员/);
  assert.doesNotMatch(detailViewSource, /StaffRowCells|TalentRowCells|OperatorRowCells|sortableHead|组长小队|文案小队/);
});

test("P3.4: 小队详情与岗位表都只通往个人档案；作品诊断从档案里的作品行进入", () => {
  assert.match(detailViewSource, /onSelectPerson/);
  assert.match(workbenchSource, /PersonalCard/);
  const worksSource = readFileSync(new URL("./personal-card-works.tsx", import.meta.url), "utf8");
  assert.match(worksSource, /diagnosisContext\.openDiagnosisByReportId\(reportId\)/);
});

test("P3.4b: 混编组档案卡的岗位视角按成员自身岗位标签决定，打开与五处预取共用同一来源", () => {
  assert.match(collaborationWorkbenchSource, /resolveMemberRoleTab/);
  assert.doesNotMatch(collaborationWorkbenchSource, /WORK_GROUP_ROLE_TAB/);
  assert.match(workbenchSource, /const getPersonRole = useCallback/);
  assert.match(workbenchSource, /activeTab=\{personRole\}/);
  assert.equal(workbenchSource.match(/prefetchPerson\(id, year, month, getPersonRole\(id\), evaluationStandardsKey\)/g)?.length, 5);
  assert.doesNotMatch(workbenchSource, /prefetchPerson\(id, year, month, "/);
  assert.doesNotMatch(workbenchSource, /activeTab=\{tab\}/);
});

test("P4.1 & P4.2: 分组面板只调用唯一组长写入入口，严禁出现旧建组/改名/删组操作", () => {
  assert.match(manageDrawerSource, /WorkGroupManageDrawer/);
  assert.match(manageDrawerSource, /assignWorkGroupMemberAction/);
  assert.match(manageDrawerSource, /unassignWorkGroupMemberAction/);
  assert.match(manageDrawerSource, /assignLeaderMembersAction/);
  assert.match(manageDrawerSource, /MAX_LEADER_GROUP_BATCH_ASSIGN_USERS/);
  assert.doesNotMatch(manageDrawerSource, /createWorkGroupAction|renameWorkGroupAction|deleteWorkGroupAction/);
  assert.doesNotMatch(manageDrawerSource, /新建小队|重命名小队|删除小队|确认删除/);
  assert.doesNotMatch(manageDrawerSource, /NEXT_PUBLIC_DYDATA_BACKEND/);
});

test("P4.3: 成员管理只读显示所属组，不再提交旧归属字段或出现旧调组入口", () => {
  assert.match(modulesContentSource, /所属组/);
  assert.doesNotMatch(modulesContentSource, /handleAssignPeerGroup|handleAssignOperatorGroup|assignWorkGroupMemberAction|unassignWorkGroupMemberAction/);
  assert.doesNotMatch(modulesContentSource, /work_peer_group_id|work_operator_group_id/);
});

test("P5.1: 协作管理与抽屉不出现旧按岗位拆组和结构写操作", () => {
  assert.doesNotMatch(listTabSource, /新建小队|重命名小队|删除小队|文案小队|达人小队|运营小队|组长小队/);
  assert.doesNotMatch(manageDrawerSource, /next\/navigation/);
  assert.doesNotMatch(manageDrawerSource, /isDirty\s*=|handleForceClose|handleStartRename|双击/);
});

test("个人档案卡行情带穿透示能与作品明细滚动阴影", () => {
  const growthSource = readFileSync(new URL("./personal-card-growth.tsx", import.meta.url), "utf8");
  const worksSource = readFileSync(new URL("./personal-card-works.tsx", import.meta.url), "utf8");

  assert.match(growthSource, /复盘诊断 →/);
  assert.match(growthSource, /hover:bg-\[#F7F7F6\]/);

  assert.match(worksSource, /table-fixed/);
  assert.match(worksSource, /hover:bg-\[#F7F7F6\]/);
});
