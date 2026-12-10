import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { ValidationError } from "@/lib/domain";
import { prisma } from "@/lib/prisma";
import { formatKolkataDateDDMMYYYY } from "@/lib/date-and-export";

export async function GET() {
  try {
    const actor = await requireServerActor();
    const sheets = await prisma.registerSheet.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { sheetNumber: "desc" },
      include: {
        orders: {
          select: {
            status: true,
            initialIssuedMetalWeight: true,
            totalRawLossWeight: true,
          },
        },
      },
    });
    return NextResponse.json({
      ok: true,
      sheets: sheets.map((s) => {
        const liveOrderCount = s.orders.length;
        const liveInProcessCount = s.orders.filter(
          (o) =>
            o.status === "CREATED" ||
            o.status === "IN_PROCESS" ||
            o.status === "DRAFT"
        ).length;
        const liveCompletedCount = s.orders.filter(
          (o) => o.status === "COMPLETED"
        ).length;
        const liveIssued = s.orders.reduce(
          (sum, o) => sum + Number(o.initialIssuedMetalWeight || 0),
          0
        );
        const liveLoss = s.orders.reduce(
          (sum, o) => sum + Number(o.totalRawLossWeight || 0),
          0
        );
        return {
          id: s.id,
          sheetNumber: s.sheetNumber,
          title: s.title,
          orderCount: liveOrderCount,
          inProcessCount: liveInProcessCount,
          completedCount: liveCompletedCount,
          totalIssuedWeight: liveIssued.toFixed(3),
          totalLossWeight: liveLoss.toFixed(3),
          closedAt: s.closedAt.toISOString(),
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);
    const body = await req.json().catch(() => ({}));
    const customTitle =
      typeof body.title === "string" ? body.title.trim() : "";

    const result = await prisma.$transaction(async (tx) => {
      // Move ALL current active-sheet orders (ongoing, created, completed) into this named folder.
      // registerSheetId is strictly organizational metadata — zero stock, custody, or ledger impact.
      const activeOrders = await tx.order.findMany({
        where: {
          organizationId: actor.organizationId,
          registerSheetId: null,
        },
        select: {
          id: true,
          initialIssuedMetalWeight: true,
          totalRawLossWeight: true,
        },
      });

      if (activeOrders.length === 0) {
        throw new ValidationError(
          "No orders in the active sheet to archive into a folder."
        );
      }

      const lastSheet = await tx.registerSheet.findFirst({
        where: { organizationId: actor.organizationId },
        orderBy: { sheetNumber: "desc" },
        select: { sheetNumber: true },
      });
      const nextNum = (lastSheet?.sheetNumber ?? 0) + 1;
      const now = new Date();
      const title =
        customTitle ||
        `Sheet #${nextNum} (${formatKolkataDateDDMMYYYY(now)})`;

      let totalIssued = 0;
      let totalLoss = 0;
      for (const o of activeOrders) {
        totalIssued += Number(o.initialIssuedMetalWeight || 0);
        totalLoss += Number(o.totalRawLossWeight || 0);
      }

      const sheet = await tx.registerSheet.create({
        data: {
          organizationId: actor.organizationId,
          sheetNumber: nextNum,
          title,
          orderCount: activeOrders.length,
          totalIssuedWeight: totalIssued.toFixed(6),
          totalLossWeight: totalLoss.toFixed(6),
          closedAt: now,
          closedById: actor.userId,
        },
      });

      await tx.order.updateMany({
        where: {
          id: { in: activeOrders.map((o) => o.id) },
        },
        data: { registerSheetId: sheet.id },
      });

      return sheet;
    });

    return NextResponse.json({
      ok: true,
      sheet: {
        id: result.id,
        sheetNumber: result.sheetNumber,
        title: result.title,
        orderCount: result.orderCount,
        totalIssuedWeight: Number(result.totalIssuedWeight).toFixed(3),
        totalLossWeight: Number(result.totalLossWeight).toFixed(3),
        closedAt: result.closedAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "MOVE_TO_SHEET") {
      const orderIds: string[] = Array.isArray(body.orderIds)
        ? body.orderIds.map(String).filter(Boolean)
        : body.orderId
        ? [String(body.orderId).trim()].filter(Boolean)
        : [];
      if (orderIds.length === 0) {
        throw new ValidationError("orderId or orderIds is required");
      }
      const rawTarget =
        body.targetSheetId === null || body.targetSheetId === undefined
          ? ""
          : String(body.targetSheetId).trim();
      let targetSheetId: string | null = null;
      if (rawTarget && rawTarget !== "ACTIVE") {
        const sheet = await prisma.registerSheet.findFirst({
          where: { id: rawTarget, organizationId: actor.organizationId },
          select: { id: true },
        });
        if (!sheet) {
          throw new ValidationError("Target sheet folder not found");
        }
        targetSheetId = sheet.id;
      }
      const updated = await prisma.order.updateMany({
        where: {
          id: { in: orderIds },
          organizationId: actor.organizationId,
        },
        data: { registerSheetId: targetSheetId },
      });
      return NextResponse.json({
        ok: true,
        movedCount: updated.count,
        targetSheetId,
      });
    }

    if (action === "MOVE_TO_ACTIVE") {
      const orderId = String(body.orderId || "").trim();
      if (!orderId) {
        throw new ValidationError("orderId is required");
      }
      const updated = await prisma.order.updateMany({
        where: {
          id: orderId,
          organizationId: actor.organizationId,
        },
        data: { registerSheetId: null },
      });
      return NextResponse.json({
        ok: true,
        movedCount: updated.count,
      });
    }

    if (action === "MOVE_UNSTARTED_TO_ACTIVE") {
      const sourceSheetId = String(body.sourceSheetId || "").trim();
      if (!sourceSheetId) {
        throw new ValidationError("sourceSheetId is required");
      }
      const updated = await prisma.order.updateMany({
        where: {
          organizationId: actor.organizationId,
          registerSheetId: sourceSheetId,
          status: "CREATED",
        },
        data: { registerSheetId: null },
      });
      return NextResponse.json({
        ok: true,
        movedCount: updated.count,
      });
    }

    throw new ValidationError(`Unknown action: ${action}`);
  } catch (err) {
    return handleApiError(err);
  }
}
