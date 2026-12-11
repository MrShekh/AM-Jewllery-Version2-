import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  calculateFineEquivalent,
  Decimal,
  DecimalInput,
  roundInternal,
  ZERO,
} from "@/lib/decimal";
import {
  formatKolkataDateYYYYMMDD,
  parseBusinessDate,
} from "@/lib/date-and-export";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/domain/errors";
import {
  ActorContext,
  PROCESS_DISPLAY_LABELS,
  ProcessType,
} from "@/lib/domain/types";

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export type WeightIncreaseSource =
  | "KARIGAR_RETAINED_RETURN"
  | "FRESH_ADMIN_GOLD"
  | "CORRECTION";

let ensureFlexSchemaPromise: Promise<void> | null = null;

/**
 * Idempotently ensures new flexible workflow columns/tables exist in PostgreSQL
 * even before `prisma db push` is run manually on production.
 */
export async function ensureFlexibleWorkflowSchema(): Promise<void> {
  if (!ensureFlexSchemaPromise) {
    ensureFlexSchemaPromise = (async () => {
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TYPE "ProcessType" ADD VALUE IF NOT EXISTS 'REPAIRING';
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        DROP INDEX IF EXISTS "OrderProcess_orderId_processType_key";
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "OrderProcess_orderId_processType_idx"
        ON "OrderProcess"("orderId", "processType");
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "ProcessVisit"
        ADD COLUMN IF NOT EXISTS "lastWeighedMetalWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "extraGoldAddedWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "isPieceSplit" BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "heldByAdmin" BOOLEAN NOT NULL DEFAULT false;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "ProcessCheckpoint" (
          "id" TEXT NOT NULL,
          "organizationId" TEXT NOT NULL,
          "orderId" TEXT NOT NULL,
          "orderProcessId" TEXT NOT NULL,
          "processVisitId" TEXT NOT NULL,
          "karigarId" TEXT NOT NULL,
          "businessDate" TIMESTAMP(3) NOT NULL,
          "previousMetalWeight" DECIMAL(18,6) NOT NULL,
          "extraGoldAddedWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
          "extraMetalReturnedWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
          "weighedMetalWeight" DECIMAL(18,6) NOT NULL,
          "weighedStoneWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
          "newlyRecordedLossWeight" DECIMAL(18,6) NOT NULL DEFAULT 0,
          "heldByAdminAfterWeigh" BOOLEAN NOT NULL DEFAULT false,
          "notes" TEXT,
          "idempotencyKey" TEXT NOT NULL,
          "createdById" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "ProcessCheckpoint_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "ProcessCheckpoint_idempotencyKey_key"
        ON "ProcessCheckpoint"("idempotencyKey");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$
        DECLARE
          has_visit_col BOOLEAN;
          has_loss_col BOOLEAN;
        BEGIN
          SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'ProcessVisit' AND column_name = 'registerSheetId'
          ) INTO has_visit_col;

          SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'ProcessLossRecord' AND column_name = 'registerSheetId'
          ) INTO has_loss_col;

          IF NOT has_visit_col THEN
            ALTER TABLE "ProcessVisit" ADD COLUMN "registerSheetId" TEXT;
            UPDATE "ProcessVisit" pv
            SET "registerSheetId" = o."registerSheetId"
            FROM "Order" o
            WHERE pv."orderId" = o."id" AND o."registerSheetId" IS NOT NULL;
          END IF;

          IF NOT has_loss_col THEN
            ALTER TABLE "ProcessLossRecord" ADD COLUMN "registerSheetId" TEXT;
            UPDATE "ProcessLossRecord" plr
            SET "registerSheetId" = o."registerSheetId"
            FROM "Order" o
            WHERE plr."orderId" = o."id" AND o."registerSheetId" IS NOT NULL;
          END IF;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ProcessVisit_org_sheet_idx"
        ON "ProcessVisit"("organizationId", "registerSheetId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ProcessLossRecord_org_sheet_idx"
        ON "ProcessLossRecord"("organizationId", "registerSheetId");
      `);
    })().catch((err) => {
      ensureFlexSchemaPromise = null;
      throw err;
    });
  }
  return ensureFlexSchemaPromise;
}

type TxClient = Prisma.TransactionClient;

async function ensureAccount(
  tx: TxClient,
  organizationId: string,
  accountCode: string,
  name: string,
  accountType:
    | "ADMIN_KARAT_POOL"
    | "KARIGAR_CUSTODY"
    | "FINISHED_GOODS"
    | "PROCESS_LOSS",
  purityId: string | null,
  karigarId: string | null
) {
  const existing = await tx.stockAccount.findUnique({
    where: { organizationId_accountCode: { organizationId, accountCode } },
  });
  if (existing) return existing;
  return tx.stockAccount.create({
    data: {
      id: newId("acct"),
      organizationId,
      accountCode,
      name,
      accountType,
      purityId,
      karigarId,
    },
  });
}

async function postJournal(
  tx: TxClient,
  params: {
    organizationId: string;
    actorId: string;
    transactionType:
      | "ORDER_METAL_ISSUE"
      | "PROCESS_CUSTODY_TRANSFER"
      | "PROCESS_LOSS_RECOGNITION"
      | "ORDER_COMPLETION_FINISHED_GOODS"
      | "EXTRA_METAL_RETURN";
    businessDate: Date;
    purityId: string;
    touchPercent: Decimal;
    physicalWeight: Decimal;
    fineEquivalentWeight: Decimal;
    sourceAccountId: string;
    destinationAccountId: string;
    sourceReference: string;
    reason: string;
    orderId?: string | null;
    orderProcessId?: string | null;
    processVisitId?: string | null;
    karigarId?: string | null;
    idempotencyKey: string;
  }
) {
  const txNumber = `JTX-${Date.now().toString().slice(-6)}-${crypto
    .randomBytes(2)
    .toString("hex")
    .toUpperCase()}`;
  const phys = params.physicalWeight.toDecimalPlaces(6);
  const fine = params.fineEquivalentWeight.toDecimalPlaces(6);
  const touch = params.touchPercent.toDecimalPlaces(4);

  const jtx = await tx.journalTransaction.create({
    data: {
      id: newId("jtx"),
      organizationId: params.organizationId,
      transactionNumber: txNumber,
      transactionType: params.transactionType,
      businessDate: params.businessDate,
      purityId: params.purityId,
      touchSnapshot: touch,
      physicalWeight: phys,
      fineEquivalentWeight: fine,
      sourceReference: params.sourceReference,
      reason: params.reason,
      orderId: params.orderId ?? null,
      orderProcessId: params.orderProcessId ?? null,
      processVisitId: params.processVisitId ?? null,
      karigarId: params.karigarId ?? null,
      idempotencyKey: params.idempotencyKey,
      actorId: params.actorId,
    },
  });

  await tx.journalLine.createMany({
    data: [
      {
        id: newId("jl"),
        organizationId: params.organizationId,
        journalTransactionId: jtx.id,
        accountId: params.sourceAccountId,
        direction: "CREDIT_OUT",
        signedPhysicalDelta: phys.neg(),
        touchSnapshot: touch,
        signedFineDelta: fine.neg(),
        orderId: params.orderId ?? null,
        orderProcessId: params.orderProcessId ?? null,
        karigarId: params.karigarId ?? null,
        description: params.reason,
      },
      {
        id: newId("jl"),
        organizationId: params.organizationId,
        journalTransactionId: jtx.id,
        accountId: params.destinationAccountId,
        direction: "DEBIT_IN",
        signedPhysicalDelta: phys,
        touchSnapshot: touch,
        signedFineDelta: fine,
        orderId: params.orderId ?? null,
        orderProcessId: params.orderProcessId ?? null,
        karigarId: params.karigarId ?? null,
        description: params.reason,
      },
    ],
  });

  await tx.stockAccount.update({
    where: { id: params.sourceAccountId },
    data: {
      cachedPhysicalBalance: { decrement: phys },
      cachedFineBalance: { decrement: fine },
    },
  });
  await tx.stockAccount.update({
    where: { id: params.destinationAccountId },
    data: {
      cachedPhysicalBalance: { increment: phys },
      cachedFineBalance: { increment: fine },
    },
  });

  return jtx;
}

function assertProcessType(raw: string): ProcessType {
  const allowed: ProcessType[] = [
    "FILING",
    "FREE_POLISH",
    "SETTING",
    "NOKSI",
    "FINAL_POLISH",
    "REPAIRING",
  ];
  if (!allowed.includes(raw as ProcessType)) {
    throw new ValidationError(`Invalid process type: ${raw}`);
  }
  return raw as ProcessType;
}

function assertStaff(actor: ActorContext) {
  if (actor.role !== "OWNER_ADMIN" && actor.role !== "OPERATOR") {
    throw new ForbiddenError("Only Admin or Operator can perform workflow actions");
  }
}

async function applyWeightIncreaseGain(
  tx: TxClient,
  params: {
    organizationId: string;
    actorId: string;
    orderId: string;
    bagNumber: string;
    orderProcessId: string;
    processVisitId: string;
    karigarId: string;
    purityId: string;
    purityCode: string;
    purityLabel: string;
    touch: Decimal;
    gainMetal: Decimal;
    destAccountId: string;
    businessDate: Date;
    source: WeightIncreaseSource;
    reasonText: string;
    idempotencyKey: string;
  }
) {
  const gainFine = calculateFineEquivalent(params.gainMetal, params.touch);
  if (params.source === "FRESH_ADMIN_GOLD") {
    const adminPoolAcct = await ensureAccount(
      tx,
      params.organizationId,
      `ADMIN_POOL_${params.purityCode}`,
      `Admin Stock Pool - ${params.purityLabel}`,
      "ADMIN_KARAT_POOL",
      params.purityId,
      null
    );
    await postJournal(tx, {
      organizationId: params.organizationId,
      actorId: params.actorId,
      transactionType: "ORDER_METAL_ISSUE",
      businessDate: params.businessDate,
      purityId: params.purityId,
      touchPercent: params.touch,
      physicalWeight: params.gainMetal,
      fineEquivalentWeight: gainFine,
      sourceAccountId: adminPoolAcct.id,
      destinationAccountId: params.destAccountId,
      sourceReference: `BAG-${params.bagNumber}-GAIN-ADMIN`,
      reason: `Fresh Admin gold (+${params.gainMetal.toFixed(3)}g) added to Bag #${params.bagNumber}: ${params.reasonText}`,
      orderId: params.orderId,
      orderProcessId: params.orderProcessId,
      processVisitId: params.processVisitId,
      karigarId: params.karigarId,
      idempotencyKey: `${params.idempotencyKey}_gain_admin`,
    });
    await tx.order.update({
      where: { id: params.orderId },
      data: {
        initialIssuedMetalWeight: { increment: params.gainMetal },
      },
    });
    return;
  }

  if (params.source === "KARIGAR_RETAINED_RETURN") {
    // Reduce karigar's unrecovered ELIGIBLE losses (this order first, then karigar's other open losses)
    const losses = await tx.processLossRecord.findMany({
      where: {
        organizationId: params.organizationId,
        karigarId: params.karigarId,
        eligibilityStatus: "ELIGIBLE",
      },
      include: {
        recoveryAllocations: { where: { status: "ACTIVE" }, select: { allocatedFineWeight: true } },
        lossWriteOffs: { where: { status: "ACTIVE" }, select: { writtenOffFineWeight: true } },
        makingDeductions: { where: { status: "ACTIVE" }, select: { deductedFineWeight: true } },
      },
      orderBy: [{ businessDate: "asc" }],
    });
    // Prefer losses on this bag first
    losses.sort((a, b) => {
      if (a.orderId === params.orderId && b.orderId !== params.orderId) return -1;
      if (b.orderId === params.orderId && a.orderId !== params.orderId) return 1;
      return 0;
    });

    let remFine = gainFine;
    let idx = 0;
    for (const lr of losses) {
      if (remFine.lte(ZERO)) break;
      const rec = lr.recoveryAllocations.reduce((s, x) => roundInternal(s.add(x.allocatedFineWeight)), ZERO);
      const wo = lr.lossWriteOffs.reduce((s, x) => roundInternal(s.add(x.writtenOffFineWeight)), ZERO);
      const mk = lr.makingDeductions.reduce((s, x) => roundInternal(s.add(x.deductedFineWeight)), ZERO);
      const avail = roundInternal(new Decimal(lr.fineEquivalentLossWeight).sub(rec).sub(wo).sub(mk));
      if (avail.lte(ZERO)) continue;
      const applyF = remFine.lt(avail) ? remFine : avail;
      await tx.lossWriteOff.create({
        data: {
          id: newId("lwo"),
          organizationId: params.organizationId,
          processLossRecordId: lr.id,
          karigarId: params.karigarId,
          writtenOffFineWeight: applyF,
          businessDate: params.businessDate,
          reason: `KARIGAR_RETAINED_RETURN: +${params.gainMetal.toFixed(3)}g returned into Bag #${params.bagNumber} (${params.reasonText})`,
          status: "ACTIVE",
          idempotencyKey: `${params.idempotencyKey}_ret_wo_${idx++}`,
          createdById: params.actorId,
        },
      });
      remFine = roundInternal(remFine.sub(applyF));
    }

    const appliedFine = roundInternal(gainFine.sub(remFine));
    if (appliedFine.gt(ZERO)) {
      const lossPoolAcct = await ensureAccount(
        tx,
        params.organizationId,
        `PROCESS_LOSS_${params.purityCode}`,
        `Process Loss Account - ${params.purityLabel}`,
        "PROCESS_LOSS",
        params.purityId,
        null
      );
      const appliedPhys = params.touch.gt(ZERO)
        ? roundInternal(appliedFine.mul(100).div(params.touch))
        : params.gainMetal;
      await postJournal(tx, {
        organizationId: params.organizationId,
        actorId: params.actorId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate: params.businessDate,
        purityId: params.purityId,
        touchPercent: params.touch,
        physicalWeight: appliedPhys,
        fineEquivalentWeight: appliedFine,
        sourceAccountId: lossPoolAcct.id,
        destinationAccountId: params.destAccountId,
        sourceReference: `BAG-${params.bagNumber}-RETAINED-RET`,
        reason: `Karigar put back ${appliedPhys.toFixed(3)}g retained metal into Bag #${params.bagNumber}`,
        orderId: params.orderId,
        orderProcessId: params.orderProcessId,
        processVisitId: params.processVisitId,
        karigarId: params.karigarId,
        idempotencyKey: `${params.idempotencyKey}_ret_jtx`,
      });
      await tx.order.update({
        where: { id: params.orderId },
        data: {
          totalRawLossWeight: { decrement: appliedPhys },
          totalFineLossWeight: { decrement: appliedFine },
        },
      });
    }
  }
}

