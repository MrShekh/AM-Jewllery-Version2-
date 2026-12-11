import { prisma } from "@/lib/prisma";
import {
  formatKolkataDateYYYYMMDD,
  getTodayBusinessDateString,
  parseBusinessDate,
} from "@/lib/date-and-export";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { ActorContext, PROCESS_DISPLAY_LABELS, ProcessType } from "@/lib/domain/types";

export type SchedulerPriority = "URGENT" | "HIGH" | "NORMAL" | "LOW";

export type SchedulerBucket =
  | "OVERDUE"
  | "DUE_TODAY_TOMORROW"
  | "DUE_SOON_2_3_DAYS"
  | "UPCOMING"
  | "READY"
  | "NO_DUE_DATE"
  | "DELIVERED";

export interface SchedulerOrderItem {
  id: string;
  bagNumber: string;
  orderName: string;
  photoUrl: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  purityLabel: string;
  targetWeight: string | null;
  targetWeightText: string | null;
  size: string | null;
  orderDate: string;
  dueDate: string | null;
  daysRemaining: number | null;
  status: string;
  deliveryStatus: string;
  billingStatus: string;
  priority: SchedulerPriority;
  schedulerNote: string | null;
  bucket: SchedulerBucket;
  activeStageCode: string;
  activeStageLabel: string;
  activeKarigarId: string | null;
  activeKarigarName: string | null;
}

export interface SchedulerAlertsSummary {
  overdueCount: number;
  dueIn2DaysNotReadyCount: number;
  dueIn3DaysNotReadyCount: number;
  urgentCount: number;
  readyCount: number;
  noDueDateCount: number;
}

let ensureTablePromise: Promise<void> | null = null;

/**
 * Ensures OrderScheduleMeta exists in PostgreSQL even if `prisma db push`
 * has not been run yet on production. Strictly metadata — zero stock/gold impact.
 */
