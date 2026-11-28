import { NextRequest } from "next/server";
import { requireAdminActor } from "@/app/api/admin/auth-helper";
import { createAdminClient } from "@/lib/supabase/admin";
import { toStringErrorResponse } from "@/lib/errors";
import {
  buildImportSummary,
  buildParsedImportRows,
  loadTopicNameMap,
  parseTopicImportFile,
  TOPIC_IMPORT_MAX_FILE_BYTES,
} from "@/lib/topics/import";
import { type MutationObservation } from "@/lib/observed-mutation";
import { appendObservedMutationResult, observeMutationRequest } from "@/lib/observed-mutation-result";
import { mutationFields, mutationResponse } from "../../mutation-response";

type ImportParseRouteDeps = {
  requireActor?: typeof requireAdminActor;
  createAdmin?: typeof createAdminClient;
  loadTopics?: typeof loadTopicNameMap;
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function handleTopicsLibraryImportParse(
  request: NextRequest,
  deps: ImportParseRouteDeps = {},
  observation?: MutationObservation,
) {
  observation?.mark("auth");
  const auth = deps.requireActor
    ? await deps.requireActor({ requiredPermission: "review_content" })
    : await requireAdminActor({ requiredPermission: "review_content" });
  if ("error" in auth) {
    return mutationResponse({ error: auth.error }, auth.status, observation, { businessSucceeded: false });
  }
  observation?.setDetail?.({ permissionChecked: true });

  observation?.mark("validate");
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return mutationResponse(
      { error: "请求必须是 multipart/form-data 格式" },
      400,
      observation,
      { businessSucceeded: false },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return mutationResponse({ error: "还没有选择要导入的文件" }, 400, observation, { businessSucceeded: false });
  }
  if (file.size > TOPIC_IMPORT_MAX_FILE_BYTES) {
    return mutationResponse({ error: "文件过大，请控制在 2MB 以内" }, 413, observation, { businessSucceeded: false });
  }

  observation?.mark("read");
  const buffer = Buffer.from(await file.arrayBuffer());
  const parsed = parseTopicImportFile(buffer, file.name);
  if (!parsed.ok) {
    return mutationResponse({ error: parsed.message }, parsed.status, observation, { businessSucceeded: false });
  }

  try {
    const adminClient = deps.createAdmin ? deps.createAdmin() : createAdminClient();
    const topicNameMap = await (deps.loadTopics ?? loadTopicNameMap)(adminClient);
    const rows = buildParsedImportRows(parsed.rows, topicNameMap);
    observation?.mark("finalize");
    return mutationResponse(
      {
        fileName: file.name,
        rows,
        summary: buildImportSummary(rows),
      },
      200,
      observation,
      {
        businessSucceeded: true,
        businessStatus: "parsed",
        events: ["topics_library.import.parse.succeeded"],
      },
    );
  } catch (error) {
    const fields = mutationFields({ businessSucceeded: false });
    const events = ["topics_library.import.parse.failed"];
    observation?.setDetail?.({
      ...fields,
      permissionChecked: true,
      businessStatus: null,
      events,
    });
    return toStringErrorResponse({
      code: "DEPENDENCY_FAILED",
      route: "/api/admin/topics-library/import/parse",
      operation: "import-topics-parse",
      request,
      requestId: observation?.requestId,
      status: 500,
      message: "解析文件失败",
      error,
      extraFields: { ...fields, permissionChecked: true, businessStatus: null, events },
    });
  }
}

export async function POST(request: NextRequest) {
  return observeMutationRequest("/api/admin/topics-library/import/parse", request, async (observation) => {
    observation.setDetail?.({
      businessSucceeded: false,
      permissionChecked: false,
      auditStatus: "skipped",
      employeeNotificationStatus: "skipped",
      todoStatus: "skipped",
      compensationRequired: false,
      events: [],
    });
    return appendObservedMutationResult(await handleTopicsLibraryImportParse(request, {}, observation), observation);
  });
}
