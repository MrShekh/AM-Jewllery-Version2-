import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import {
  getFlexibleRecoverySummary,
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
    const data = await getFlexibleRecoverySummary(
      actor.organizationId,
      karigarId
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
    const res = await weighCurrentWork(actor, {
      processVisitId: body.processVisitId ? String(body.processVisitId) : null,
      orderProcessId: body.orderProcessId ? String(body.orderProcessId) : null,
      currentMetalWeight: body.currentMetalWeight,
      currentStoneWeight: body.currentStoneWeight,
      extraMetalReturnedWeight: body.extraMetalReturnedWeight,
      heldByAdminAfterWeigh: Boolean(body.heldByAdminAfterWeigh),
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