export async function getOrderFlexibleWorkspace(
  organizationId: string,
  orderId: string
) {
  await ensureFlexibleWorkflowSchema();
  const order = await prisma.order.findFirst({
    where: { id: orderId, organizationId },
    include: {
      customer: { select: { id: true, name: true, customerCode: true } },
      purity: true,
      processes: {
        orderBy: { sequenceOrder: "asc" },
        include: {
          assignedKarigar: { select: { id: true, name: true, karigarCode: true } },
          visits: {
            orderBy: { createdAt: "asc" },
            include: {
              karigar: { select: { id: true, name: true, karigarCode: true } },
              checkpoints: { orderBy: { createdAt: "asc" } },
            },
          },
        },
      },
      processLossRecords: {
        where: { eligibilityStatus: { not: "VOIDED" } },
        orderBy: { createdAt: "asc" },
        include: {
          karigar: { select: { id: true, name: true } },
          recoveryAllocations: {
            where: { status: "ACTIVE" },
            select: { allocatedFineWeight: true },
          },
          lossWriteOffs: {
            where: { status: "ACTIVE" },
            select: { writtenOffFineWeight: true, reason: true },
          },
          makingDeductions: {
            where: { status: "ACTIVE" },
            select: { deductedFineWeight: true },
          },
        },
      },
      stoneComponentEntries: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!order) throw new NotFoundError("Order not found");

  // Compute current held metal & stone (available on bag not currently in open karigar custody)
  const openVisits = order.processes.flatMap((p) =>
    p.visits.filter((v) => v.status === "OPEN" || v.status === "PARTIAL")
  );
  const inKarigarCustodyMetal = openVisits.reduce(
    (s, v) =>
      v.heldByAdmin ? s : roundInternal(s.add(v.custodyRemainingWeight)),
    ZERO
  );
  const heldByAdminOpenVisitMetal = openVisits.reduce(
    (s, v) =>
      v.heldByAdmin ? roundInternal(s.add(v.lastWeighedMetalWeight)) : s,
    ZERO
  );

  // Total metal currently in order = finished/current net metal or (initialIssued - totalLoss - extraReturned)
  const closedVisits = order.processes.flatMap((p) =>
    p.visits.filter((v) => v.status === "CLOSED")
  );
  const totalExtraReturned = closedVisits.reduce(
    (s, v) => roundInternal(s.add(v.extraMetalReturnedWeight)),
    ZERO
  );
  const totalRecordedLoss = order.processLossRecords.reduce(
    (s, l) => roundInternal(s.add(l.rawMetalLossWeight)),
    ZERO
  );
  const totalRetainedMetalReturned = order.processLossRecords.reduce((s, l) => {
    const touch = new Decimal(l.touchSnapshot || order.touchSnapshot);
    const retFine = l.lossWriteOffs
      .filter(
        (w) =>
          w.reason.startsWith("KARIGAR_RETAINED_RETURN:") ||
          w.reason.startsWith("LOCK_FITTING_RETURN:")
      )
      .reduce((ws, w) => roundInternal(ws.add(w.writtenOffFineWeight)), ZERO);
    const retRaw = touch.gt(ZERO)
      ? roundInternal(retFine.mul(100).div(touch))
      : ZERO;
    return roundInternal(s.add(retRaw));
  }, ZERO);

  let currentOrderMetal = ZERO;
  if (order.finishedNetMetalWeight !== null) {
    currentOrderMetal = roundInternal(order.finishedNetMetalWeight);
  } else {
    currentOrderMetal = roundInternal(
      new Decimal(order.initialIssuedMetalWeight)
        .sub(totalRecordedLoss)
        .add(totalRetainedMetalReturned)
        .sub(totalExtraReturned)
    );
    if (currentOrderMetal.lt(ZERO)) currentOrderMetal = ZERO;
  }

  const availableBagMetal = roundInternal(
    currentOrderMetal.sub(inKarigarCustodyMetal)
  );

  const currentStoneWeight = order.stoneComponentEntries.reduce((s, e) => {
    if (e.direction === "ADDED") return roundInternal(s.add(e.weightGrams));
    if (e.direction === "REMOVED_LOST")
      return roundInternal(s.sub(e.weightGrams));
    return s;
  }, ZERO);

  return {
    order: {
      id: order.id,
      bagNumber: order.bagNumber,
      orderName: order.orderName,
      status: order.status,
      deliveryStatus: order.deliveryStatus,
      billingStatus: order.billingStatus,
      orderDate: formatKolkataDateYYYYMMDD(order.orderDate),
      dueDate: order.dueDate ? formatKolkataDateYYYYMMDD(order.dueDate) : null,
      customer: order.customer,
      purity: {
        id: order.purity.id,
        displayLabel: order.purity.displayLabel,
        touchPercent: order.purity.touchPercent.toFixed(2),
      },
      initialIssuedMetalWeight: Number(order.initialIssuedMetalWeight).toFixed(3),
      currentOrderMetalWeight: currentOrderMetal.toFixed(3),
      inKarigarCustodyMetalWeight: inKarigarCustodyMetal.toFixed(3),
      availableBagMetalWeight: (availableBagMetal.gt(ZERO) ? availableBagMetal : ZERO).toFixed(3),
      heldByAdminOpenVisitMetalWeight: heldByAdminOpenVisitMetal.toFixed(3),
      currentStoneWeight: (currentStoneWeight.gt(ZERO) ? currentStoneWeight : ZERO).toFixed(3),
      currentGrossWeight: roundInternal(
        currentOrderMetal.add(currentStoneWeight.gt(ZERO) ? currentStoneWeight : ZERO)
      ).toFixed(3),
      totalRawLossWeight: totalRecordedLoss.toFixed(3),
    },
    processes: order.processes.map((p) => ({
      id: p.id,
      processType: p.processType,
      processLabel:
        PROCESS_DISPLAY_LABELS[p.processType as ProcessType] || p.processType,
      sequenceOrder: p.sequenceOrder,
      status: p.status,
      assignedKarigar: p.assignedKarigar,
      issuedMetalWeight: Number(p.issuedMetalWeight).toFixed(3),
      returnedMetalWeight: Number(p.returnedMetalWeight).toFixed(3),
      closedLossWeight: Number(p.closedLossWeight).toFixed(3),
      custodyMetalWeight: Number(p.custodyMetalWeight).toFixed(3),
      visits: p.visits.map((v) => ({
        id: v.id,
        visitNumber: v.visitNumber,
        karigarId: v.karigarId,
        karigarName: v.karigar.name,
        businessDate: formatKolkataDateYYYYMMDD(v.businessDate),
        status: v.status,
        heldByAdmin: v.heldByAdmin,
        isPieceSplit: v.isPieceSplit,
        metalInWeight: Number(v.metalInWeight).toFixed(3),
        nonGoldInWeight: Number(v.nonGoldInWeight).toFixed(3),
        grossInWeight: Number(v.grossInWeight).toFixed(3),
        lastWeighedMetalWeight: Number(v.lastWeighedMetalWeight).toFixed(3),
        extraGoldAddedWeight: Number(v.extraGoldAddedWeight).toFixed(3),
        custodyRemainingWeight: Number(v.custodyRemainingWeight).toFixed(3),
        metalOutWeight: Number(v.metalOutWeight).toFixed(3),
        extraMetalReturnedWeight: Number(v.extraMetalReturnedWeight).toFixed(3),
        rawLossWeight: Number(v.rawLossWeight).toFixed(3),
        checkpoints: v.checkpoints.map((c) => ({
          id: c.id,
          businessDate: formatKolkataDateYYYYMMDD(c.businessDate),
          previousMetalWeight: Number(c.previousMetalWeight).toFixed(3),
          extraGoldAddedWeight: Number(c.extraGoldAddedWeight).toFixed(3),
          extraMetalReturnedWeight: Number(c.extraMetalReturnedWeight).toFixed(3),
          weighedMetalWeight: Number(c.weighedMetalWeight).toFixed(3),
          weighedStoneWeight: Number(c.weighedStoneWeight).toFixed(3),
          newlyRecordedLossWeight: Number(c.newlyRecordedLossWeight).toFixed(3),
          heldByAdminAfterWeigh: c.heldByAdminAfterWeigh,
          notes: c.notes,
        })),
      })),
    })),
    lossRecords: order.processLossRecords.map((l) => {
      const recovered = l.recoveryAllocations.reduce(
        (s, a) => roundInternal(s.add(a.allocatedFineWeight)),
        ZERO
      );
      const writtenOff = l.lossWriteOffs.reduce(
        (s, w) => roundInternal(s.add(w.writtenOffFineWeight)),
        ZERO
      );
      const makingDed = l.makingDeductions.reduce(
        (s, m) => roundInternal(s.add(m.deductedFineWeight)),
        ZERO
      );
      const remaining = roundInternal(
        new Decimal(l.fineEquivalentLossWeight)
          .sub(recovered)
          .sub(writtenOff)
          .sub(makingDed)
      );
      return {
        id: l.id,
        processType: l.processType,
        processLabel:
          PROCESS_DISPLAY_LABELS[l.processType as ProcessType] || l.processType,
        karigarName: l.karigar.name,
        businessDate: formatKolkataDateYYYYMMDD(l.businessDate),
        rawMetalLossWeight: Number(l.rawMetalLossWeight).toFixed(3),
        fineEquivalentLossWeight: Number(l.fineEquivalentLossWeight).toFixed(4),
        recoveredFineWeight: recovered.toFixed(4),
        writtenOffFineWeight: writtenOff.toFixed(4),
        remainingFineWeight: (remaining.gt(ZERO) ? remaining : ZERO).toFixed(4),
        eligibilityStatus: l.eligibilityStatus,
      };
    }),
  };
}

/**
 * Action 1: Give for work (Free-form process selection + multi-piece split + Repairing)
 * Transfers existing bag/finished metal into Karigar custody without deducting fresh Admin Stock
 * (unless freshGoldFromAdmin > 0 is explicitly supplied).
 */
export async function giveForWork(
  actor: ActorContext,
  input: {
    orderId: string;
    processType: string;
    karigarId: string;
    pieceMetalWeight?: DecimalInput;
    pieceStoneWeight?: DecimalInput;
    freshGoldFromAdmin?: DecimalInput;
    businessDate?: string | Date;
    notes?: string;
    idempotencyKey?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const processType = assertProcessType(input.processType);
  const businessDate = parseBusinessDate(input.businessDate);
  const idemp = input.idempotencyKey || newId("gfw");

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: input.orderId, organizationId: actor.organizationId },
      include: {
        purity: true,
        processes: {
          orderBy: { sequenceOrder: "asc" },
          include: { visits: true },
        },
        processLossRecords: {
          where: { eligibilityStatus: { not: "VOIDED" } },
          include: {
            lossWriteOffs: {
              where: { status: "ACTIVE" },
              select: { writtenOffFineWeight: true, reason: true },
            },
          },
        },
        stoneComponentEntries: true,
      },
    });
    if (!order) throw new NotFoundError("Order not found");
    if (
      order.status === "CANCELLED" ||
      order.status === "CANCELLATION_PENDING_RECONCILIATION"
    ) {
      throw new ConflictError("Cannot issue work on a cancelled order");
    }
    if (order.deliveryStatus === "DELIVERED") {
      throw new ConflictError("Order is already delivered");
    }

    const karigar = await tx.karigar.findFirst({
      where: { id: input.karigarId, organizationId: actor.organizationId },
    });
    if (!karigar) throw new NotFoundError("Karigar not found");

    const openVisits = order.processes.flatMap((p) =>
      p.visits.filter((v) => v.status === "OPEN" || v.status === "PARTIAL")
    );
    const inCustodyMetal = openVisits.reduce(
      (s, v) =>
        v.heldByAdmin ? s : roundInternal(s.add(v.custodyRemainingWeight)),
      ZERO
    );

    const closedVisits = order.processes.flatMap((p) =>
      p.visits.filter((v) => v.status === "CLOSED")
    );
    const totalExtraRet = closedVisits.reduce(
      (s, v) => roundInternal(s.add(v.extraMetalReturnedWeight)),
      ZERO
    );
    const totalLoss = order.processLossRecords.reduce(
      (s, l) => roundInternal(s.add(l.rawMetalLossWeight)),
      ZERO
    );
    const totalRetainedRet = order.processLossRecords.reduce((s, l) => {
      const t = new Decimal(l.touchSnapshot || order.touchSnapshot);
      const retFine = l.lossWriteOffs
        .filter(
          (w) =>
            w.reason.startsWith("KARIGAR_RETAINED_RETURN:") ||
            w.reason.startsWith("LOCK_FITTING_RETURN:")
        )
        .reduce((ws, w) => roundInternal(ws.add(w.writtenOffFineWeight)), ZERO);
      const retRaw = t.gt(ZERO) ? roundInternal(retFine.mul(100).div(t)) : ZERO;
      return roundInternal(s.add(retRaw));
    }, ZERO);

    const currentOrderMetal =
      order.finishedNetMetalWeight !== null
        ? roundInternal(order.finishedNetMetalWeight)
        : roundInternal(
            new Decimal(order.initialIssuedMetalWeight)
              .sub(totalLoss)
              .add(totalRetainedRet)
              .sub(totalExtraRet)
          );

    const availableBagMetal = roundInternal(currentOrderMetal.sub(inCustodyMetal));
    const bagStoneTotal = order.stoneComponentEntries.reduce((s, e) => {
      if (e.direction === "ADDED") return roundInternal(s.add(e.weightGrams));
      if (e.direction === "REMOVED_LOST")
        return roundInternal(s.sub(e.weightGrams));
      return s;
    }, ZERO);

    const pieceMetal =
      input.pieceMetalWeight !== undefined && input.pieceMetalWeight !== ""
        ? roundInternal(input.pieceMetalWeight)
        : availableBagMetal.gt(ZERO)
        ? availableBagMetal
        : ZERO;

    const freshGold =
      input.freshGoldFromAdmin !== undefined && input.freshGoldFromAdmin !== ""
        ? roundInternal(input.freshGoldFromAdmin)
        : ZERO;

    const pieceStone =
      input.pieceStoneWeight !== undefined && input.pieceStoneWeight !== ""
        ? roundInternal(input.pieceStoneWeight)
        : bagStoneTotal.gt(ZERO) && pieceMetal.eq(availableBagMetal)
        ? bagStoneTotal
        : ZERO;

    if (pieceMetal.lt(ZERO) || freshGold.lt(ZERO)) {
      throw new ValidationError("Metal weights cannot be negative");
    }
    if (pieceMetal.gt(availableBagMetal.add(new Decimal("0.0005")))) {
      throw new ValidationError(
        `Requested bag metal (${pieceMetal.toFixed(
          3
        )}g) exceeds available unissued bag metal (${availableBagMetal.toFixed(3)}g)`
      );
    }

    const totalVisitMetalIn = roundInternal(pieceMetal.add(freshGold));
    if (totalVisitMetalIn.lte(ZERO)) {
      throw new ValidationError(
        "Total metal issued to process must be greater than 0g"
      );
    }

    const touch = new Decimal(order.touchSnapshot);
    const karigarAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `KARIGAR_CUSTODY_${karigar.id}`,
      `Karigar Custody - ${karigar.name} (${karigar.karigarCode})`,
      "KARIGAR_CUSTODY",
      null,
      karigar.id
    );

    // 1. If taking existing bag metal (either from FINISHED_GOODS if COMPLETED, or ORDER_ADMIN_HOLD)
    if (pieceMetal.gt(ZERO)) {
      const sourceAcct =
        order.status === "COMPLETED"
          ? await ensureAccount(
              tx,
              actor.organizationId,
              `FINISHED_GOODS_${order.purity.code}`,
              `Finished Goods - ${order.purity.displayLabel}`,
              "FINISHED_GOODS",
              order.purity.id,
              null
            )
          : await ensureAccount(
              tx,
              actor.organizationId,
              `ORDER_ADMIN_HOLD_${order.purity.code}`,
              `Order Held By Admin - ${order.purity.displayLabel}`,
              "KARIGAR_CUSTODY",
              order.purity.id,
              null
            );

      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate,
        purityId: order.purity.id,
        touchPercent: touch,
        physicalWeight: pieceMetal,
        fineEquivalentWeight: calculateFineEquivalent(pieceMetal, touch),
        sourceAccountId: sourceAcct.id,
        destinationAccountId: karigarAcct.id,
        sourceReference: `BAG-${order.bagNumber}-${processType}`,
        reason: `Issued ${pieceMetal.toFixed(3)}g of Bag #${order.bagNumber} to ${karigar.name} for ${processType}`,
        orderId: order.id,
        karigarId: karigar.id,
        idempotencyKey: `${idemp}_bag_xfer`,
      });
    }

    // 2. If fresh gold is issued from loose Admin Stock
    if (freshGold.gt(ZERO)) {
      const adminPoolAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `ADMIN_POOL_${order.purity.code}`,
        `Admin Stock Pool - ${order.purity.displayLabel}`,
        "ADMIN_KARAT_POOL",
        order.purity.id,
        null
      );

      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "ORDER_METAL_ISSUE",
        businessDate,
        purityId: order.purity.id,
        touchPercent: touch,
        physicalWeight: freshGold,
        fineEquivalentWeight: calculateFineEquivalent(freshGold, touch),
        sourceAccountId: adminPoolAcct.id,
        destinationAccountId: karigarAcct.id,
        sourceReference: `BAG-${order.bagNumber}-${processType}-ADMIN`,
        reason: `Fresh Admin gold ${freshGold.toFixed(3)}g issued to Bag #${order.bagNumber} (${processType})`,
        orderId: order.id,
        karigarId: karigar.id,
        idempotencyKey: `${idemp}_admin_issue`,
      });
    }

    const nextSeq =
      order.processes.reduce((m, p) => Math.max(m, p.sequenceOrder), 0) + 1;

    const proc = await tx.orderProcess.create({
      data: {
        id: newId("oproc"),
        organizationId: actor.organizationId,
        orderId: order.id,
        processType,
        canonicalSequence: nextSeq,
        sequenceOrder: nextSeq,
        assignedKarigarId: karigar.id,
        status: "IN_PROGRESS",
        issuedMetalWeight: totalVisitMetalIn,
        custodyMetalWeight: totalVisitMetalIn,
        carriedStoneInWeight: pieceStone,
        carriedStoneOutWeight: pieceStone,
        latestGrossInWeight: roundInternal(totalVisitMetalIn.add(pieceStone)),
      },
    });

    const isSplit =
      pieceMetal.gt(ZERO) &&
      availableBagMetal.sub(pieceMetal).gt(new Decimal("0.001"));

    const visit = await tx.processVisit.create({
      data: {
        id: newId("visit"),
        organizationId: actor.organizationId,
        orderId: order.id,
        orderProcessId: proc.id,
        visitNumber: 1,
        karigarId: karigar.id,
        businessDate,
        status: "OPEN",
        grossInWeight: roundInternal(totalVisitMetalIn.add(pieceStone)),
        nonGoldInWeight: pieceStone,
        metalInWeight: totalVisitMetalIn,
        custodyRemainingWeight: totalVisitMetalIn,
        lastWeighedMetalWeight: totalVisitMetalIn,
        extraGoldAddedWeight: ZERO,
        isPieceSplit: isSplit,
        heldByAdmin: false,
        touchSnapshot: touch,
        registerSheetId: order.registerSheetId ?? null,
        notes: input.notes?.trim() || null,
        idempotencyKey: `${idemp}_visit`,
        createdById: actor.userId,
      },
    });

    await tx.metalMovement.create({
      data: {
        id: newId("mm"),
        organizationId: actor.organizationId,
        orderId: order.id,
        orderProcessId: proc.id,
        processVisitId: visit.id,
        movementType: freshGold.gt(ZERO) && pieceMetal.eq(ZERO)
          ? "ADMIN_ISSUE_TO_ORDER"
          : "PROCESS_TRANSFER",
        toProcessType: processType,
        karigarId: karigar.id,
        businessDate,
        grossWeight: roundInternal(totalVisitMetalIn.add(pieceStone)),
        nonGoldWeight: pieceStone,
        netMetalWeight: totalVisitMetalIn,
        touchSnapshot: touch,
        fineEquivalentWeight: calculateFineEquivalent(totalVisitMetalIn, touch),
        notes: input.notes?.trim() || null,
        idempotencyKey: `${idemp}_mm`,
        createdById: actor.userId,
      },
    });

    // Update Order: increment initialIssuedMetalWeight ONLY by freshGold; reset finished weights if reopening COMPLETED
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "IN_PROCESS",
        initialIssuedMetalWeight: roundInternal(
          new Decimal(order.initialIssuedMetalWeight).add(freshGold)
        ),
        ...(order.status === "COMPLETED"
          ? {
              finishedGrossWeight: null,
              finishedStoneWeight: null,
              finishedNetMetalWeight: null,
              finishedFineWeight: null,
              completedAt: null,
              completedById: null,
            }
          : {}),
      },
    });

    return { ok: true, orderProcessId: proc.id, processVisitId: visit.id };
  });
}

