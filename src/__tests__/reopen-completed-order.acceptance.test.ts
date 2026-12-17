import { describe, expect, it } from "vitest";
import {
  ActorContext,
  ConflictError,
  ErpDomainService,
  InMemoryTransactionalRepository,
} from "../lib/domain";

function createTestEnvironment() {
  const repo = new InMemoryTransactionalRepository();
  const service = new ErpDomainService(repo);
  const admin: ActorContext = {
    userId: "usr_admin_1",
    organizationId: "org_am_jewellers",
    role: "OWNER_ADMIN",
    email: "admin@amjewellers.local",
    name: "Owner Admin",
  };
  return { repo, service, admin };
}

async function setupBase(openingGrams = "100.000") {
  const env = createTestEnvironment();
  const purity92 = await env.service.configurePurity(env.admin, {
    code: "P_92",
    displayLabel: "22K (92%)",
    karatLabel: "22KT",
    touchPercent: "92.0000",
  });
  await env.service.postOpeningBalance(env.admin, {
    purityId: purity92.id,
    physicalWeight: openingGrams,
    businessDate: "2026-12-15",
    reason: "Opening Stock",
    idempotencyKey: "open_reopen_test",
  });
  const customer = await env.service.createCustomer(env.admin, {
    name: "Test Jewellers",
    phone: "9999999999",
  });
  const karigar = await env.service.createKarigar(env.admin, {
    name: "Hasan Bhai",
    karigarCode: "KAR-001",
    capabilities: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
  });
  return { ...env, purity92, customer, karigar };
}

