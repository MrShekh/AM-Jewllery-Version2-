import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { erpService } from "@/lib/domain";
import { getAdminMakingChargeSummary } from "@/lib/admin-making-charge";
import { getCastingLossSummary } from "@/lib/casting-loss";
import { getDashboardSchedulerAlerts } from "@/lib/scheduler-service";
import { ensureFlexibleWorkflowSchema } from "@/lib/flexible-workflow-service";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireServerActor();
    await ensureFlexibleWorkflowSchema();
    const sp = req.nextUrl.searchParams;
    const [summary, adminMakingCharge, castingLoss, schedulerAlerts, activeOrders, savedSheets, sheetLossRows] =
      await Promise.all([
        erpService.getDashboardSummary(actor),
        actor.role === "OWNER_ADMIN"
          ? getAdminMakingChargeSummary(actor.organizationId, {
              filter: sp.get("makingFilter"),
              sheetId: sp.get("makingSheetId"),
              month: sp.get("month"),
              from: sp.get("from"),
              to: sp.get("to"),
            })
          : Promise.resolve(null),
        getCastingLossSummary(actor.organizationId, {
          filter: sp.get("castingFilter"),
          month: sp.get("castingMonth"),
          from: sp.get("castingFrom"),
          to: sp.get("castingTo"),
        }),
        getDashboardSchedulerAlerts(actor.organizationId),
        prisma.order.findMany({
          where: { organizationId: actor.organizationId, registerSheetId: null },
          select: {
            status: true,
            initialIssuedMetalWeight: true,
          },
        }),
        prisma.registerSheet.findMany({
          where: { organizationId: actor.organizationId },
          orderBy: { sheetNumber: "desc" },
          include: {
            orders: {
              select: {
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
          },
          select: {
            registerSheetId: true,
            rawMetalLossWeight: true,
          },
        }),
      ]);

    const lossByFolderKey = new Map<string, number>();
    for (const lr of sheetLossRows) {
      const key = lr.registerSheetId || "ACTIVE";
      lossByFolderKey.set(
        key,
        (lossByFolderKey.get(key) || 0) + Number(lr.rawMetalLossWeight || 0)
      );
    }

    const wipByFolderKey = new Map<
      string,
      { bags: number; phys: number; fine: number }
    >();
    for (const w of summary.groupC_productionAndRecovery.wipOrders) {
      const key = w.registerSheetId || "ACTIVE";
      const cur = wipByFolderKey.get(key) ?? { bags: 0, phys: 0, fine: 0 };
      cur.bags += 1;
      cur.phys += Number(w.custodyPhysical || 0);
      cur.fine += Number(w.custodyFine || 0);
      wipByFolderKey.set(key, cur);
    }

    const buildFolderStat = (
      id: string,
      title: string,
      rows: Array<{
        status: string;
        initialIssuedMetalWeight: unknown;
      }>
    ) => {
      const wip = wipByFolderKey.get(id) ?? { bags: 0, phys: 0, fine: 0 };
      return {
        id,
        title,
        orderCount: rows.length,
        inProcessCount: rows.filter(
          (o) =>
            o.status === "CREATED" ||
            o.status === "IN_PROCESS" ||
            o.status === "DRAFT"
        ).length,
        completedCount: rows.filter((o) => o.status === "COMPLETED").length,
        totalIssuedWeight: rows
          .reduce((s, o) => s + Number(o.initialIssuedMetalWeight || 0), 0)
          .toFixed(3),
        totalLossWeight: (lossByFolderKey.get(id) ?? 0).toFixed(3),
        wipBagCount: wip.bags,
        wipPhysicalWeight: wip.phys.toFixed(3),
        wipFineWeight: wip.fine.toFixed(3),
        ...(actor.role === "OWNER_ADMIN"
          ? { totalMakingCharge: adminMakingCharge?.bySheetTotals?.[id] ?? "0.000" }
          : {}),
      };
    };

    const folderSummaries = [
      buildFolderStat("ACTIVE", "Active Sheet (Current)", activeOrders),
      ...savedSheets.map((sh) => buildFolderStat(sh.id, sh.title, sh.orders)),
    ];

    return NextResponse.json({
      ok: true,
      summary,
      adminMakingCharge,
      castingLoss,
      schedulerAlerts,
      folderSummaries,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