/**
 * Action 2: Add fresh gold from Admin Stock to an active ProcessVisit.
 * Deducts Admin Stock once and raises the checkpoint baseline without creating fake loss.
 */
export async function addGoldToVisit(
  actor: ActorContext,
  input: {
    processVisitId: string;
    addedGoldWeight: DecimalInput;
    businessDate?: string | Date;
    notes?: string;
    idempotencyKey?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const added = roundInternal(input.addedGoldWeight);
  if (added.lte(ZERO)) {
    throw new ValidationError("Added gold weight must be greater than 0g");
  }
  const businessDate = parseBusinessDate(input.businessDate);
  const idemp = input.idempotencyKey || newId("addgold");

  return prisma.$transaction(async (tx) => {
    const visit = await tx.processVisit.findFirst({
      where: { id: input.processVisitId, organizationId: actor.organizationId },
      include: {
        order: { include: { purity: true } },
        orderProcess: true,
        karigar: true,
      },
    });
    if (!visit) throw new NotFoundError("Process visit not found");
    if (visit.status !== "OPEN" && visit.status !== "PARTIAL") {
      throw new ConflictError("Cannot add gold to a closed visit");
    }

    const touch = new Decimal(visit.touchSnapshot);
    const adminPoolAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `ADMIN_POOL_${visit.order.purity.code}`,
      `Admin Stock Pool - ${visit.order.purity.displayLabel}`,
      "ADMIN_KARAT_POOL",
      visit.order.purity.id,
      null
    );
    const destAcct = visit.heldByAdmin
      ? await ensureAccount(
          tx,
          actor.organizationId,
          `ORDER_ADMIN_HOLD_${visit.order.purity.code}`,
          `Order Held By Admin - ${visit.order.purity.displayLabel}`,
          "KARIGAR_CUSTODY",
          visit.order.purity.id,
          null
        )
      : await ensureAccount(
          tx,
          actor.organizationId,
          `KARIGAR_CUSTODY_${visit.karigar.id}`,
          `Karigar Custody - ${visit.karigar.name} (${visit.karigar.karigarCode})`,
          "KARIGAR_CUSTODY",
          null,
          visit.karigar.id
        );

    await postJournal(tx, {
      organizationId: actor.organizationId,
      actorId: actor.userId,
      transactionType: "ORDER_METAL_ISSUE",
      businessDate,
      purityId: visit.order.purity.id,
      touchPercent: touch,
      physicalWeight: added,
      fineEquivalentWeight: calculateFineEquivalent(added, touch),
      sourceAccountId: adminPoolAcct.id,
      destinationAccountId: destAcct.id,
      sourceReference: `BAG-${visit.order.bagNumber}-ADDGOLD`,
      reason: `Added ${added.toFixed(3)}g fresh gold to Bag #${visit.order.bagNumber} (${visit.orderProcess.processType})`,
      orderId: visit.order.id,
      orderProcessId: visit.orderProcessId,
      processVisitId: visit.id,
      karigarId: visit.karigarId,
      idempotencyKey: `${idemp}_jtx`,
    });

    await tx.metalMovement.create({
      data: {
        id: newId("mm"),
        organizationId: actor.organizationId,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        movementType: "ADDITIONAL_ADMIN_ISSUE",
        toProcessType: visit.orderProcess.processType,
        karigarId: visit.karigarId,
        businessDate,
        grossWeight: added,
        nonGoldWeight: ZERO,
        netMetalWeight: added,
        touchSnapshot: touch,
        fineEquivalentWeight: calculateFineEquivalent(added, touch),
        notes: input.notes?.trim() || "Added fresh gold during work",
        idempotencyKey: `${idemp}_mm`,
        createdById: actor.userId,
      },
    });

    await tx.processVisit.update({
      where: { id: visit.id },
      data: {
        metalInWeight: roundInternal(new Decimal(visit.metalInWeight).add(added)),
        grossInWeight: roundInternal(new Decimal(visit.grossInWeight).add(added)),
        extraGoldAddedWeight: roundInternal(
          new Decimal(visit.extraGoldAddedWeight).add(added)
        ),
        custodyRemainingWeight: visit.heldByAdmin
          ? ZERO
          : roundInternal(new Decimal(visit.custodyRemainingWeight).add(added)),
      },
    });

    await tx.orderProcess.update({
      where: { id: visit.orderProcessId },
      data: {
        issuedMetalWeight: roundInternal(
          new Decimal(visit.orderProcess.issuedMetalWeight).add(added)
        ),
        custodyMetalWeight: visit.heldByAdmin
          ? ZERO
          : roundInternal(
              new Decimal(visit.orderProcess.custodyMetalWeight).add(added)
            ),
      },
    });

    await tx.order.update({
      where: { id: visit.order.id },
      data: {
        initialIssuedMetalWeight: roundInternal(
          new Decimal(visit.order.initialIssuedMetalWeight).add(added)
        ),
      },
    });

    return { ok: true };
  });
}

