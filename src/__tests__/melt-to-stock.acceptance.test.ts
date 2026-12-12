import { describe, expect, it } from "vitest";
import { ErpDomainService } from "../lib/domain/erp-service";
import { InMemoryTransactionalRepository } from "../lib/domain/repository";
import { ActorContext } from "../lib/domain/types";
import { ConflictError, ValidationError } from "../lib/domain/errors";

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

describe("Melt Order to Admin Stock Acceptance Suite", () => {
  it("1. Melts a COMPLETED 9K bag (Bag #479 scenario) back into 9K Admin Stock with melting loss, keeping all Karigar losses intact", async () => {
    const { service, admin, repo } = createTestEnv();
    const p9k = await service.configurePurity(admin, {
      code: "P_37_5",
      displayLabel: "9K (37.5%)",
      karatLabel: "9KT",
      touchPercent: "37.5000",
    });

    await service.postOpeningBalance(admin, {
      purityId: p9k.id,
      physicalWeight: "10.000",
      businessDate: "2026-12-01",
      idempotencyKey: "melt_open_9k",
    });

    const customer = await service.createCustomer(admin, {
      customerCode: "CUST_M1",
      name: "Radhe Jewellars",
      phone: "9991112223",
    });
    const karFiling = await service.createKarigar(admin, {
      karigarCode: "KAR_M1",
      name: "Hasan Bhai",
      capabilities: ["FILING"],
    });
    const karSetting = await service.createKarigar(admin, {
      karigarCode: "KAR_M2",
      name: "Josim",
      capabilities: ["SETTING"],
    });

    const { order } = await service.createOrder(admin, {
      bagNumber: "479",
      orderName: "g ring",
      customerId: customer.id,
      purityId: p9k.id,
      selectedProcesses: ["FILING", "SETTING"],
    });

    // Filing: 4.735g -> 4.000g (loss 0.735g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: karFiling.id,
      grossInWeight: "4.735",
      grossOutWeight: "4.000",
      closeProcess: true,
      idempotencyKey: "melt_fil",
    });

    // Setting: 4.000g + 0.080g AD -> 4.060g out (3.980g net gold, loss 0.020g)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "SETTING",
      karigarId: karSetting.id,
      grossInWeight: "4.000",
      grossOutWeight: "4.060",
      stoneComponents: [
        { componentType: "AD", direction: "ADDED", pieces: 1, weightGrams: "0.080" },
      ],
      closeProcess: true,
      idempotencyKey: "melt_set",
    });

    await service.completeOrder(admin, {
      orderId: order.id,
      idempotencyKey: "melt_comp",
    });

    // Before melt: Admin 9K = 10 - 4.735 = 5.265g, Finished Goods = 3.980g
    // Melt back into 9K with 0.030g melting loss => 3.950g returned to 9K Admin Pool
    const res = await service.meltOrderToAdminStock(admin, {
      orderId: order.id,
      targetPurityId: p9k.id,
      returnedPhysicalWeight: "3.950",
      reason: "Order cancelled & melted",
      idempotencyKey: "melt_bag_479",
    });

    expect(res.order.status).toBe("CANCELLED");
    expect(res.returnedPhysicalWeight.toFixed(3)).toBe("3.950");
    expect(res.meltLossPhysicalWeight.toFixed(3)).toBe("0.030");

    // Reconciliation: Admin 9K = 5.265 + 3.950 = 9.215g, FG = 0.000g, zero discrepancy
    const rec = await service.getDailyReconciliation(admin);
    const p9kRow = rec.byPurity.find((r) => r.purityId === p9k.id)!;
    expect(p9kRow.adminPhysicalWeight).toBe("9.215");
    expect(p9kRow.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(rec.totals.discrepancyFine).toBe("0.000");
    expect(rec.totals.isBalanced).toBe(true);

    // Karigar losses MUST remain ELIGIBLE and untouched
    const losses = await repo.runReadOnly((tx) =>
      tx.listProcessLossRecords(admin.organizationId, order.id)
    );
    expect(losses).toHaveLength(2);
    expect(losses.every((l) => l.eligibilityStatus === "ELIGIBLE")).toBe(true);
    expect(losses.find((l) => l.processType === "FILING")?.rawMetalLossWeight.toFixed(3)).toBe("0.735");
    expect(losses.find((l) => l.processType === "SETTING")?.rawMetalLossWeight.toFixed(3)).toBe("0.020");

    // Ineligible for billing
    const ws = await service.getBillingWorkspace(admin, { customerId: customer.id });
    const orderBillItem = ws.orders.find((o) => o.id === order.id);
    expect(orderBillItem?.eligibility).toBe("INELIGIBLE");
  });

  it("2. Melts a COMPLETED 9K bag directly into Fine Gold (100%) with small melting loss", async () => {
    const { service, admin } = createTestEnv();
    const p9k = await service.configurePurity(admin, {
      code: "P_37_5",
      displayLabel: "9K (37.5%)",
      karatLabel: "9KT",
      touchPercent: "37.5000",
    });
    const pFine = await service.configurePurity(admin, {
      code: "FINE_100",
      displayLabel: "Fine (direct)",
      karatLabel: "24KT",
      touchPercent: "100.0000",
      isFineCategory: true,
    });

    await service.postOpeningBalance(admin, {
      purityId: p9k.id,
      physicalWeight: "10.000",
      idempotencyKey: "melt_f_open",
    });

    const customer = await service.createCustomer(admin, {
      customerCode: "CUST_M2",
      name: "Mehta Jewels",
      phone: "9992223334",
    });
    const kar = await service.createKarigar(admin, {
      karigarCode: "KAR_M3",
      name: "Karigar A",
      capabilities: ["FILING"],
    });

    const { order } = await service.createOrder(admin, {
      bagNumber: "480",
      orderName: "ring",
      customerId: customer.id,
      purityId: p9k.id,
      selectedProcesses: ["FILING"],
    });

    // 4.000g -> 3.600g net (loss 0.400g). Fine equivalent = 3.600 * 0.375 = 1.350g fine
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: kar.id,
      grossInWeight: "4.000",
      grossOutWeight: "3.600",
      closeProcess: true,
      idempotencyKey: "melt_f_fil",
    });
    await service.completeOrder(admin, { orderId: order.id, idempotencyKey: "melt_f_comp" });

    // Melt to Direct Fine Gold with 0.015g fine loss => 1.335g returned to Fine Pool
    const res = await service.meltOrderToAdminStock(admin, {
      orderId: order.id,
      targetPurityId: pFine.id,
      returnedPhysicalWeight: "1.335",
      idempotencyKey: "melt_f_exec",
    });

    expect(res.targetPurityLabel).toBe("Fine (direct)");
    expect(res.returnedFineWeight.toFixed(3)).toBe("1.335");
    expect(res.meltLossFineWeight.toFixed(3)).toBe("0.015");

    const rec = await service.getDailyReconciliation(admin);
    const fineRow = rec.byPurity.find((r) => r.purityId === pFine.id)!;
    const p9kRow = rec.byPurity.find((r) => r.purityId === p9k.id)!;
    expect(fineRow.adminPhysicalWeight).toBe("1.335");
    expect(p9kRow.finishedGoodsPhysicalWeight).toBe("0.000");
    expect(p9kRow.adminPhysicalWeight).toBe("6.000");
    expect(rec.totals.discrepancyFine).toBe("0.000");
    expect(rec.totals.isBalanced).toBe(true);
  });

  it("3. Melts an IN_PROCESS bag directly from Karigar custody, clearing custody and preserving loss", async () => {
    const { service, admin, repo } = createTestEnv();
    const p92 = await service.configurePurity(admin, {
      code: "P_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });
    const pFine = await service.configurePurity(admin, {
      code: "FINE_100",
      displayLabel: "Fine (direct)",
      karatLabel: "24KT",
      touchPercent: "100.0000",
      isFineCategory: true,
    });

    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "20.000",
      idempotencyKey: "melt_ip_open",
    });

    const customer = await service.createCustomer(admin, {
      customerCode: "CUST_M3",
      name: "Soni Gems",
      phone: "9993334445",
    });
    const kar = await service.createKarigar(admin, {
      karigarCode: "KAR_M4",
      name: "Boro Bhai",
      capabilities: ["FILING", "SETTING"],
    });

    const { order } = await service.createOrder(admin, {
      bagNumber: "481",
      orderName: "bangle",
      customerId: customer.id,
      purityId: p92.id,
      selectedProcesses: ["FILING", "SETTING"],
    });

    // Filing 10.000g -> 9.000g -> transfers to SETTING custody (9.000g @ 92% = 8.280g fine)
    await service.postProcessEntry(admin, {
      orderId: order.id,
      processType: "FILING",
      karigarId: kar.id,
      grossInWeight: "10.000",
      grossOutWeight: "9.000",
      closeProcess: true,
      idempotencyKey: "melt_ip_fil",
    });

    // Client cancels & melts right from Setting custody into Direct Fine (8.280g)
    const res = await service.meltOrderToAdminStock(admin, {
      orderId: order.id,
      targetPurityId: pFine.id,
      idempotencyKey: "melt_ip_exec",
    });

    expect(res.sourcePhysicalWeight.toFixed(3)).toBe("9.000");
    expect(res.returnedPhysicalWeight.toFixed(3)).toBe("8.280");
    expect(res.meltLossFineWeight.toFixed(3)).toBe("0.000");

    const rec = await service.getDailyReconciliation(admin);
    expect(rec.totals.karigarCustodyFine).toBe("0.000");
    expect(rec.byPurity.find((r) => r.purityId === pFine.id)!.adminPhysicalWeight).toBe("8.280");
    expect(rec.totals.discrepancyFine).toBe("0.000");
    expect(rec.totals.isBalanced).toBe(true);

    const losses = await repo.runReadOnly((tx) =>
      tx.listProcessLossRecords(admin.organizationId, order.id)
    );
    expect(losses[0].eligibilityStatus).toBe("ELIGIBLE");
    expect(losses[0].rawMetalLossWeight.toFixed(3)).toBe("1.000");
  });

  it("4. Blocks over-crediting, already-cancelled bags, and already-billed bags", async () => {
    const { service, admin } = createTestEnv();
    const p92 = await service.configurePurity(admin, {
      code: "P_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });
    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "30.000",
      idempotencyKey: "melt_g_open",
    });
    const customer = await service.createCustomer(admin, {
      customerCode: "CUST_M4",
      name: "Guard Customer",
      phone: "9994445556",
    });
    const kar = await service.createKarigar(admin, {
      karigarCode: "KAR_M5",
      name: "Guard Karigar",
      capabilities: ["FILING"],
    });

    const { order: o1 } = await service.createOrder(admin, {
      bagNumber: "482",
      orderName: "ring1",
      customerId: customer.id,
      purityId: p92.id,
      selectedProcesses: ["FILING"],
    });
    await service.postProcessEntry(admin, {
      orderId: o1.id,
      processType: "FILING",
      karigarId: kar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.500",
      closeProcess: true,
      idempotencyKey: "melt_g_fil1",
    });
    await service.completeOrder(admin, { orderId: o1.id, idempotencyKey: "melt_g_comp1" });

    // Reject returned weight exceeding remaining 4.500g
    await expect(
      service.meltOrderToAdminStock(admin, {
        orderId: o1.id,
        targetPurityId: p92.id,
        returnedPhysicalWeight: "4.800",
        idempotencyKey: "melt_g_over",
      })
    ).rejects.toThrow(ValidationError);

    // Melt once validly
    await service.meltOrderToAdminStock(admin, {
      orderId: o1.id,
      targetPurityId: p92.id,
      idempotencyKey: "melt_g_ok",
    });

    // Reject double melt
    await expect(
      service.meltOrderToAdminStock(admin, {
        orderId: o1.id,
        targetPurityId: p92.id,
        idempotencyKey: "melt_g_twice",
      })
    ).rejects.toThrow(ConflictError);

    // Create, bill & deliver o2 -> must block melting
    const { order: o2 } = await service.createOrder(admin, {
      bagNumber: "483",
      orderName: "ring2",
      customerId: customer.id,
      purityId: p92.id,
      selectedProcesses: ["FILING"],
    });
    await service.postProcessEntry(admin, {
      orderId: o2.id,
      processType: "FILING",
      karigarId: kar.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.500",
      closeProcess: true,
      idempotencyKey: "melt_g_fil2",
    });
    await service.completeOrder(admin, { orderId: o2.id, idempotencyKey: "melt_g_comp2" });
    await service.postBillAndDeliver(admin, {
      customerId: customer.id,
      billDate: "2026-12-12",
      lines: [{ orderId: o2.id, billingBasis: "NET_METAL", makingPercentagePoints: "2" }],
      idempotencyKey: "melt_g_bill",
    });

    await expect(
      service.meltOrderToAdminStock(admin, {
        orderId: o2.id,
        targetPurityId: p92.id,
        idempotencyKey: "melt_g_billed",
      })
    ).rejects.toThrow(ConflictError);
  });
});
