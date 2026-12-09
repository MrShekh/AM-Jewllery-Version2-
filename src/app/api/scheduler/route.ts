import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import {
  getSchedulerWorkspace,
  SchedulerPriority,
  updateOrderSchedule,
} from "@/lib/scheduler-service";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireServerActor();
    if (actor.role !== "OWNER_ADMIN" && actor.role !== "OPERATOR") {
      return NextResponse.json(
        { ok: false, error: "Forbidden" },
        { status: 403 }
      );
    }
    const includeDelivered =
      req.nextUrl.searchParams.get("includeDelivered") === "true";
    const data = await getSchedulerWorkspace(actor.organizationId, {
      includeDelivered,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireServerActor();
    const body = (await req.json()) as {
      orderId?: string;
      priority?: SchedulerPriority;
      dueDate?: string | null;
      schedulerNote?: string | null;
    };
    if (!body.orderId) {
      return NextResponse.json(
        { ok: false, error: "orderId is required" },
        { status: 400 }
      );
    }
    const res = await updateOrderSchedule(actor, {
      orderId: body.orderId,
      priority: body.priority,
      dueDate: body.dueDate,
      schedulerNote: body.schedulerNote,
    });
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