/**
 * Action 3: Add or remove stones (AD / KL / Stone) separately from metal.
 * Zero metal stock change.
 */
export async function updateStonesOnVisit(
  actor: ActorContext,
  input: {
    processVisitId: string;
    componentType: string; // e.g. "AD", "KL", "STONE"
    direction: "ADDED" | "REMOVED_LOST";
    weightGrams: DecimalInput;
    pieces?: number;
    notes?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const weight = roundInternal(input.weightGrams);
  if (weight.lte(ZERO)) {
    throw new ValidationError("Stone weight must be greater than 0g");
  }

  return prisma.$transaction(async (tx) => {
    const visit = await tx.processVisit.findFirst({
      where: { id: input.processVisitId, organizationId: actor.organizationId },
      include: { orderProcess: true },
    });
    if (!visit) throw new NotFoundError("Process visit not found");

    await tx.stoneComponentEntry.create({
      data: {
        id: newId("stone"),
        organizationId: actor.organizationId,
        orderId: visit.orderId,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        componentType: input.componentType.trim() || "AD/KL",
        direction: input.direction,
        pieces: input.pieces ?? 0,
        weightGrams: weight,
        notes: input.notes?.trim() || null,
        createdById: actor.userId,
      },
    });

    const delta = input.direction === "ADDED" ? weight : weight.neg();
    const nextNonGold = roundInternal(
      new Decimal(visit.nonGoldInWeight).add(delta)
    );
    await tx.processVisit.update({
      where: { id: visit.id },
      data: {
        nonGoldInWeight: nextNonGold.gt(ZERO) ? nextNonGold : ZERO,
        grossInWeight: roundInternal(
          new Decimal(visit.metalInWeight).add(
            nextNonGold.gt(ZERO) ? nextNonGold : ZERO
          )
        ),
      },
    });

    await tx.orderProcess.update({
      where: { id: visit.orderProcessId },
      data: {
        ...(input.direction === "ADDED"
          ? {
              addedStoneWeight: roundInternal(
                new Decimal(visit.orderProcess.addedStoneWeight).add(weight)
              ),
            }
          : {
              removedStoneWeight: roundInternal(
                new Decimal(visit.orderProcess.removedStoneWeight).add(weight)
              ),
            }),
        carriedStoneOutWeight: roundInternal(
          new Decimal(visit.orderProcess.carriedStoneOutWeight).add(delta)
        ),
      },
    });

    return { ok: true };
  });
}

/**
 * Action 4: Weigh current work (Checkpoint while running / repair).
 * Measures loss since last weighing, creates ELIGIBLE ProcessLossRecord immediately,
 * updates lastWeighedMetalWeight so future work continues from newly measured weight.
 */
export async function weighCurrentWork(
  actor: ActorContext,
  input: {
    processVisitId?: string | null;
    orderProcessId?: string | null;
    currentMetalWeight: DecimalInput;
    currentStoneWeight?: DecimalInput;
    extraMetalReturnedWeight?: DecimalInput;
    heldByAdminAfterWeigh?: boolean;
    weightIncreaseSource?: WeightIncreaseSource;
    weightIncreaseReason?: string;
    businessDate?: string | Date;
    notes?: string;
    idempotencyKey?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const currentMetal = roundInternal(input.currentMetalWeight);
  const extraReturned = roundInternal(input.extraMetalReturnedWeight ?? 0);
  if (currentMetal.lt(ZERO) || extraReturned.lt(ZERO)) {
    throw new ValidationError("Weights cannot be negative");
  }
  const businessDate = parseBusinessDate(input.businessDate);
  const idemp = input.idempotencyKey || newId("weigh");

  return prisma.$transaction(async (tx) => {
    let visit = input.processVisitId
      ? await tx.processVisit.findFirst({
          where: { id: input.processVisitId, organizationId: actor.organizationId },
          include: {
            order: { include: { purity: true } },
            orderProcess: true,
            karigar: true,
          },
        })
      : null;

    if (!visit && input.orderProcessId) {
      const proc = await tx.orderProcess.findFirst({
        where: { id: input.orderProcessId, organizationId: actor.organizationId },
        include: {
          order: { include: { purity: true } },
          assignedKarigar: true,
        },
      });
      if (!proc || !proc.assignedKarigar) {
        throw new NotFoundError("Assigned process not found");
      }
      const initialMetal = roundInternal(proc.custodyMetalWeight);
      if (initialMetal.lte(ZERO)) {
        throw new ValidationError("No custody metal held on this process");
      }
      const createdVisit = await tx.processVisit.create({
        data: {
          id: newId("visit"),
          organizationId: actor.organizationId,
          orderId: proc.orderId,
          orderProcessId: proc.id,
          visitNumber: 1,
          karigarId: proc.assignedKarigar.id,
          businessDate,
          status: "OPEN",
          grossInWeight: roundInternal(initialMetal.add(proc.carriedStoneInWeight)),
          nonGoldInWeight: proc.carriedStoneInWeight,
          metalInWeight: initialMetal,
          custodyRemainingWeight: initialMetal,
          lastWeighedMetalWeight: initialMetal,
          extraGoldAddedWeight: ZERO,
          touchSnapshot: proc.order.touchSnapshot,
          registerSheetId: proc.order.registerSheetId ?? null,
          idempotencyKey: `${idemp}_autovisit`,
          createdById: actor.userId,
        },
        include: {
          order: { include: { purity: true } },
          orderProcess: true,
          karigar: true,
        },
      });
      await tx.orderProcess.update({
        where: { id: proc.id },
        data: { status: "IN_PROGRESS" },
      });
      visit = createdVisit;
    }

    if (!visit) throw new NotFoundError("Process visit not found");
    if (visit.status !== "OPEN" && visit.status !== "PARTIAL") {
      throw new ConflictError("Visit is already closed");
    }

    const prevMetal = roundInternal(visit.lastWeighedMetalWeight);
    const addedGold = roundInternal(visit.extraGoldAddedWeight);
    const expectedMetal = roundInternal(
      prevMetal.add(addedGold).sub(extraReturned)
    );

    const weightGain = currentMetal.gt(expectedMetal.add(new Decimal("0.001")))
      ? roundInternal(currentMetal.sub(expectedMetal))
      : ZERO;
    if (weightGain.gt(ZERO)) {
      if (!input.weightIncreaseSource && !input.weightIncreaseReason?.trim()) {
        throw new ValidationError(
          `Measured metal (${currentMetal.toFixed(
            3
          )}g) is higher than expected (${expectedMetal.toFixed(
            3
          )}g). Choose a Weight Increase Source (Karigar Retained Return, Fresh Admin Gold, or Weighing Correction).`
        );
      }
    }

    const newlyRecordedLoss = expectedMetal.gt(currentMetal)
      ? roundInternal(expectedMetal.sub(currentMetal))
      : ZERO;
    const touch = new Decimal(visit.touchSnapshot);
    const fineLoss = calculateFineEquivalent(newlyRecordedLoss, touch);
    const currentStone =
      input.currentStoneWeight !== undefined && input.currentStoneWeight !== ""
        ? roundInternal(input.currentStoneWeight)
        : roundInternal(visit.nonGoldInWeight);

    const karigarAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `KARIGAR_CUSTODY_${visit.karigar.id}`,
      `Karigar Custody - ${visit.karigar.name} (${visit.karigar.karigarCode})`,
      "KARIGAR_CUSTODY",
      null,
      visit.karigar.id
    );
    const holdAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `ORDER_ADMIN_HOLD_${visit.order.purity.code}`,
      `Order Held By Admin - ${visit.order.purity.displayLabel}`,
      "KARIGAR_CUSTODY",
      visit.order.purity.id,
      null
    );

    let lossRecordId: string | null = null;
    let lossJtxId: string | null = null;

    if (weightGain.gt(ZERO) && input.weightIncreaseSource) {
      await applyWeightIncreaseGain(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        orderId: visit.order.id,
        bagNumber: visit.order.bagNumber,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        purityId: visit.order.purity.id,
        purityCode: visit.order.purity.code,
        purityLabel: visit.order.purity.displayLabel,
        touch,
        gainMetal: weightGain,
        destAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        businessDate,
        source: input.weightIncreaseSource,
        reasonText: input.weightIncreaseReason?.trim() || input.weightIncreaseSource,
        idempotencyKey: idemp,
      });
    }

    if (weightGain.gt(ZERO) && input.weightIncreaseSource) {
      await applyWeightIncreaseGain(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        orderId: visit.order.id,
        bagNumber: visit.order.bagNumber,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        purityId: visit.order.purity.id,
        purityCode: visit.order.purity.code,
        purityLabel: visit.order.purity.displayLabel,
        touch,
        gainMetal: weightGain,
        destAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        businessDate,
        source: input.weightIncreaseSource,
        reasonText: input.weightIncreaseReason?.trim() || input.weightIncreaseSource,
        idempotencyKey: idemp,
      });
    }

    if (newlyRecordedLoss.gt(ZERO)) {
      const lossPoolAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `PROCESS_LOSS_${visit.order.purity.code}`,
        `Process Loss Account - ${visit.order.purity.displayLabel}`,
        "PROCESS_LOSS",
        visit.order.purity.id,
        null
      );
      const sourceAcct = visit.heldByAdmin ? holdAcct : karigarAcct;
      const lossJtx = await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_LOSS_RECOGNITION",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: newlyRecordedLoss,
        fineEquivalentWeight: fineLoss,
        sourceAccountId: sourceAcct.id,
        destinationAccountId: lossPoolAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-${visit.orderProcess.processType}-CHK`,
        reason: `Checkpoint loss in ${visit.orderProcess.processType} for Bag #${visit.order.bagNumber}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_loss_jtx`,
      });
      lossJtxId = lossJtx.id;

      const lr = await tx.processLossRecord.create({
        data: {
          id: newId("loss"),
          organizationId: actor.organizationId,
          orderId: visit.order.id,
          orderProcessId: visit.orderProcessId,
          processVisitId: visit.id,
          karigarId: visit.karigarId,
          processType: visit.orderProcess.processType,
          businessDate,
          rawMetalLossWeight: newlyRecordedLoss,
          touchSnapshot: touch,
          fineEquivalentLossWeight: fineLoss,
          eligibilityStatus: "ELIGIBLE",
          journalTransactionId: lossJtxId,
          eligibleAt: new Date(),
          registerSheetId: visit.registerSheetId ?? visit.order.registerSheetId ?? null,
          notes:
            input.notes?.trim() ||
            `Checkpoint weighing (${prevMetal.toFixed(3)}g -> ${currentMetal.toFixed(3)}g)`,
          createdById: actor.userId,
        },
      });
      lossRecordId = lr.id;
    }

    if (extraReturned.gt(ZERO)) {
      const adminPoolAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `ADMIN_POOL_${visit.order.purity.code}`,
        `Admin Stock Pool - ${visit.order.purity.displayLabel}`,
        "ADMIN_KARAT_POOL",
        visit.order.purity.id,
        null
      );
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "EXTRA_METAL_RETURN",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: extraReturned,
        fineEquivalentWeight: calculateFineEquivalent(extraReturned, touch),
        sourceAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        destinationAccountId: adminPoolAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-EXTRA`,
        reason: `Extra metal returned from Bag #${visit.order.bagNumber}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_extra_jtx`,
      });
    }

    const holdAfter = Boolean(input.heldByAdminAfterWeigh);
    if (holdAfter && !visit.heldByAdmin && currentMetal.gt(ZERO)) {
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: currentMetal,
        fineEquivalentWeight: calculateFineEquivalent(currentMetal, touch),
        sourceAccountId: karigarAcct.id,
        destinationAccountId: holdAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-HOLD`,
        reason: `Unfinished Bag #${visit.order.bagNumber} temporarily held by Admin`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_hold_jtx`,
      });
    } else if (!holdAfter && visit.heldByAdmin && currentMetal.gt(ZERO)) {
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: currentMetal,
        fineEquivalentWeight: calculateFineEquivalent(currentMetal, touch),
        sourceAccountId: holdAcct.id,
        destinationAccountId: karigarAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-RESUME`,
        reason: `Continued unfinished Bag #${visit.order.bagNumber} with ${visit.karigar.name}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_resume_jtx`,
      });
    }

    const checkpoint = await tx.processCheckpoint.create({
      data: {
        id: newId("chk"),
        organizationId: actor.organizationId,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        businessDate,
        previousMetalWeight: prevMetal,
        extraGoldAddedWeight: addedGold,
        extraMetalReturnedWeight: extraReturned,
        weighedMetalWeight: currentMetal,
        weighedStoneWeight: currentStone,
        newlyRecordedLossWeight: newlyRecordedLoss,
        heldByAdminAfterWeigh: holdAfter,
        notes:
          input.notes?.trim() ||
          input.weightIncreaseReason?.trim() ||
          null,
        idempotencyKey: idemp,
        createdById: actor.userId,
      },
    });

    await tx.processVisit.update({
      where: { id: visit.id },
      data: {
        lastWeighedMetalWeight: currentMetal,
        extraGoldAddedWeight: ZERO,
        extraMetalReturnedWeight: roundInternal(
          new Decimal(visit.extraMetalReturnedWeight).add(extraReturned)
        ),
        custodyRemainingWeight: holdAfter ? ZERO : currentMetal,
        heldByAdmin: holdAfter,
        rawLossWeight: roundInternal(
          new Decimal(visit.rawLossWeight).add(newlyRecordedLoss)
        ),
        fineLossWeight: roundInternal(
          new Decimal(visit.fineLossWeight).add(fineLoss)
        ),
      },
    });

    await tx.orderProcess.update({
      where: { id: visit.orderProcessId },
      data: {
        custodyMetalWeight: holdAfter ? ZERO : currentMetal,
        extraReturnedMetalWeight: roundInternal(
          new Decimal(visit.orderProcess.extraReturnedMetalWeight).add(
            extraReturned
          )
        ),
        closedLossWeight: roundInternal(
          new Decimal(visit.orderProcess.closedLossWeight).add(newlyRecordedLoss)
        ),
      },
    });

    await tx.order.update({
      where: { id: visit.order.id },
      data: {
        totalRawLossWeight: roundInternal(
          new Decimal(visit.order.totalRawLossWeight).add(newlyRecordedLoss)
        ),
        totalFineLossWeight: roundInternal(
          new Decimal(visit.order.totalFineLossWeight).add(fineLoss)
        ),
      },
    });

    return {
      ok: true,
      checkpointId: checkpoint.id,
      lossRecordId,
      newlyRecordedLossWeight: newlyRecordedLoss.toFixed(3),
      weighedMetalWeight: currentMetal.toFixed(3),
      heldByAdminAfterWeigh: holdAfter,
    };
  });
}

