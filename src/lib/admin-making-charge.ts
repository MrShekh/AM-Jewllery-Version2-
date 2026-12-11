import { prisma } from "@/lib/prisma";

export type MakingChargeFilter = "today" | "month" | "range" | "all";

export interface AdminMakingChargeBillItem {
  billId: string;
  billNumber: string;
  billDate: string;
  customerId?: string;
  customerName?: string;
  sheetLabel?: string;
  amountRupees: number;
}

export interface AdminMakingChargeSummary {
  filter: MakingChargeFilter;
  sheetId: string;
  fromDate: string;
  toDate: string;
  month: string;
  totalRupees: string;
  billCount: number;
  bySheetTotals: Record<string, string>;
  bills: AdminMakingChargeBillItem[];
}

export function toIstYmd(d: Date): string {
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export function allocateBillMakingAcrossSheets(input: {
  billAmount: number;
  billDate: string;
  lines: Array<{
    orderId: string | null;
    makingChargeFine: number;
    fineGold: number;
  }>;
  orderSheetMap: Map<string, string>;
  savedSheetsAsc: Array<{ id: string; closedDateYmd: string }>;
}): Map<string, number> {
  const result = new Map<string, number>();
  const totalMg = Math.round(Math.max(0, input.billAmount) * 1000);
  if (totalMg <= 0) return result;

  const orderLines = input.lines.filter(
    (l) => l.orderId && input.orderSheetMap.has(l.orderId)
  );

  if (orderLines.length === 0) {
    // Direct / historical bill without linked orders: map strictly once by close date
    const matched = input.savedSheetsAsc.find(
      (sh) => input.billDate <= sh.closedDateYmd
    );
    result.set(matched ? matched.id : "ACTIVE", totalMg / 1000);
    return result;
  }

  // Group weights by folder key (registerSheetId || "ACTIVE")
  const byMaking = new Map<string, number>();
  const byFineGold = new Map<string, number>();
  const byCount = new Map<string, number>();

  for (const l of orderLines) {
    const key = input.orderSheetMap.get(l.orderId!)!;
    byMaking.set(key, (byMaking.get(key) || 0) + Math.max(0, l.makingChargeFine));
    byFineGold.set(key, (byFineGold.get(key) || 0) + Math.max(0, l.fineGold));
    byCount.set(key, (byCount.get(key) || 0) + 1);
  }

  const totalMaking = Array.from(byMaking.values()).reduce((a, b) => a + b, 0);
  const totalFineGold = Array.from(byFineGold.values()).reduce((a, b) => a + b, 0);
  const weights =
    totalMaking > 0 ? byMaking : totalFineGold > 0 ? byFineGold : byCount;

  const entries = Array.from(weights.entries()).filter(([, w]) => w > 0);
  if (entries.length === 0) {
    const firstKey = input.orderSheetMap.get(orderLines[0].orderId!) || "ACTIVE";
    result.set(firstKey, totalMg / 1000);
    return result;
  }
  if (entries.length === 1) {
    result.set(entries[0][0], totalMg / 1000);
    return result;
  }

  // Multi-sheet bill: proportional split in whole milligrams (remainder distributed to largest)
  const weightSum = entries.reduce((s, [, w]) => s + w, 0);
  const shares = entries.map(([key, w]) => ({
    key,
    weight: w,
    mg: Math.floor((totalMg * w) / weightSum),
  }));
  let rem = totalMg - shares.reduce((s, x) => s + x.mg, 0);
  const byLargest = [...shares].sort((a, b) => b.weight - a.weight);
  for (let i = 0; i < rem; i++) {
    byLargest[i % byLargest.length].mg += 1;
  }
  for (const s of shares) {
    if (s.mg > 0) result.set(s.key, s.mg / 1000);
  }
  return result;
}

function getIstTodayYmd(): string {
  // Asia/Kolkata is UTC+05:30
  const istMs = Date.now() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getMonthBounds(monthYyyyMm: string): { fromDate: string; toDate: string; month: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthYyyyMm);
  const todayYmd = getIstTodayYmd();
  const year = match ? Number(match[1]) : Number(todayYmd.slice(0, 4));
  const monthNum = match ? Number(match[2]) : Number(todayYmd.slice(5, 7));
  const safeMonth = Math.min(12, Math.max(1, monthNum));
  const lastDay = new Date(Date.UTC(year, safeMonth, 0)).getUTCDate();
  const mm = String(safeMonth).padStart(2, "0");
  return {
    month: `${year}-${mm}`,
    fromDate: `${year}-${mm}-01`,
    toDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

export async function recordBillAdminMakingCharge(input: {
  organizationId: string;
  actorId: string;
  billId: string;
  billNumber: string;
  billDate: Date;
  customerId: string;
  amountRupees: number;
}): Promise<void> {
  const safeAmount = Number.isFinite(input.amountRupees)
    ? Math.max(0, Math.floor(input.amountRupees * 1000 + 1e-9) / 1000)
    : 0;
  const billDateIst = new Date(input.billDate.getTime() + 330 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  await prisma.auditEvent.deleteMany({
    where: {
      organizationId: input.organizationId,
      entityType: "BILL_ADMIN_MAKING_CHARGE",
      entityId: input.billId,
    },
  });

  await prisma.auditEvent.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      entityType: "BILL_ADMIN_MAKING_CHARGE",
      entityId: input.billId,
      action: "ADMIN_MAKING_CHARGE_RECORDED",
      summary: `Admin internal making charge ₹${safeAmount.toFixed(2)} for Bill ${input.billNumber}`,
      metadataJson: JSON.stringify({
        billId: input.billId,
        billNumber: input.billNumber,
        billDate: billDateIst,
        customerId: input.customerId,
        amountRupees: safeAmount,
      }),
    },
  });
}

export async function getAdminMakingChargeSummary(
  organizationId: string,
  options?: {
    filter?: string | null;
    sheetId?: string | null;
    month?: string | null;
    from?: string | null;
    to?: string | null;
  }
): Promise<AdminMakingChargeSummary> {
  const todayYmd = getIstTodayYmd();
  const rawFilter = options?.filter;
  const filter: MakingChargeFilter =
    rawFilter === "month" || rawFilter === "range" || rawFilter === "all"
      ? rawFilter
      : "today";
  const sheetId = (options?.sheetId && options.sheetId.trim()) || "ALL";

  let fromDate = todayYmd;
  let toDate = todayYmd;
  let month = todayYmd.slice(0, 7);

  if (filter === "month") {
    const bounds = getMonthBounds(options?.month || month);
    fromDate = bounds.fromDate;
    toDate = bounds.toDate;
    month = bounds.month;
  } else if (filter === "range") {
    const f = options?.from && /^\d{4}-\d{2}-\d{2}$/.test(options.from) ? options.from : todayYmd;
    const t = options?.to && /^\d{4}-\d{2}-\d{2}$/.test(options.to) ? options.to : f;
    fromDate = f <= t ? f : t;
    toDate = f <= t ? t : f;
  } else if (filter === "all") {
    fromDate = "ALL";
    toDate = "ALL";
  }

  const [events, savedSheets] = await Promise.all([
    prisma.auditEvent.findMany({
      where: {
        organizationId,
        entityType: "BILL_ADMIN_MAKING_CHARGE",
        action: "ADMIN_MAKING_CHARGE_RECORDED",
      },
      orderBy: { createdAt: "desc" },
      select: {
        entityId: true,
        metadataJson: true,
      },
    }),
    prisma.registerSheet.findMany({
      where: { organizationId },
      orderBy: [{ closedAt: "asc" }, { sheetNumber: "asc" }],
      select: { id: true, title: true, closedAt: true },
    }),
  ]);

  const savedSheetsAsc = savedSheets.map((s) => ({
    id: s.id,
    title: s.title,
    closedDateYmd: toIstYmd(s.closedAt),
  }));
  const sheetTitleMap = new Map<string, string>([
    ["ACTIVE", "Active Sheet (Current)"],
    ...savedSheetsAsc.map((s): [string, string] => [s.id, s.title]),
  ]);

  // Keep only the latest entry per billId
  const latestByBill = new Map<string, AdminMakingChargeBillItem>();
  for (const ev of events) {
    if (latestByBill.has(ev.entityId) || !ev.metadataJson) continue;
    try {
      const parsed = JSON.parse(ev.metadataJson) as Partial<AdminMakingChargeBillItem>;
      if (!parsed.billId || !parsed.billDate) continue;
      latestByBill.set(ev.entityId, {
        billId: parsed.billId,
        billNumber: parsed.billNumber || "",
        billDate: parsed.billDate,
        amountRupees: Number(parsed.amountRupees || 0),
      });
    } catch {
      // skip malformed metadata
    }
  }

  const candidateIds = Array.from(latestByBill.keys());
  const nonCancelledBillMap = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      lines: Array<{ orderId: string | null; makingChargeFine: number; fineGold: number }>;
    }
  >();
  const referencedOrderIds = new Set<string>();

  if (candidateIds.length > 0) {
    const validBills = await prisma.customerBill.findMany({
      where: {
        organizationId,
        id: { in: candidateIds },
        status: { not: "CANCELLED" },
      },
      select: {
        id: true,
        customerId: true,
        customer: { select: { name: true } },
        lines: {
          select: {
            orderId: true,
            makingChargeFine: true,
            fineGold: true,
          },
        },
      },
    });
    for (const b of validBills) {
      const mappedLines = b.lines.map((l) => {
        if (l.orderId) referencedOrderIds.add(l.orderId);
        return {
          orderId: l.orderId,
          makingChargeFine: Number(l.makingChargeFine || 0),
          fineGold: Number(l.fineGold || 0),
        };
      });
      nonCancelledBillMap.set(b.id, {
        customerId: b.customerId,
        customerName: b.customer?.name || "",
        lines: mappedLines,
      });
    }
  }

  const orderSheetMap = new Map<string, string>();
  if (referencedOrderIds.size > 0) {
    const orders = await prisma.order.findMany({
      where: {
        organizationId,
        id: { in: Array.from(referencedOrderIds) },
      },
      select: { id: true, registerSheetId: true },
    });
    for (const o of orders) {
      orderSheetMap.set(o.id, o.registerSheetId || "ACTIVE");
    }
  }

  const bySheetNumeric = new Map<string, number>();
  const bills: AdminMakingChargeBillItem[] = [];
  let total = 0;

  for (const item of latestByBill.values()) {
    const billMeta = nonCancelledBillMap.get(item.billId);
    if (!billMeta) continue;
    if (item.amountRupees <= 0) continue;

    const allocations = allocateBillMakingAcrossSheets({
      billAmount: item.amountRupees,
      billDate: item.billDate,
      lines: billMeta.lines,
      orderSheetMap,
      savedSheetsAsc,
    });

    for (const [key, share] of allocations.entries()) {
      bySheetNumeric.set(key, (bySheetNumeric.get(key) || 0) + share);
    }

    if (filter !== "all" && (item.billDate < fromDate || item.billDate > toDate)) {
      continue;
    }

    if (sheetId === "ALL") {
      total += item.amountRupees;
      const sheetNames = Array.from(allocations.keys()).map(
        (k) => sheetTitleMap.get(k) || k
      );
      bills.push({
        ...item,
        customerId: billMeta.customerId,
        customerName: billMeta.customerName,
        sheetLabel: sheetNames.join(" + "),
      });
    } else {
      const sheetShare = allocations.get(sheetId) || 0;
      if (sheetShare <= 0) continue;
      total += sheetShare;
      bills.push({
        ...item,
        amountRupees: sheetShare,
        customerId: billMeta.customerId,
        customerName: billMeta.customerName,
        sheetLabel: sheetTitleMap.get(sheetId) || sheetId,
      });
    }
  }

  const bySheetTotals: Record<string, string> = {};
  for (const [k, v] of bySheetNumeric.entries()) {
    bySheetTotals[k] = v.toFixed(3);
  }

  bills.sort((a, b) => b.billDate.localeCompare(a.billDate) || b.billNumber.localeCompare(a.billNumber));

  return {
    filter,
    sheetId,
    fromDate,
    toDate,
    month,
    totalRupees: total.toFixed(3),
    billCount: bills.length,
    bySheetTotals,
    bills,
  };
}
