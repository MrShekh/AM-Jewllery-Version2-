import { NextRequest, NextResponse } from "next/server";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { erpService } from "@/lib/domain";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const actor = await requireServerActor();
    const purities = await erpService.listPurities(actor);
    return NextResponse.json({
      ok: true,
      purities: purities.map((p) => ({
        ...p,
        touchPercent: p.touchPercent.toFixed(4).replace(/\.?0+$/, ""),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN"]);
    const body = await req.json();
    const purity = await erpService.configurePurity(actor, {
      code: String(body.code || ""),
      displayLabel: String(body.displayLabel || ""),
      karatLabel: String(body.karatLabel || body.displayLabel || ""),
      touchPercent: String(body.touchPercent || ""),
      isFineCategory: Boolean(body.isFineCategory),
      sortOrder: body.sortOrder ? Number(body.sortOrder) : undefined,
    });
    return NextResponse.json({
      ok: true,
      purity: {
        ...purity,
        touchPercent: purity.touchPercent.toFixed(4).replace(/\.?0+$/, ""),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await requireServerActor(["OWNER_ADMIN"]);
    const id = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "Purity id is required" },
        { status: 400 }
      );
    }

    const purity = await prisma.purityDefinition.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!purity) {
      return NextResponse.json(
        { ok: false, error: "Karat / Purity not found" },
        { status: 404 }
      );
    }
    if (purity.isFineCategory || purity.code === "FINE_100") {
      return NextResponse.json(
        { ok: false, error: "Core Fine (24KT / 100%) purity cannot be deleted" },
        { status: 400 }
      );
    }

    const [ordersCount, jtxCount, billLineCount, goldLineCount, nonZeroAccts] =
      await Promise.all([
        prisma.order.count({ where: { purityId: id } }),
        prisma.journalTransaction.count({ where: { purityId: id } }),
        prisma.customerBillLine.count({ where: { purityId: id } }),
        prisma.customerGoldReceiptLine.count({ where: { purityId: id } }),
        prisma.stockAccount.count({
          where: {
            purityId: id,
            OR: [
              { cachedPhysicalBalance: { not: 0 } },
              { cachedFineBalance: { not: 0 } },
            ],
          },
        }),
      ]);

    const usedCount =
      ordersCount + jtxCount + billLineCount + goldLineCount + nonZeroAccts;

    if (usedCount > 0) {
      await prisma.purityDefinition.update({
        where: { id },
        data: { isActive: false },
      });
      return NextResponse.json({
        ok: true,
        deactivated: true,
        message: `${purity.displayLabel} has existing orders/stock history (${ordersCount} orders, ${jtxCount} ledger entries), so it was hidden/deactivated instead of deleted.`,
      });
    }

    await prisma.$transaction([
      prisma.stockAccount.deleteMany({ where: { purityId: id } }),
      prisma.purityDefinition.delete({ where: { id } }),
    ]);

    return NextResponse.json({
      ok: true,
      deleted: true,
      message: `Deleted karat ${purity.displayLabel} (${purity.code}).`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

