import { NextRequest, NextResponse } from "next/server";
import { requireAdminActor } from "@/app/api/admin/auth-helper";
import { canAccessAdminPath } from "@/lib/analytics-access";
import { buildPermissionContextForActor } from "@/lib/current-permission-context";
import { resolveVideoReviewReadOnlyScope } from "@/lib/data-access-scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadAuthorContentWorks } from "@/lib/loaders/author-content-works";
import { AppError, toErrorResponse } from "@/lib/errors";
import { createRequestContext } from "@/lib/request-context";
import { observeRequest } from "@/lib/observability";
import { withTimeout } from "@/lib/timeout";
import { loadOwnedAccounts, queryProfiles, queryScopedReports } from "@/lib/collaboration/data/reports";
import { formatShanghaiDateOnly } from "@/lib/business-time";
import { STATS_START_DATE } from "@/lib/collaboration/domain/types";
import type { AuthorWorksQueryParams } from "@/lib/content/author-works-domain";
import { resolveAuthorPrimaryRole } from "@/lib/content/author-primary-role";
import { loadWriterCertifications } from "@/lib/writer-certifications";

const dependencies = {
  requireAdminActor, buildPermissionContext: buildPermissionContextForActor,
  resolveReadScope: resolveVideoReviewReadOnlyScope, createClient: createAdminClient, loadWorks: loadAuthorContentWorks,
};
export async function buildAuthorWorksResponse(request: NextRequest, deps = dependencies) {
  const context = createRequestContext({ request, route: "/api/admin/content/author", operation: "read" });
  try {
    const auth = await deps.requireAdminActor();
    if ("error" in auth) throw new AppError({ message: "作者作品鉴权失败", code: auth.status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN" });
    if (!canAccessAdminPath("/admin/content", auth.actor.role, auth.actor.permissions)) throw new AppError({ message: "作者作品加载失败", code: "FORBIDDEN" });
    const q = request.nextUrl.searchParams;
    const userId = q.get("userId") ?? "";
    const timeRange = q.get("timeRange") ?? "30d";
    const sortField = q.get("sortField") ?? "published_at";
    const sortDir = q.get("sortDir") ?? "desc";
    const pageSize = Number(q.get("pageSize") ?? 100);
    const page = Number(q.get("page") ?? 1);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) ||
      !["30d", "thisMonth", "lastMonth", "all"].includes(timeRange) ||
      !["published_at", "play_count"].includes(sortField) || !["desc", "asc"].includes(sortDir) ||
      (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) || !Number.isInteger(page) || page < 1 || page > 10000) {
      throw new AppError({ message: "作者作品加载失败", code: "INVALID_INPUT", publicMessage: "作者或筛选参数不正确" });
    }
    const permissionContext = await deps.buildPermissionContext(auth.actor, { perspective: "team", teamId: auth.actor.teamId ?? null });
    if (!permissionContext) throw new AppError({ message: "作者作品加载失败", code: "FORBIDDEN" });
    const client = deps.createClient();
    const scope = await deps.resolveReadScope(client, permissionContext.scope);
    if (!scope.visibleUserIds.includes(userId)) throw new AppError({ message: "作者作品加载失败", code: "FORBIDDEN" });
    const result = await withTimeout(async () => {
      const profile = await queryProfiles<{ name: string | null }>(
        fields => client.from("profiles").select(fields).eq("id", userId).maybeSingle(),
      );
      if (profile.error) throw new AppError({ message: "作者作品加载失败", code: "DEPENDENCY_FAILED" });
      if (!profile.data) throw new AppError({ message: "作者作品加载失败", code: "NOT_FOUND" });
      const today = formatShanghaiDateOnly();
      const [signedRows, ownAccounts, certifications] = await Promise.all([queryScopedReports({
        supabase: client,
        visibleUserIds: scope.visibleUserIds,
        start: STATS_START_DATE,
        end: today,
        assignedUserId: userId,
      }), loadOwnedAccounts(client, userId), loadWriterCertifications(client, [userId])]);
      const ownAccountIds = ownAccounts.map((account) => account.id);
      const talentRows = await queryScopedReports({
        supabase: client,
        visibleUserIds: scope.visibleUserIds,
        start: STATS_START_DATE,
        end: today,
        accountIds: ownAccountIds,
      });
      const primaryRole = resolveAuthorPrimaryRole({
        userId, reports: [...signedRows, ...talentRows], ownAccountIds,
        writerCertified: certifications.some((item) => item.userId === userId && item.certified),
      });
      return deps.loadWorks({ supabase: client, scope, permissionInfo: permissionContext.permissionInfo,
        perspective: "team", teamId: scope.teamId, author: { userId, name: profile.data.name ?? "未命名成员", primaryRole },
        params: { userId, timeRange, sortField, sortDir, pageSize, page } as AuthorWorksQueryParams });
    }, { timeoutMs: 25000, operation: "load_author_content_works" });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error, context);
  }
}
export async function GET(request: NextRequest) {
  const context = createRequestContext({ request, route: "/api/admin/content/author", operation: "read" });
  return observeRequest(context, () => buildAuthorWorksResponse(request));
}
