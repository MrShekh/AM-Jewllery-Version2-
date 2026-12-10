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
    const [summary, adminMakingCharge, castingLoss, schedulerAlerts, activeOrders, savedSheets] =
      await Promise.all([
        erpService.getDashboardSummary(actor),
        actor.role === "OWNER_ADMIN"
          ? getAdminMakingChargeSummary(actor.organizationId, {
              filter: sp.get("makingFilter"),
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
            totalRawLossWeight: true,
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
                totalRawLossWeight: true,
              },
            },
          },
        }),
      ]);

    const buildFolderStat = (
      id: string,
      title: string,
      rows: Array<{
        status: string;
        initialIssuedMetalWeight: unknown;
        totalRawLossWeight: unknown;
      }>
    ) => ({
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
      totalLossWeight: rows
        .reduce((s, o) => s + Number(o.totalRawLossWeight || 0), 0)
        .toFixed(3),
    });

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