async function ensureSchedulerTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "OrderScheduleMeta" (
          "id" TEXT NOT NULL,
          "organizationId" TEXT NOT NULL,
          "orderId" TEXT NOT NULL,
          "priority" TEXT NOT NULL DEFAULT 'NORMAL',
          "schedulerNote" TEXT,
          "updatedById" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "OrderScheduleMeta_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "OrderScheduleMeta_orderId_key"
        ON "OrderScheduleMeta"("orderId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "OrderScheduleMeta_organizationId_priority_idx"
        ON "OrderScheduleMeta"("organizationId", "priority");
      `);
    })().catch((err) => {
      ensureTablePromise = null;
      throw err;
    });
  }
  return ensureTablePromise;
}

function diffDaysYYYYMMDD(targetDate: string, baseDate: string): number {
  const [ty, tm, td] = targetDate.split("-").map(Number);
  const [by, bm, bd] = baseDate.split("-").map(Number);
  const tMs = Date.UTC(ty, tm - 1, td);
  const bMs = Date.UTC(by, bm - 1, bd);
  return Math.round((tMs - bMs) / 86400000);
}

function normalizePriority(raw?: string | null): SchedulerPriority {
  if (raw === "URGENT" || raw === "HIGH" || raw === "NORMAL" || raw === "LOW") {
    return raw;
  }
  return "NORMAL";
}

function priorityRank(p: SchedulerPriority): number {
  switch (p) {
    case "URGENT":
      return 0;
    case "HIGH":
      return 1;
    case "NORMAL":
      return 2;
    case "LOW":
      return 3;
  }
}

export async function getSchedulerWorkspace(
  organizationId: string,
  options?: { includeDelivered?: boolean }
) {
  await ensureSchedulerTable();
  const todayDate = getTodayBusinessDateString();
  const includeDelivered = Boolean(options?.includeDelivered);

  const orders = await prisma.order.findMany({
    where: {
      organizationId,
      status: {
        notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"],
      },
      ...(includeDelivered ? {} : { deliveryStatus: "NOT_DELIVERED" }),
    },
    include: {
      customer: {
        select: { id: true, name: true, customerCode: true },
      },
      purity: {
        select: { displayLabel: true },
      },
      scheduleMeta: true,
      processes: {
        orderBy: { sequenceOrder: "asc" },
        include: {
          assignedKarigar: { select: { id: true, name: true } },
        },
      },
      processVisits: {
        where: { status: { in: ["OPEN", "PARTIAL"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          karigar: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [{ orderDate: "desc" }],
  });

  const items: SchedulerOrderItem[] = [];
  const customerMap = new Map<string, { id: string; name: string }>();
  const karigarMap = new Map<string, { id: string; name: string }>();
  const stageMap = new Map<string, string>();

  let overdueCount = 0;
  let dueIn2DaysNotReadyCount = 0;
  let dueIn3DaysNotReadyCount = 0;
  let urgentCount = 0;
  let readyCount = 0;
  let noDueDateCount = 0;

  for (const o of orders) {
    const orderDate = formatKolkataDateYYYYMMDD(o.orderDate);
    const dueDate = o.dueDate ? formatKolkataDateYYYYMMDD(o.dueDate) : null;
    const daysRemaining = dueDate ? diffDaysYYYYMMDD(dueDate, todayDate) : null;
    const isReady = o.status === "COMPLETED";
    const isDelivered = o.deliveryStatus === "DELIVERED";
    const priority = normalizePriority(o.scheduleMeta?.priority);

    let bucket: SchedulerBucket;
    if (isDelivered) {
      bucket = "DELIVERED";
    } else if (isReady) {
      bucket = "READY";
    } else if (daysRemaining === null) {
      bucket = "NO_DUE_DATE";
    } else if (daysRemaining < 0) {
      bucket = "OVERDUE";
    } else if (daysRemaining <= 1) {
      bucket = "DUE_TODAY_TOMORROW";
    } else if (daysRemaining <= 3) {
      bucket = "DUE_SOON_2_3_DAYS";
    } else {
      bucket = "UPCOMING";
    }

    if (!isDelivered) {
      if (!isReady && daysRemaining !== null) {
        if (daysRemaining < 0) overdueCount++;
        if (daysRemaining >= 0 && daysRemaining <= 2) dueIn2DaysNotReadyCount++;
        if (daysRemaining >= 0 && daysRemaining <= 3) dueIn3DaysNotReadyCount++;
      }
      if (!isReady && priority === "URGENT") urgentCount++;
      if (isReady) readyCount++;
      if (!isReady && dueDate === null) noDueDateCount++;
    }

    const activeProc =
      o.processes.find((p) => p.status === "IN_PROGRESS" || p.status === "PARTIAL_RETURN") ||
      o.processes.find((p) => p.status === "PENDING") ||
      null;

    let activeStageCode = "CREATED";
    let activeStageLabel = "Not Started";
    if (isDelivered) {
      activeStageCode = "DELIVERED";
      activeStageLabel = "Delivered";
    } else if (isReady) {
      activeStageCode = "COMPLETED";
      activeStageLabel = "Ready (Completed)";
    } else if (activeProc) {
      activeStageCode = activeProc.processType;
      activeStageLabel =
        PROCESS_DISPLAY_LABELS[activeProc.processType as ProcessType] ||
        activeProc.processType;
    }

    const openVisit = o.processVisits[0] || null;
    const activeKarigarId =
      openVisit?.karigar?.id || activeProc?.assignedKarigar?.id || null;
    const activeKarigarName =
      openVisit?.karigar?.name || activeProc?.assignedKarigar?.name || null;

    customerMap.set(o.customer.id, { id: o.customer.id, name: o.customer.name });
    if (activeKarigarId && activeKarigarName) {
      karigarMap.set(activeKarigarId, { id: activeKarigarId, name: activeKarigarName });
    }
    stageMap.set(activeStageCode, activeStageLabel);

    items.push({
      id: o.id,
      bagNumber: o.bagNumber,
      orderName: o.orderName,
      photoUrl: o.photoUrl,
      customerId: o.customer.id,
      customerName: o.customer.name,
      customerCode: o.customer.customerCode,
      purityLabel: o.purity.displayLabel,
      targetWeight: o.targetWeight ? Number(o.targetWeight).toFixed(3) : null,
      targetWeightText: o.targetWeightText ?? null,
      size: o.size ?? null,
      orderDate,
      dueDate,
      daysRemaining,
      status: o.status,
      deliveryStatus: o.deliveryStatus,
      billingStatus: o.billingStatus,
      priority,
      schedulerNote: o.scheduleMeta?.schedulerNote ?? null,
      bucket,
      activeStageCode,
      activeStageLabel,
      activeKarigarId,
      activeKarigarName,
    });
  }

  // Sort by Priority (URGENT first), then earliest dueDate, then orderDate
  items.sort((a, b) => {
    const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
    if (pDiff !== 0) return pDiff;
    if (a.daysRemaining !== null && b.daysRemaining !== null) {
      if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
    } else if (a.daysRemaining !== null) {
      return -1;
    } else if (b.daysRemaining !== null) {
      return 1;
    }
    return b.orderDate.localeCompare(a.orderDate);
  });

  const alerts: SchedulerAlertsSummary = {
    overdueCount,
    dueIn2DaysNotReadyCount,
    dueIn3DaysNotReadyCount,
    urgentCount,
    readyCount,
    noDueDateCount,
  };

  return {
    todayDate,
    alerts,
    orders: items,
    filterOptions: {
      customers: Array.from(customerMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
      karigars: Array.from(karigarMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
      stages: Array.from(stageMap.entries()).map(([code, label]) => ({
        code,
        label,
      })),
    },
  };
}

export async function getDashboardSchedulerAlerts(
  organizationId: string
): Promise<SchedulerAlertsSummary> {
  await ensureSchedulerTable();
  const todayDate = getTodayBusinessDateString();

  const orders = await prisma.order.findMany({
    where: {
      organizationId,
      status: {
        notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"],
      },
      deliveryStatus: "NOT_DELIVERED",
    },
    select: {
      status: true,
      dueDate: true,
      scheduleMeta: {
        select: { priority: true },
      },
    },
  });

  let overdueCount = 0;
  let dueIn2DaysNotReadyCount = 0;
  let dueIn3DaysNotReadyCount = 0;
  let urgentCount = 0;
  let readyCount = 0;
  let noDueDateCount = 0;

  for (const o of orders) {
    const isReady = o.status === "COMPLETED";
    const priority = normalizePriority(o.scheduleMeta?.priority);
    if (isReady) {
      readyCount++;
      continue;
    }
    if (priority === "URGENT") urgentCount++;
    if (!o.dueDate) {
      noDueDateCount++;
      continue;
    }
    const dueStr = formatKolkataDateYYYYMMDD(o.dueDate);
    const days = diffDaysYYYYMMDD(dueStr, todayDate);
    if (days < 0) overdueCount++;
    if (days >= 0 && days <= 2) dueIn2DaysNotReadyCount++;
    if (days >= 0 && days <= 3) dueIn3DaysNotReadyCount++;
  }

  return {
    overdueCount,
    dueIn2DaysNotReadyCount,
    dueIn3DaysNotReadyCount,
    urgentCount,
    readyCount,
    noDueDateCount,
  };
}

export async function updateOrderSchedule(
  actor: ActorContext,
  input: {
    orderId: string;
    priority?: SchedulerPriority;
    dueDate?: string | null;
    schedulerNote?: string | null;
  }
) {
  if (actor.role !== "OWNER_ADMIN" && actor.role !== "OPERATOR") {
    throw new ForbiddenError("Only Admin or Operator can update order schedules");
  }
  await ensureSchedulerTable();

  const order = await prisma.order.findFirst({
    where: {
      id: input.orderId,
      organizationId: actor.organizationId,
    },
    select: { id: true, dueDate: true },
  });
  if (!order) {
    throw new NotFoundError("Order not found");
  }

  if (input.priority !== undefined) {
    if (!["URGENT", "HIGH", "NORMAL", "LOW"].includes(input.priority)) {
      throw new ValidationError(`Invalid priority: ${input.priority}`);
    }
  }

  // Strictly update Order.dueDate and OrderScheduleMeta — zero stock/gold/ledger changes
  if (input.dueDate !== undefined) {
    const nextDue =
      input.dueDate === null || input.dueDate.trim() === ""
        ? null
        : parseBusinessDate(input.dueDate);
    await prisma.order.update({
      where: { id: order.id },
      data: { dueDate: nextDue },
    });
  }

  if (input.priority !== undefined || input.schedulerNote !== undefined) {
    const existing = await prisma.orderScheduleMeta.findUnique({
      where: { orderId: order.id },
    });
    if (existing) {
      await prisma.orderScheduleMeta.update({
        where: { orderId: order.id },
        data: {
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.schedulerNote !== undefined
            ? { schedulerNote: input.schedulerNote?.trim() || null }
            : {}),
          updatedById: actor.userId,
        },
      });
    } else {
      await prisma.orderScheduleMeta.create({
        data: {
          organizationId: actor.organizationId,
          orderId: order.id,
          priority: input.priority ?? "NORMAL",
          schedulerNote: input.schedulerNote?.trim() || null,
          updatedById: actor.userId,
        },
      });
    }
  }

  return { ok: true };
}