/**
 * Action 5: Receive work (Finish current ProcessVisit and return piece to Admin bag hold).
 * Computes final incremental loss since last checkpoint and marks visit + process CLOSED.
 */
export async function receiveWork(
  actor: ActorContext,
  input: {
    processVisitId: string;
    returnedMetalWeight: DecimalInput;
    returnedStoneWeight?: DecimalInput;
    extraMetalReturnedWeight?: DecimalInput;
    weightIncreaseSource?: WeightIncreaseSource;
    weightIncreaseReason?: string;
    businessDate?: string | Date;
    notes?: string;
    idempotencyKey?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const returnedMetal = roundInternal(input.returnedMetalWeight);
  const extraReturned = roundInternal(input.extraMetalReturnedWeight ?? 0);
  if (returnedMetal.lt(ZERO) || extraReturned.lt(ZERO)) {
    throw new ValidationError("Weights cannot be negative");
  }
  const businessDate = parseBusinessDate(input.businessDate);
  const idemp = input.idempotencyKey || newId("recv");

  return prisma.$transaction(async (tx) => {
    const visit = await tx.processVisit.findFirst({
      where: { id: input.processVisitId, organizationId: actor.organizationId },
      include: {
        order: { include: { purity: true } },
        orderProcess: true,
        karigar: true,
      },
    });
    if (!visit) throw new NotFoundError("Process visit not found");
    if (visit.status === "CLOSED") {
      throw new ConflictError("Visit is already closed");
    }

    const prevMetal = roundInternal(visit.lastWeighedMetalWeight);
    const addedGold = roundInternal(visit.extraGoldAddedWeight);
    const expectedMetal = roundInternal(
      prevMetal.add(addedGold).sub(extraReturned)
    );

    const weightGain = returnedMetal.gt(expectedMetal.add(new Decimal("0.001")))
      ? roundInternal(returnedMetal.sub(expectedMetal))
      : ZERO;
    if (weightGain.gt(ZERO)) {
      if (!input.weightIncreaseSource && !input.weightIncreaseReason?.trim()) {
        throw new ValidationError(
          `Returned metal (${returnedMetal.toFixed(
            3
          )}g) exceeds expected (${expectedMetal.toFixed(
            3
          )}g). Choose a Weight Increase Source (Karigar Retained Return, Fresh Admin Gold, or Weighing Correction).`
        );
      }
    }

    const newlyRecordedLoss = expectedMetal.gt(returnedMetal)
      ? roundInternal(expectedMetal.sub(returnedMetal))
      : ZERO;
    const touch = new Decimal(visit.touchSnapshot);
    const fineLoss = calculateFineEquivalent(newlyRecordedLoss, touch);
    const returnedStone =
      input.returnedStoneWeight !== undefined && input.returnedStoneWeight !== ""
        ? roundInternal(input.returnedStoneWeight)
        : roundInternal(visit.nonGoldInWeight);

    const karigarAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `KARIGAR_CUSTODY_${visit.karigar.id}`,
      `Karigar Custody - ${visit.karigar.name} (${visit.karigar.karigarCode})`,
      "KARIGAR_CUSTODY",
      null,
      visit.karigar.id
    );
    const holdAcct = await ensureAccount(
      tx,
      actor.organizationId,
      `ORDER_ADMIN_HOLD_${visit.order.purity.code}`,
      `Order Held By Admin - ${visit.order.purity.displayLabel}`,
      "KARIGAR_CUSTODY",
      visit.order.purity.id,
      null
    );

    if (weightGain.gt(ZERO) && input.weightIncreaseSource) {
      await applyWeightIncreaseGain(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        orderId: visit.order.id,
        bagNumber: visit.order.bagNumber,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        purityId: visit.order.purity.id,
        purityCode: visit.order.purity.code,
        purityLabel: visit.order.purity.displayLabel,
        touch,
        gainMetal: weightGain,
        destAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        businessDate,
        source: input.weightIncreaseSource,
        reasonText: input.weightIncreaseReason?.trim() || input.weightIncreaseSource,
        idempotencyKey: idemp,
      });
    }

    if (newlyRecordedLoss.gt(ZERO)) {
      const lossPoolAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `PROCESS_LOSS_${visit.order.purity.code}`,
        `Process Loss Account - ${visit.order.purity.displayLabel}`,
        "PROCESS_LOSS",
        visit.order.purity.id,
        null
      );
      const lossJtx = await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_LOSS_RECOGNITION",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: newlyRecordedLoss,
        fineEquivalentWeight: fineLoss,
        sourceAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        destinationAccountId: lossPoolAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-${visit.orderProcess.processType}-OUT`,
        reason: `Final loss in ${visit.orderProcess.processType} for Bag #${visit.order.bagNumber}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_loss_jtx`,
      });

      await tx.processLossRecord.create({
        data: {
          id: newId("loss"),
          organizationId: actor.organizationId,
          orderId: visit.order.id,
          orderProcessId: visit.orderProcessId,
          processVisitId: visit.id,
          karigarId: visit.karigarId,
          processType: visit.orderProcess.processType,
          businessDate,
          rawMetalLossWeight: newlyRecordedLoss,
          touchSnapshot: touch,
          fineEquivalentLossWeight: fineLoss,
          eligibilityStatus: "ELIGIBLE",
          journalTransactionId: lossJtx.id,
          eligibleAt: new Date(),
          registerSheetId: visit.registerSheetId ?? visit.order.registerSheetId ?? null,
          notes: input.notes?.trim() || null,
          createdById: actor.userId,
        },
      });
    }

    if (extraReturned.gt(ZERO)) {
      const adminPoolAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `ADMIN_POOL_${visit.order.purity.code}`,
        `Admin Stock Pool - ${visit.order.purity.displayLabel}`,
        "ADMIN_KARAT_POOL",
        visit.order.purity.id,
        null
      );
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "EXTRA_METAL_RETURN",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: extraReturned,
        fineEquivalentWeight: calculateFineEquivalent(extraReturned, touch),
        sourceAccountId: (visit.heldByAdmin ? holdAcct : karigarAcct).id,
        destinationAccountId: adminPoolAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-EXTRA-OUT`,
        reason: `Extra metal returned on receive of Bag #${visit.order.bagNumber}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_extra_jtx`,
      });
    }

    if (!visit.heldByAdmin && returnedMetal.gt(ZERO)) {
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: returnedMetal,
        fineEquivalentWeight: calculateFineEquivalent(returnedMetal, touch),
        sourceAccountId: karigarAcct.id,
        destinationAccountId: holdAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-RETURN`,
        reason: `Received ${returnedMetal.toFixed(3)}g back from ${visit.karigar.name} (${visit.orderProcess.processType})`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_ret_jtx`,
      });
    }

    await tx.metalMovement.create({
      data: {
        id: newId("mm"),
        organizationId: actor.organizationId,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        movementType: "KARIGAR_FINAL_RETURN",
        fromProcessType: visit.orderProcess.processType,
        karigarId: visit.karigarId,
        businessDate,
        grossWeight: roundInternal(returnedMetal.add(returnedStone)),
        nonGoldWeight: returnedStone,
        netMetalWeight: returnedMetal,
        touchSnapshot: touch,
        fineEquivalentWeight: calculateFineEquivalent(returnedMetal, touch),
        notes:
          input.notes?.trim() ||
          input.weightIncreaseReason?.trim() ||
          null,
        idempotencyKey: `${idemp}_mm`,
        createdById: actor.userId,
      },
    });

    await tx.processVisit.update({
      where: { id: visit.id },
      data: {
        status: "CLOSED",
        metalOutWeight: returnedMetal,
        nonGoldOutWeight: returnedStone,
        grossOutWeight: roundInternal(returnedMetal.add(returnedStone)),
        lastWeighedMetalWeight: returnedMetal,
        extraGoldAddedWeight: ZERO,
        extraMetalReturnedWeight: roundInternal(
          new Decimal(visit.extraMetalReturnedWeight).add(extraReturned)
        ),
        custodyRemainingWeight: ZERO,
        heldByAdmin: false,
        rawLossWeight: roundInternal(
          new Decimal(visit.rawLossWeight).add(newlyRecordedLoss)
        ),
        fineLossWeight: roundInternal(
          new Decimal(visit.fineLossWeight).add(fineLoss)
        ),
      },
    });

    await tx.orderProcess.update({
      where: { id: visit.orderProcessId },
      data: {
        status: "CLOSED",
        returnedMetalWeight: returnedMetal,
        latestGrossOutWeight: roundInternal(returnedMetal.add(returnedStone)),
        carriedStoneOutWeight: returnedStone,
        custodyMetalWeight: ZERO,
        extraReturnedMetalWeight: roundInternal(
          new Decimal(visit.orderProcess.extraReturnedMetalWeight).add(
            extraReturned
          )
        ),
        closedLossWeight: roundInternal(
          new Decimal(visit.orderProcess.closedLossWeight).add(newlyRecordedLoss)
        ),
        closedAt: new Date(),
        closedById: actor.userId,
      },
    });

    await tx.order.update({
      where: { id: visit.order.id },
      data: {
        totalRawLossWeight: roundInternal(
          new Decimal(visit.order.totalRawLossWeight).add(newlyRecordedLoss)
        ),
        totalFineLossWeight: roundInternal(
          new Decimal(visit.order.totalFineLossWeight).add(fineLoss)
        ),
      },
    });

    return {
      ok: true,
      returnedMetalWeight: returnedMetal.toFixed(3),
      newlyRecordedLossWeight: newlyRecordedLoss.toFixed(3),
    };
  });
}

