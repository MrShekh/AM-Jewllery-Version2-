import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import {
  addGoldToVisit,
  getOrderFlexibleWorkspace,
  giveForWork,
  receiveWork,
  resumeHeldWork,
  updateStonesOnVisit,
  weighCurrentWork,
} from "@/lib/flexible-workflow-service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireServerActor();
    if (actor.role !== "OWNER_ADMIN" && actor.role !== "OPERATOR") {
      return NextResponse.json(
        { ok: false, error: "Forbidden" },
        { status: 403 }
      );
    }
    const { id } = await context.params;
    const data = await getOrderFlexibleWorkspace(actor.organizationId, id);
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireServerActor();
    const { id } = await context.params;
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "GIVE_FOR_WORK") {
      const res = await giveForWork(actor, {
        orderId: id,
        processType: String(body.processType || ""),
        karigarId: String(body.karigarId || ""),
        pieceMetalWeight: body.pieceMetalWeight,
        pieceStoneWeight: body.pieceStoneWeight,
        freshGoldFromAdmin: body.freshGoldFromAdmin,
        businessDate: body.businessDate,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "ADD_GOLD") {
      const res = await addGoldToVisit(actor, {
        processVisitId: String(body.processVisitId || ""),
        addedGoldWeight: body.addedGoldWeight,
        businessDate: body.businessDate,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "UPDATE_STONES") {
      const res = await updateStonesOnVisit(actor, {
        processVisitId: String(body.processVisitId || ""),
        componentType: String(body.componentType || "AD/KL"),
        direction: body.direction === "REMOVED_LOST" ? "REMOVED_LOST" : "ADDED",
        weightGrams: body.weightGrams,
        pieces: body.pieces ? Number(body.pieces) : 0,
        notes: body.notes,
      });
      return NextResponse.json(res);
    }

    if (action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "WEIGH_CURRENT_WORK") {
      const res = await weighCurrentWork(actor, {
        processVisitId: String(body.processVisitId || ""),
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
    }

    if (action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "RECEIVE_WORK") {
      const res = await receiveWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        returnedMetalWeight: body.returnedMetalWeight,
        returnedStoneWeight: body.returnedStoneWeight,
        extraMetalReturnedWeight: body.extraMetalReturnedWeight,
        weightIncreaseSource: body.weightIncreaseSource,
        weightIncreaseReason: body.weightIncreaseReason,
        businessDate: body.businessDate,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    if (action === "RESUME_HELD_WORK") {
      const res = await resumeHeldWork(actor, {
        processVisitId: String(body.processVisitId || ""),
        businessDate: body.businessDate,
        idempotencyKey: body.idempotencyKey,
      });
      return NextResponse.json(res);
    }

    return NextResponse.json(
      { ok: false, error: `Unknown action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