describe("Reopen Completed Order to Production - Acceptance Tests", () => {
  it("Test 1: Reopen Completed Bag -> Undo Last Step -> Fix OUT weight -> Re-Complete -> Bill (zero double loss, 0.000 discrepancy)", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "RC-101",
      customerId: customer.id,
      orderName: "Gents Ring",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
    });

    const firstRet = await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.500",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_filing_1",
    });

    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_comp_1",
    });

    let recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("90.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("9.500");
    expect(recon.totals.processLossEligibleFine).toBe("0.460"); // 0.500 * 92%
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Reopen completed order back to production
    const reopened = await service.reopenCompletedOrder(admin, {
      orderId: order.id,
      reason: "Wrong OUT weight entered before billing",
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_reopen",
    });
    expect(reopened.order.status).toBe("IN_PROCESS");
    expect(reopened.order.finishedNetMetalWeight).toBeNull();
    expect(reopened.reopenedWeight.toFixed(3)).toBe("9.500");
    expect(reopened.reopenedLossRecordsCount).toBe(1);

    recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("90.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.karigarCustodyFine).toBe("8.740"); // 9.500 * 92%
    expect(recon.totals.processLossPendingFine).toBe("0.460");
    expect(recon.totals.processLossEligibleFine).toBe("0.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Undo the mistaken Filing return visit cleanly
    await service.reverseProcessVisit(admin, {
      orderId: order.id,
      visitId: firstRet.visit.id,
      reason: "Correct Filing OUT weight",
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_undo",
    });

    // Re-enter corrected Filing OUT: 9.700g (loss 0.300g instead of 0.500g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.700",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_filing_2",
    });

    const recompleted = await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc1_comp_2",
    });

    expect(recompleted.order.finishedNetMetalWeight?.toFixed(3)).toBe("9.700");
    expect(recompleted.order.totalRawLossWeight.toFixed(3)).toBe("0.300");

    const ws = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: karigar.id,
    });
    expect(Number(ws.karigarSummaries[0].outstandingFine).toFixed(3)).toBe("0.276"); // ONLY 0.300g * 92%, zero duplicate!

    recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("90.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("9.700");
    expect(recon.totals.totalProcessLossFine).toBe("0.276");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "4",
        },
      ],
      idempotencyKey: "rc1_bill",
    });

    recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");
  });

  it("Test 2: Blocks reopen once order is Billed & Delivered", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "RC-102",
      customerId: customer.id,
      orderName: "Ladies Ring",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
    });

    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.800",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc2_filing",
    });
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc2_comp",
    });
    await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "4",
        },
      ],
      idempotencyKey: "rc2_bill",
    });

    await expect(
      service.reopenCompletedOrder(admin, {
        orderId: order.id,
        idempotencyKey: "rc2_reopen",
      })
    ).rejects.toThrow(ConflictError);
  });

  it("Test 3: Blocks reopen if Karigar loss on that order has already been recovered/settled", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "RC-103",
      customerId: customer.id,
      orderName: "Chain",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
    });

    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.000",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc3_filing",
    });
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc3_comp",
    });

    // Settle eligible loss via karigar recovery settlement
    const ws = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: karigar.id,
    });
    await service.postRecoverySettlement(admin, {
      karigarId: karigar.id,
      scopeType: "SINGLE_TOUCH",
      scopeTouchPercent: "92.00",
      businessDate: "2026-12-15",
      lines: [{ purityId: purity92.id, grossWeight: "1.000", touchPercent: "92" }],
      shortageAction: "CARRY_FORWARD",
      snapshotClaimIds: ws.touchGroups[0].claimIds,
      snapshotExpectedOutstandingFine: ws.touchGroups[0].outstandingFine,
      idempotencyKey: "rc3_rec",
    });

    await expect(
      service.reopenCompletedOrder(admin, {
        orderId: order.id,
        idempotencyKey: "rc3_reopen",
      })
    ).rejects.toThrow(ConflictError);
  });

  it("Test 4: Customer Repair Bag reopen preserves Admin Stock 100% untouched", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "RC-104",
      customerId: customer.id,
      orderName: "Repair Ring",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
      isCustomerRepair: true,
      customerRepairWeight: "5.000",
    });

    const ret1 = await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.900",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc4_filing_1",
    });
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc4_comp_1",
    });

    await service.reopenCompletedOrder(admin, {
      orderId: order.id,
      idempotencyKey: "rc4_reopen",
    });
    await service.reverseProcessVisit(admin, {
      orderId: order.id,
      visitId: ret1.visit.id,
      reason: "Fix repair weight",
      businessDate: "2026-12-15",
      idempotencyKey: "rc4_undo",
    });
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.950",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc4_filing_2",
    });
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc4_comp_2",
    });

    const recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("100.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("4.950");
    expect(recon.totals.totalProcessLossFine).toBe("0.046"); // 0.050 * 92%
    expect(recon.totals.discrepancyFine).toBe("0.000");
  });

  it("Test 5: Complete -> Bill & Deliver -> Cancel Bill -> Reopen to Production -> Undo & Fix -> Re-Complete -> Re-Bill (zero double counting)", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "RC-105",
      customerId: customer.id,
      orderName: "Billed Chain",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
    });

    const ret1 = await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.400",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_filing_1",
    });

    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_comp_1",
    });

    const bill1 = await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "4",
        },
      ],
      idempotencyKey: "rc5_bill_1",
    });

    // While live bill is active, reopen MUST stay blocked
    await expect(
      service.reopenCompletedOrder(admin, {
        orderId: order.id,
        idempotencyKey: "rc5_reopen_blocked",
      })
    ).rejects.toThrow(ConflictError);

    // Step 1: Cancel the posted bill
    await service.cancelPostedBill(admin, {
      billId: bill1.bill.id,
      reason: "Wrong filing weight before delivery",
    });

    // Step 2: Reopen to Production (moves 9.400g from CUSTOMER_DELIVERED -> KARIGAR_CUSTODY)
    const reopened = await service.reopenCompletedOrder(admin, {
      orderId: order.id,
      reason: "Fix filing OUT weight after cancelling bill",
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_reopen_ok",
    });
    expect(reopened.order.status).toBe("IN_PROCESS");
    expect(reopened.order.deliveryStatus).toBe("NOT_DELIVERED");
    expect(reopened.order.billingStatus).toBe("UNBILLED");
    expect(reopened.reopenedWeight.toFixed(3)).toBe("9.400");

    let recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("90.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.finishedGoodsFine).toBe("0.000");
    expect(recon.totals.karigarCustodyFine).toBe("8.648"); // 9.400 * 92%
    expect(recon.totals.discrepancyFine).toBe("0.000");
    expect(recon.totals.isBalanced).toBe(true);

    // Step 3: Undo mistaken Filing return & re-enter corrected 9.800g (0.200g loss)
    await service.reverseProcessVisit(admin, {
      orderId: order.id,
      visitId: ret1.visit.id,
      reason: "Correct Filing OUT weight",
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_undo",
    });
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.800",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_filing_2",
    });

    // Step 4: Re-Complete & Re-Bill
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "rc5_comp_2",
    });
    await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "4",
        },
      ],
      idempotencyKey: "rc5_bill_2",
    });

    recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("90.000");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.finishedGoodsFine).toBe("0.000");
    expect(recon.totals.karigarCustodyFine).toBe("0.000");
    expect(recon.totals.totalProcessLossFine).toBe("0.184"); // 0.200 * 92% exact once!
    expect(recon.totals.discrepancyFine).toBe("0.000");
    expect(recon.totals.isBalanced).toBe(true);
  });
});