export async function resumeHeldWork(
  actor: ActorContext,
  input: {
    processVisitId: string;
    businessDate?: string | Date;
    idempotencyKey?: string;
  }
) {
  assertStaff(actor);
  await ensureFlexibleWorkflowSchema();
  const businessDate = parseBusinessDate(input.businessDate);
  const idemp = input.idempotencyKey || newId("resume");

  return prisma.$transaction(async (tx) => {
    const visit = await tx.processVisit.findFirst({
      where: { id: input.processVisitId, organizationId: actor.organizationId },
      include: {
        order: { include: { purity: true } },
        orderProcess: true,
        karigar: true,
      },
    });
    if (!visit) throw new NotFoundError("Process visit not found");
    if (!visit.heldByAdmin) {
      throw new ConflictError("This visit is already with the karigar");
    }
    const amt = roundInternal(visit.lastWeighedMetalWeight);
    const touch = new Decimal(visit.touchSnapshot);
    if (amt.gt(ZERO)) {
      const holdAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `ORDER_ADMIN_HOLD_${visit.order.purity.code}`,
        `Order Held By Admin - ${visit.order.purity.displayLabel}`,
        "KARIGAR_CUSTODY",
        visit.order.purity.id,
        null
      );
      const karigarAcct = await ensureAccount(
        tx,
        actor.organizationId,
        `KARIGAR_CUSTODY_${visit.karigar.id}`,
        `Karigar Custody - ${visit.karigar.name} (${visit.karigar.karigarCode})`,
        "KARIGAR_CUSTODY",
        null,
        visit.karigar.id
      );
      await postJournal(tx, {
        organizationId: actor.organizationId,
        actorId: actor.userId,
        transactionType: "PROCESS_CUSTODY_TRANSFER",
        businessDate,
        purityId: visit.order.purity.id,
        touchPercent: touch,
        physicalWeight: amt,
        fineEquivalentWeight: calculateFineEquivalent(amt, touch),
        sourceAccountId: holdAcct.id,
        destinationAccountId: karigarAcct.id,
        sourceReference: `BAG-${visit.order.bagNumber}-RESUME`,
        reason: `Returned unfinished Bag #${visit.order.bagNumber} (${amt.toFixed(3)}g) to ${visit.karigar.name} to continue ${visit.orderProcess.processType}`,
        orderId: visit.order.id,
        orderProcessId: visit.orderProcessId,
        processVisitId: visit.id,
        karigarId: visit.karigarId,
        idempotencyKey: `${idemp}_jtx`,
      });
    }

    await tx.processVisit.update({
      where: { id: visit.id },
      data: {
        heldByAdmin: false,
        custodyRemainingWeight: amt,
      },
    });
    await tx.orderProcess.update({
      where: { id: visit.orderProcessId },
      data: { custodyMetalWeight: amt },
    });

    return { ok: true, resumedWeight: amt.toFixed(3) };
  });
}

