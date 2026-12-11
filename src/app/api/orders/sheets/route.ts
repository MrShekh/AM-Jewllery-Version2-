import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { ValidationError } from "@/lib/domain";
import { ensureFlexibleWorkflowSchema } from "@/lib/flexible-workflow-service";
import { prisma } from "@/lib/prisma";
import { formatKolkataDateDDMMYYYY } from "@/lib/date-and-export";

export async function GET() {
  try {
    const actor = await requireServerActor();
    await ensureFlexibleWorkflowSchema();
    const [sheets, lossRows] = await Promise.all([
      prisma.registerSheet.findMany({
        where: { organizationId: actor.organizationId },
        orderBy: { sheetNumber: "desc" },
        include: {
          orders: {
            select: {
              id: true,
              status: true,
              initialIssuedMetalWeight: true,
            },
          },
        },
      }),
      prisma.processLossRecord.findMany({
        where: {
          organizationId: actor.organizationId,
          eligibilityStatus: { not: "VOIDED" },
          order: {
            status: { notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"] },
          },
        },
        select: {
          orderId: true,
          registerSheetId: true,
          rawMetalLossWeight: true,
        },
      }),
    ]);

    const lossBySheet = new Map<string, number>();
    const orderIdsBySheet = new Map<string, Set<string>>();
    for (const lr of lossRows) {
      if (!lr.registerSheetId) continue;
      lossBySheet.set(
        lr.registerSheetId,
        (lossBySheet.get(lr.registerSheetId) || 0) +
          Number(lr.rawMetalLossWeight || 0)
      );
      if (!orderIdsBySheet.has(lr.registerSheetId)) {
        orderIdsBySheet.set(lr.registerSheetId, new Set());
      }
      orderIdsBySheet.get(lr.registerSheetId)!.add(lr.orderId);
    }

    return NextResponse.json({
      ok: true,
      sheets: sheets.map((s) => {
        const unionOrderIds = new Set<string>(s.orders.map((o) => o.id));
        const extraIds = orderIdsBySheet.get(s.id);
        if (extraIds) {
          for (const oid of extraIds) unionOrderIds.add(oid);
        }
        const liveOrderCount = unionOrderIds.size;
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
        const liveLoss = lossBySheet.get(s.id) ?? 0;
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
    await ensureFlexibleWorkflowSchema();
    const body = await req.json().catch(() => ({}));
    const customTitle =
      typeof body.title === "string" ? body.title.trim() : "";
    const keepUnfinishedInActive = body.keepUnfinishedInActive !== false;

    const result = await prisma.$transaction(async (tx) => {
      // Stamp ALL currently active visits & losses into this folder.
      // When keepUnfinishedInActive is true, completed/delivered/cancelled orders archive into the folder,
      // while unfinished bags stay in Active Sheet so subsequent stages track cleanly in the new month.
      const [activeOrders, activeLosses, activeVisitsCount] = await Promise.all([
        tx.order.findMany({
          where: {
            organizationId: actor.organizationId,
            registerSheetId: null,
          },
          select: {
            id: true,
            status: true,
            deliveryStatus: true,
            initialIssuedMetalWeight: true,
          },
        }),
        tx.processLossRecord.findMany({
          where: {
            organizationId: actor.organizationId,
            registerSheetId: null,
            eligibilityStatus: { not: "VOIDED" },
          },
          select: {
            id: true,
            rawMetalLossWeight: true,
          },
        }),
        tx.processVisit.count({
          where: {
            organizationId: actor.organizationId,
            registerSheetId: null,
          },
        }),
      ]);

      if (
        activeOrders.length === 0 &&
        activeLosses.length === 0 &&
        activeVisitsCount === 0
      ) {
        throw new ValidationError(
          "No active-sheet orders or losses to save into a folder."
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

      const ordersToArchive = keepUnfinishedInActive
        ? activeOrders.filter(
            (o) =>
              o.status === "COMPLETED" ||
              o.status === "CANCELLED" ||
              o.deliveryStatus === "DELIVERED"
          )
        : activeOrders;

      let totalIssued = 0;
      for (const o of ordersToArchive) {
        totalIssued += Number(o.initialIssuedMetalWeight || 0);
      }
      let totalLoss = 0;
      for (const l of activeLosses) {
        totalLoss += Number(l.rawMetalLossWeight || 0);
      }

      const sheet = await tx.registerSheet.create({
        data: {
          organizationId: actor.organizationId,
          sheetNumber: nextNum,
          title,
          orderCount: ordersToArchive.length,
          totalIssuedWeight: totalIssued.toFixed(6),
          totalLossWeight: totalLoss.toFixed(6),
          closedAt: now,
          closedById: actor.userId,
        },
      });

      await tx.processVisit.updateMany({
        where: {
          organizationId: actor.organizationId,
          registerSheetId: null,
        },
        data: { registerSheetId: sheet.id },
      });

      await tx.processLossRecord.updateMany({
        where: {
          organizationId: actor.organizationId,
          registerSheetId: null,
        },
        data: { registerSheetId: sheet.id },
      });

      if (ordersToArchive.length > 0) {
        await tx.order.updateMany({
          where: {
            id: { in: ordersToArchive.map((o) => o.id) },
          },
          data: { registerSheetId: sheet.id },
        });
      }

      return {
        sheet,
        archivedOrderCount: ordersToArchive.length,
        keptUnfinishedCount: activeOrders.length - ordersToArchive.length,
        stampedLossCount: activeLosses.length,
      };
    });

    return NextResponse.json({
      ok: true,
      sheet: {
        id: result.sheet.id,
        sheetNumber: result.sheet.sheetNumber,
        title: result.sheet.title,
        orderCount: result.archivedOrderCount,
        keptUnfinishedCount: result.keptUnfinishedCount,
        stampedLossCount: result.stampedLossCount,
        totalIssuedWeight: Number(result.sheet.totalIssuedWeight).toFixed(3),
        totalLossWeight: Number(result.sheet.totalLossWeight).toFixed(3),
        closedAt: result.sheet.closedAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN", "OPERATOR"]);
    await ensureFlexibleWorkflowSchema();
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "MOVE_LOSS_TO_SHEET") {
      const lossRecordId = String(body.lossRecordId || "").trim();
      if (!lossRecordId) {
        throw new ValidationError("lossRecordId is required");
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

      const existingLoss = await prisma.processLossRecord.findFirst({
        where: { id: lossRecordId, organizationId: actor.organizationId },
        select: { id: true, processVisitId: true },
      });
      if (!existingLoss) {
        throw new ValidationError("Process loss record not found");
      }

      await prisma.$transaction(async (tx) => {
        await tx.processLossRecord.updateMany({
          where: { id: existingLoss.id, organizationId: actor.organizationId },
          data: { registerSheetId: targetSheetId },
        });
        if (existingLoss.processVisitId) {
          await tx.processVisit.updateMany({
            where: {
              id: existingLoss.processVisitId,
              organizationId: actor.organizationId,
            },
            data: { registerSheetId: targetSheetId },
          });
        }
      });

      return NextResponse.json({
        ok: true,
        lossRecordId: existingLoss.id,
        targetSheetId,
      });
    }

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
