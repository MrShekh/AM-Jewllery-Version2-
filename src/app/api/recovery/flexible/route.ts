import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import {
  getFlexibleRecoverySummary,
  resumeHeldWork,
  weighCurrentWork,
} from "@/lib/flexible-workflow-service";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireServerActor();
    if (actor.role !== "OWNER_ADMIN" && actor.role !== "OPERATOR") {
      return NextResponse.json(
        { ok: false, error: "Forbidden" },
        { status: 403 }
      );
    }
    const karigarId = req.nextUrl.searchParams.get("karigarId") || undefined;
    const sheetId = req.nextUrl.searchParams.get("sheetId") || undefined;
    const data = await getFlexibleRecoverySummary(
      actor.organizationId,
      karigarId,
      sheetId
    );
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor();
    const body = await req.json();

    if (body.action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (body.action === "BATCH_WEIGH" && Array.isArray(body.items)) {
      const results = [];
      for (const item of body.items) {
        const res = await weighCurrentWork(actor, {
          processVisitId: item.processVisitId ? String(item.processVisitId) : null,
          orderProcessId: item.orderProcessId ? String(item.orderProcessId) : null,
          currentMetalWeight: item.currentMetalWeight,
          currentStoneWeight: item.currentStoneWeight,
          extraMetalReturnedWeight: item.extraMetalReturnedWeight ?? 0,
          heldByAdminAfterWeigh: Boolean(item.heldByAdminAfterWeigh),
          weightIncreaseSource: item.weightIncreaseSource,
          weightIncreaseReason: item.weightIncreaseReason,
          businessDate: item.businessDate,
          notes: item.notes,
        });
        results.push(res);
      }
      return NextResponse.json({ ok: true, count: results.length, results });
    }

    const res = await weighCurrentWork(actor, {
      processVisitId: body.processVisitId ? String(body.processVisitId) : null,
      orderProcessId: body.orderProcessId ? String(body.orderProcessId) : null,
      currentMetalWeight: body.currentMetalWeight,
      currentStoneWeight: body.currentStoneWeight,
      extraMetalReturnedWeight: body.extraMetalReturnedWeight,
      heldByAdminAfterWeigh: Boolean(body.heldByAdminAfterWeigh),
      weightIncreaseSource: body.weightIncreaseSource,
      weightIncreaseReason: body.weightIncreaseReason,
      businessDate: body.businessDate,
      notes: body.notes,
      idempotencyKey: body.idempotencyKey,
    });
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