/**
 * Recovery workspace summary:
 * 1) Running visits needing current weighing (so loss can be recorded & recovered mid-order/repair)
 * 2) All ELIGIBLE unpaid losses (completed, delivered, AND running/repair orders)
 * 3) Karigar statements (per process + overall total)
 */
export async function getFlexibleRecoverySummary(
  organizationId: string,
  karigarId?: string,
  sheetId?: string
) {
  await ensureFlexibleWorkflowSchema();
  const sheetWhere =
    sheetId === "ACTIVE"
      ? { registerSheetId: null }
      : sheetId && sheetId !== "ALL"
      ? { registerSheetId: sheetId }
      : {};
  const [openVisits, pendingProcs, lossRecords] = await Promise.all([
    prisma.processVisit.findMany({
      where: {
        organizationId,
        status: { in: ["OPEN", "PARTIAL"] },
        ...(karigarId ? { karigarId } : {}),
        order: {
          status: {
            notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"],
          },
          ...sheetWhere,
        },
      },
      include: {
        karigar: { select: { id: true, name: true, karigarCode: true } },
        order: {
          select: {
            id: true,
            bagNumber: true,
            orderName: true,
            status: true,
            touchSnapshot: true,
            purity: { select: { displayLabel: true } },
          },
        },
        orderProcess: { select: { id: true, processType: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.orderProcess.findMany({
      where: {
        organizationId,
        status: { in: ["PENDING", "IN_PROGRESS", "PARTIAL_RETURN"] },
        custodyMetalWeight: { gt: 0 },
        assignedKarigarId: karigarId ? karigarId : { not: null },
        visits: {
          none: { status: { in: ["OPEN", "PARTIAL"] } },
        },
        order: {
          status: {
            notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"],
          },
          ...sheetWhere,
        },
      },
      include: {
        assignedKarigar: { select: { id: true, name: true, karigarCode: true } },
        order: {
          select: {
            id: true,
            bagNumber: true,
            orderName: true,
            status: true,
            touchSnapshot: true,
            purity: { select: { displayLabel: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.processLossRecord.findMany({
      where: {
        organizationId,
        eligibilityStatus: { not: "VOIDED" },
        ...(karigarId ? { karigarId } : {}),
        ...sheetWhere,
        order: {
          status: { notIn: ["CANCELLED", "CANCELLATION_PENDING_RECONCILIATION"] },
        },
      },
      include: {
        karigar: { select: { id: true, name: true, karigarCode: true } },
        order: {
          select: {
            id: true,
            bagNumber: true,
            orderName: true,
            status: true,
            deliveryStatus: true,
          },
        },
        recoveryAllocations: {
          where: { status: "ACTIVE" },
          select: { allocatedFineWeight: true },
        },
        lossWriteOffs: {
          where: { status: "ACTIVE" },
          select: { writtenOffFineWeight: true },
        },
        makingDeductions: {
          where: { status: "ACTIVE" },
          select: { deductedFineWeight: true },
        },
      },
      orderBy: { businessDate: "desc" },
    }),
  ]);

  const runningVisitsNeedingWeighing = [
    ...openVisits.map((v) => ({
      processVisitId: v.id as string | null,
      orderProcessId: v.orderProcess.id,
      orderId: v.order.id,
      bagNumber: v.order.bagNumber,
      orderName: v.order.orderName,
      orderStatus: v.order.status,
      processType: v.orderProcess.processType,
      processLabel:
        PROCESS_DISPLAY_LABELS[v.orderProcess.processType as ProcessType] ||
        v.orderProcess.processType,
      karigarId: v.karigar.id,
      karigarName: v.karigar.name,
      purityLabel: v.order.purity.displayLabel,
      touchPercent: Number(v.order.touchSnapshot).toFixed(2),
      previousWeighedMetalWeight: Number(v.lastWeighedMetalWeight).toFixed(3),
      extraGoldAddedWeight: Number(v.extraGoldAddedWeight).toFixed(3),
      extraMetalReturnedWeight: Number(v.extraMetalReturnedWeight).toFixed(3),
      stoneWeight: Number(v.nonGoldInWeight).toFixed(3),
      heldByAdmin: v.heldByAdmin,
      needsWeighing: true,
    })),
    ...pendingProcs
      .filter((p) => p.assignedKarigar)
      .map((p) => ({
        processVisitId: null as string | null,
        orderProcessId: p.id,
        orderId: p.order.id,
        bagNumber: p.order.bagNumber,
        orderName: p.order.orderName,
        orderStatus: p.order.status,
        processType: p.processType,
        processLabel:
          PROCESS_DISPLAY_LABELS[p.processType as ProcessType] || p.processType,
        karigarId: p.assignedKarigar!.id,
        karigarName: p.assignedKarigar!.name,
        purityLabel: p.order.purity.displayLabel,
        touchPercent: Number(p.order.touchSnapshot).toFixed(2),
        previousWeighedMetalWeight: Number(p.custodyMetalWeight).toFixed(3),
        extraGoldAddedWeight: "0.000",
        extraMetalReturnedWeight: "0.000",
        stoneWeight: Number(p.carriedStoneInWeight).toFixed(3),
        heldByAdmin: false,
        needsWeighing: true,
      })),
  ];

  // Per Karigar + Process statement
  const statementMap = new Map<
    string,
    {
      karigarId: string;
      karigarName: string;
      processType: string;
      processLabel: string;
      totalHistoricalFine: Decimal;
      recoveredFine: Decimal;
      writtenOffFine: Decimal;
      stillRecoverableFine: Decimal;
    }
  >();

  for (const l of lossRecords) {
    if (l.eligibilityStatus !== "ELIGIBLE") continue;
    const recovered = l.recoveryAllocations.reduce(
      (s, a) => roundInternal(s.add(a.allocatedFineWeight)),
      ZERO
    );
    const writtenOff = l.lossWriteOffs.reduce(
      (s, w) => roundInternal(s.add(w.writtenOffFineWeight)),
      ZERO
    );
    const makingDed = l.makingDeductions.reduce(
      (s, m) => roundInternal(s.add(m.deductedFineWeight)),
      ZERO
    );
    const total = roundInternal(l.fineEquivalentLossWeight);
    const remaining = roundInternal(total.sub(recovered).sub(writtenOff).sub(makingDed));
    const key = `${l.karigarId}__${l.processType}`;
    const existing = statementMap.get(key) ?? {
      karigarId: l.karigarId,
      karigarName: l.karigar.name,
      processType: l.processType,
      processLabel:
        PROCESS_DISPLAY_LABELS[l.processType as ProcessType] || l.processType,
      totalHistoricalFine: ZERO,
      recoveredFine: ZERO,
      writtenOffFine: ZERO,
      stillRecoverableFine: ZERO,
    };
    existing.totalHistoricalFine = roundInternal(
      existing.totalHistoricalFine.add(total)
    );
    existing.recoveredFine = roundInternal(existing.recoveredFine.add(recovered));
    existing.writtenOffFine = roundInternal(
      existing.writtenOffFine.add(writtenOff).add(makingDed)
    );
    existing.stillRecoverableFine = roundInternal(
      existing.stillRecoverableFine.add(remaining.gt(ZERO) ? remaining : ZERO)
    );
    statementMap.set(key, existing);
  }

  return {
    runningVisitsNeedingWeighing,
    karigarStatements: Array.from(statementMap.values()).map((s) => ({
      karigarId: s.karigarId,
      karigarName: s.karigarName,
      processType: s.processType,
      processLabel: s.processLabel,
      totalHistoricalFine: s.totalHistoricalFine.toFixed(4),
      recoveredFine: s.recoveredFine.toFixed(4),
      writtenOffFine: s.writtenOffFine.toFixed(4),
      stillRecoverableFine: s.stillRecoverableFine.toFixed(4),
    })),
  };
}
