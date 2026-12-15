import { describe, expect, it } from "vitest";
import {
  ActorContext,
  ErpDomainService,
  InMemoryTransactionalRepository,
  ValidationError,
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
    idempotencyKey: "open_repair_test",
  });
  const customer = await env.service.createCustomer(env.admin, {
    name: "Maruti Jewellers",
    phone: "9999999999",
  });
  const karigar = await env.service.createKarigar(env.admin, {
    name: "Hasan Bhai",
    karigarCode: "KAR-001",
    capabilities: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
  });
  return { ...env, purity92, customer, karigar };
}

describe("Customer Repair Bag (Customer's Own Gold) - End-to-End Acceptance Tests", () => {
  it("Test 1: Repair Loss Case (5.000g customer piece -> 4.900g finished, 0.100g Filing loss) — Admin Stock untouched, 0.000 discrepancy, customer credited for loss", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "R-101",
      customerId: customer.id,
      orderName: "Repair Ring",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
      isCustomerRepair: true,
      customerRepairWeight: "5.000",
    });

    // Issue 5.000g customer piece to Filing karigar via giveWorkToProcess
    await service.giveWorkToProcess(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      businessDate: "2026-12-15",
      idempotencyKey: "t1_gw",
    });

    let recon = await service.getDailyReconciliation(admin);
    let p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("100.000");
    expect(p92.adminFineEquivalent).toBe("92.000");
    expect(recon.totals.karigarCustodyFine).toBe("4.600"); // 5.000 * 92%
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Receive Work: 4.900g returned -> 0.100g loss tracked on Karigar
    const ret = await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.900",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t1_out",
    });

    expect(ret.visit.rawLossWeight.toFixed(3)).toBe("0.100");
    expect(ret.lossRecord?.rawMetalLossWeight.toFixed(3)).toBe("0.100");
    expect(ret.lossRecord?.fineEquivalentLossWeight.toFixed(3)).toBe("0.092");

    recon = await service.getDailyReconciliation(admin);
    p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("100.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Complete order -> Finished Goods holds 4.900g, Admin Stock still 100.000g
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "t1_comp",
    });

    recon = await service.getDailyReconciliation(admin);
    p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("100.000");
    expect(p92.finishedGoodsPhysicalWeight).toBe("4.900");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Bill & Deliver with 0% wastage + Rs 500 making charge
    const { bill } = await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "0",
          makingChargesRupees: "500",
        },
      ],
      idempotencyKey: "t1_bill",
    });

    expect(bill.totalFineGold.toFixed(3)).toBe("-0.092");
    expect(bill.totalCashRupees.toFixed(2)).toBe("500.00");
    expect(bill.commercialMakingFine.toFixed(3)).toBe("0.000");

    recon = await service.getDailyReconciliation(admin);
    p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("100.000");
    expect(p92.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    const dash = await service.getDashboardSummary(admin);
    expect(dash.groupA_adminStock.totalFine).toBe("92.0000");
    expect(dash.groupB_customerGoldOwed.totalFine).toBe("-0.0920");
    expect(dash.groupC_productionAndRecovery.outstandingLossFine).toBe("0.0920");
    const totalPosition =
      Number(dash.groupA_adminStock.totalFine) +
      Number(dash.groupB_customerGoldOwed.totalFine) +
      Number(dash.groupC_productionAndRecovery.outstandingLossFine);
    expect(totalPosition.toFixed(4)).toBe("92.0000");

    // Also test editing same bill with 2% wastage on 4.900g = +0.098g fine -> net bill +0.006g fine
    const edited = await service.editPostedBill(admin, {
      billId: bill.id,
      billDate: "2026-12-15",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "2",
          makingChargesRupees: "500",
        },
      ],
    });
    expect(edited.bill.totalFineGold.toFixed(3)).toBe("0.006");
    expect(edited.bill.commercialMakingFine.toFixed(3)).toBe("0.098");
  });

  it("Test 2: Extra Admin Gold Case (5.000g customer piece + 0.600g Admin gold -> 5.500g finished, 0.100g loss)", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "R-102",
      customerId: customer.id,
      orderName: "Repair Chain",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
      isCustomerRepair: true,
      customerRepairWeight: "5.000",
    });

    // Initial issue of 5.000g via issueMetalToOrder -> Admin Stock stays 100.000g
    await service.issueMetalToOrder(admin, {
      orderId: order.id,
      karigarId: karigar.id,
      metalWeight: "5.000",
      businessDate: "2026-12-15",
      idempotencyKey: "t2_init",
    });

    let recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("100.000");

    // Add +0.600g extra Admin gold via addFilingGoldIssue -> ONLY 0.600g deducts from Admin Stock!
    await service.addFilingGoldIssue(admin, {
      orderId: order.id,
      karigarId: karigar.id,
      additionalWeight: "0.600",
      businessDate: "2026-12-15",
      idempotencyKey: "t2_extra",
    });

    recon = await service.getDailyReconciliation(admin);
    let p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("99.400");
    expect(p92.adminFineEquivalent).toBe("91.448");
    expect(recon.totals.karigarCustodyFine).toBe("5.152"); // 5.600 * 92%
    expect(recon.totals.discrepancyFine).toBe("0.000");

    // Receive Work: 5.500g out -> 0.100g Karigar loss
    const ret = await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.600",
      grossOutWeight: "5.500",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t2_out",
    });
    expect(ret.visit.rawLossWeight.toFixed(3)).toBe("0.100");
    expect(ret.lossRecord?.fineEquivalentLossWeight.toFixed(3)).toBe("0.092");

    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "t2_comp",
    });

    // Bill with 2% wastage on 5.500g out:
    // metalChargeFine = (5.500 - 5.000) * 92% = +0.460g fine
    // makingChargeFine = 5.500 * 2% = +0.110g fine
    // totalFineGold = +0.570g fine
    const { bill, lines } = await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "2",
        },
      ],
      idempotencyKey: "t2_bill",
    });

    expect(lines[0].metalChargeFine.toFixed(3)).toBe("0.460");
    expect(lines[0].makingChargeFine.toFixed(3)).toBe("0.110");
    expect(lines[0].fineGold.toFixed(3)).toBe("0.570");
    expect(bill.totalFineGold.toFixed(3)).toBe("0.570");
    expect(bill.commercialMakingFine.toFixed(3)).toBe("0.110");

    recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("99.400");
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");

    const dash = await service.getDashboardSummary(admin);
    expect(dash.groupA_adminStock.totalFine).toBe("91.4480");
    expect(dash.groupB_customerGoldOwed.totalFine).toBe("0.5700");
    expect(dash.groupC_productionAndRecovery.outstandingLossFine).toBe("0.0920");
    const totalPosition =
      Number(dash.groupA_adminStock.totalFine) +
      Number(dash.groupB_customerGoldOwed.totalFine) +
      Number(dash.groupC_productionAndRecovery.outstandingLossFine);
    // 92.0000 opening + 0.1100 making profit = 92.1100
    expect(totalPosition.toFixed(4)).toBe("92.1100");
  });

  it("Test 3: Multi-Stage Repair with Setting Stones (Filing -> Free Polish -> Setting +0.500g AD -> Final Polish)", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "R-103",
      customerId: customer.id,
      orderName: "AD Bangle Repair",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
      isCustomerRepair: true,
    });

    // Stage 1: Filing (weighed in as 5.000g -> out 4.950g, loss 0.050g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.950",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t3_filing",
    });

    // Stage 2: Free Polish (4.950 -> 4.940, loss 0.010g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FREE_POLISH",
      karigarId: karigar.id,
      grossInWeight: "4.950",
      grossOutWeight: "4.940",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t3_fp",
    });

    // Stage 3: Setting (+0.500g AD added -> 5.420g gross out, 4.920g net gold, loss 0.020g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "SETTING",
      karigarId: karigar.id,
      grossInWeight: "4.940",
      grossOutWeight: "5.420",
      stoneComponents: [{ componentType: "AD", weightGrams: "0.500", pieces: 10 }],
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t3_set",
    });

    // Stage 4: Final Polish (5.420g gross in -> 5.400g gross out, 4.900g net gold, loss 0.020g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FINAL_POLISH",
      karigarId: karigar.id,
      grossInWeight: "5.420",
      grossOutWeight: "5.400",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t3_fin",
    });

    const completed = await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "t3_comp",
    });
    expect(completed.order.totalRawLossWeight.toFixed(3)).toBe("0.100");
    expect(completed.order.finishedGrossWeight?.toFixed(3)).toBe("5.400");
    expect(completed.order.finishedStoneWeight?.toFixed(3)).toBe("0.500");
    expect(completed.order.finishedNetMetalWeight?.toFixed(3)).toBe("4.900");

    // Bill on NET_METAL: stones excluded -> net diff = 4.900 - 5.000 = -0.100g -> -0.092g fine
    const { bill, lines } = await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-15",
      billType: "ORDER_DELIVERY",
      lines: [
        {
          lineType: "ORDER_LINE",
          orderId: order.id,
          billingBasis: "NET_METAL",
          makingPercentagePoints: "0",
          makingChargesRupees: "750",
        },
      ],
      idempotencyKey: "t3_bill",
    });

    expect(lines[0].chargeableWeight.toFixed(3)).toBe("-0.100");
    expect(bill.totalFineGold.toFixed(3)).toBe("-0.092");
    expect(bill.totalCashRupees.toFixed(2)).toBe("750.00");

    const recon = await service.getDailyReconciliation(admin);
    expect(recon.byPurity.find((b) => b.purityId === purity92.id)!.adminPhysicalWeight).toBe("100.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");
  });

  it("Test 4: Delete & Rollback + Return Unused Gold Safety (5.000g customer + 0.600g Admin -> returns ONLY 0.600g to Admin)", async () => {
    const { service, admin, purity92, customer, karigar } = await setupBase("100.000");

    const { order } = await service.createOrder(admin, {
      bagNumber: "R-104",
      customerId: customer.id,
      orderName: "Cancelled Repair",
      purityId: purity92.id,
      orderDate: "2026-12-15",
      selectedProcesses: ["FILING"],
      isCustomerRepair: true,
      customerRepairWeight: "5.000",
    });

    await service.issueMetalToOrder(admin, {
      orderId: order.id,
      karigarId: karigar.id,
      metalWeight: "5.000",
      businessDate: "2026-12-15",
      idempotencyKey: "t4_init",
    });
    await service.addFilingGoldIssue(admin, {
      orderId: order.id,
      karigarId: karigar.id,
      additionalWeight: "0.600",
      businessDate: "2026-12-15",
      idempotencyKey: "t4_extra",
    });

    // Guard check: cannot return 1.000g to Admin when only 0.600g came from Admin Stock
    await expect(
      service.returnUnusedGoldFromFiling(admin, {
        orderId: order.id,
        grossWeight: "1.000",
        reason: "Excess",
        idempotencyKey: "t4_bad_ret",
      })
    ).rejects.toThrow(ValidationError);

    // Complete order (5.600g -> 5.500g finished, 0.100g loss)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.600",
      grossOutWeight: "5.500",
      closeProcess: true,
      businessDate: "2026-12-15",
      idempotencyKey: "t4_out",
    });
    await service.completeOrder(admin, {
      orderId: order.id,
      businessDate: "2026-12-15",
      idempotencyKey: "t4_comp",
    });

    // Delete with rollback: Admin Stock must return from 99.400g back to EXACTLY 100.000g (NEVER 105.000g!)
    await service.deleteOrderWithRollback(admin, {
      orderId: order.id,
      reason: "Customer took repair back unbilled",
      idempotencyKey: "t4_del",
    });

    const recon = await service.getDailyReconciliation(admin);
    const p92 = recon.byPurity.find((b) => b.purityId === purity92.id)!;
    expect(p92.adminPhysicalWeight).toBe("100.000");
    expect(p92.adminFineEquivalent).toBe("92.000");
    expect(p92.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(recon.totals.totalProcessLossFine).toBe("0.000");
    expect(recon.totals.discrepancyFine).toBe("0.000");
  });
});
