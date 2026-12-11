import { describe, expect, it } from "vitest";
import { ErpDomainService } from "../lib/domain/erp-service";
import { InMemoryTransactionalRepository } from "../lib/domain/repository";
import { ActorContext } from "../lib/domain/types";

function createTestEnv() {
  const repo = new InMemoryTransactionalRepository();
  const service = new ErpDomainService(repo);
  const admin: ActorContext = {
    userId: "usr_admin",
    organizationId: "org_1",
    role: "OWNER_ADMIN",
    email: "admin@amjewellers.local",
    name: "Owner Admin",
  };
  return { repo, service, admin };
}

describe("Meena (Non-Gold Color) Workflow & Billing", () => {
  it("tracks Meena added between Filing (5g -> 4g) and Free Polish (+0.5g Meena -> 4.4g out = 0.1g loss), subtracts at completion, and bills without double counting", async () => {
    const { service, admin } = createTestEnv();

    const p92 = await service.configurePurity(admin, {
      code: "22K_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });

    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "10.000",
      businessDate: "2026-12-10",
      reason: "Opening 22K",
      idempotencyKey: "meena_open_92",
    });

    const customer = await service.createCustomer(admin, {
      name: "CN Jewellers",
    });
    const karigar = await service.createKarigar(admin, {
      karigarCode: "KAR-01",
      name: "Hasan",
      capabilities: ["FILING", "FREE_POLISH"],
    });

    const created = await service.createOrder(admin, {
      bagNumber: "201",
      customerId: customer.id,
      purityId: p92.id,
      orderName: "Meena Ring",
      orderDate: "2026-12-10",
      selectedProcesses: ["FILING", "FREE_POLISH"],
    });

    // 1. Filing: 5.000g IN -> 4.000g OUT = 1.000g loss
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FILING",
      karigarId: karigar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.000",
      closeProcess: true,
      businessDate: "2026-12-10",
      idempotencyKey: "meena_filing_1",
    });

    // 2. Free Polish: 4.000g metal IN + 0.500g MEENA (non-gold) -> 4.400g gross OUT = 0.100g metal loss
    const fpRes = await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FREE_POLISH",
      karigarId: karigar.id,
      grossInWeight: "4.000",
      grossOutWeight: "4.400",
      stoneComponents: [
        {
          componentType: "MEENA",
          direction: "ADDED",
          pieces: 0,
          weightGrams: "0.500",
        },
      ],
      closeProcess: true,
      businessDate: "2026-12-10",
      idempotencyKey: "meena_fp_1",
    });

    expect(fpRes.process.closedLossWeight.toFixed(3)).toBe("0.100");
    expect(fpRes.process.carriedStoneOutWeight.toFixed(3)).toBe("0.500");

    // 3. Complete bag: Finished Gross = 4.400g, Meena = 0.500g, Finished Net Metal = 3.900g
    const completed = await service.completeOrder(admin, {
      orderId: created.order.id,
      businessDate: "2026-12-10",
      idempotencyKey: "meena_complete_1",
    });
    expect(completed.order.finishedGrossWeight?.toFixed(3)).toBe("4.400");
    expect(completed.order.finishedStoneWeight?.toFixed(3)).toBe("0.500");
    expect(completed.order.finishedNetMetalWeight?.toFixed(3)).toBe("3.900");

    // Admin Stock must be 5.000g (only Filing IN deducted; Meena never touches gold stock)
    const dashboardBeforeBill = await service.getDashboardSummary(admin);
    const pool92 = dashboardBeforeBill.groupA_adminStock.byPurity.find(
      (p) => p.purityId === p92.id
    );
    expect(pool92?.physicalWeight).toBe("5.000");

    // 4. Create Bill with Meena (-0.100g adjustment on manual weight, no double counting)
    // Base net = 3.900g, Meena adjustment = -0.100g -> Chargeable = 3.800g @ 92% = 3.4960g fine
    const billRes = await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-10",
      lines: [
        {
          orderId: created.order.id,
          billingBasis: "MANUAL",
          manualChargeableWeight: "3.800",
          customGrossWeight: "3.900",
          customStoneWeight: "0.000",
          customAdWeight: "0.000",
          customNetWeight: "3.800",
          makingPercentagePoints: "0",
          adjustmentReason: "Meena: -0.100g",
        },
      ],
      idempotencyKey: "meena_bill_1",
    });

    expect(billRes.bill.totalFineGold.toFixed(4)).toBe("3.4960");
    expect(billRes.bill.deliveredFineMetal.toFixed(4)).toBe("3.5880"); // 3.900 * 0.92 physical net metal

    // Admin Stock remains 5.000g after billing (no double deduction)
    const dashboardAfterBill = await service.getDashboardSummary(admin);
    const pool92After = dashboardAfterBill.groupA_adminStock.byPurity.find(
      (p) => p.purityId === p92.id
    );
    expect(pool92After?.physicalWeight).toBe("5.000");
  });
});
