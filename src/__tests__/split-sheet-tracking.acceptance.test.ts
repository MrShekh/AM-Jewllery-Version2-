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

describe("Per-Visit / Per-Loss Split Sheet Tracking Across Folders (Zero Double Counting)", () => {
  it("Scenario A — Filing & Free Polish in dec_2026, move bag to Active Sheet, Setting in Active Sheet", async () => {
    const { repo, service, admin } = createTestEnv();

    const p92 = await service.configurePurity(admin, {
      code: "22K_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });
    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "10.000",
      businessDate: "2026-12-01",
      reason: "Opening 22K",
      idempotencyKey: "split_a_open",
    });

    const customer = await service.createCustomer(admin, { name: "CN Jewellers" });
    const hasan = await service.createKarigar(admin, {
      karigarCode: "HASAN",
      name: "Hasan",
      capabilities: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
    });

    const created = await service.createOrder(admin, {
      bagNumber: "301",
      customerId: customer.id,
      purityId: p92.id,
      orderName: "Split Sheet Ring",
      orderDate: "2026-12-05",
      selectedProcesses: ["FILING", "FREE_POLISH", "SETTING"],
    });

    // Simulate bag created in Dec 2026 sheet
    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: "sheet_dec26" });
    });

    // 1. Filing in sheet_dec26: 5.000g -> 4.000g = 1.000g loss
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FILING",
      karigarId: hasan.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.000",
      closeProcess: true,
      businessDate: "2026-12-06",
      idempotencyKey: "split_a_filing",
    });

    // 2. Free Polish in sheet_dec26: 4.000g -> 3.900g = 0.100g loss
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FREE_POLISH",
      karigarId: hasan.id,
      grossInWeight: "4.000",
      grossOutWeight: "3.900",
      closeProcess: true,
      businessDate: "2026-12-07",
      idempotencyKey: "split_a_fp",
    });

    // Move unfinished bag to Active Sheet (registerSheetId = null) for next month's Setting
    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: null });
    });

    // 3. Setting in Active Sheet: 3.900g (+0.500g AD) -> 4.300g gross (3.800g gold) = 0.100g loss
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "SETTING",
      karigarId: hasan.id,
      grossInWeight: "3.900",
      grossOutWeight: "4.300",
      stoneComponents: [
        { componentType: "AD", direction: "ADDED", pieces: 5, weightGrams: "0.500" },
      ],
      closeProcess: true,
      businessDate: "2027-01-02",
      idempotencyKey: "split_a_setting",
    });

    // Verify Dec 2026 workspace has ONLY Filing + Free Polish = 1.100g raw loss (1.0120g fine)
    const wsDec = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "sheet_dec26",
    });
    expect(wsDec.eligibleLosses.length).toBe(2);
    expect(wsDec.karigarSummaries[0].eligibleOriginalFine).toBe("1.0120");
    expect(wsDec.karigarSummaries[0].outstandingFine).toBe("1.0120");

    // Verify Active Sheet workspace has ONLY Setting = 0.100g raw loss (0.0920g fine)
    const wsActive = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "ACTIVE",
    });
    expect(wsActive.eligibleLosses.length).toBe(1);
    expect(wsActive.eligibleLosses[0].processType).toBe("SETTING");
    expect(wsActive.karigarSummaries[0].eligibleOriginalFine).toBe("0.0920");
    expect(wsActive.karigarSummaries[0].outstandingFine).toBe("0.0920");

    // Verify ALL Sheets workspace = exact sum (1.200g raw / 1.1040g fine), ZERO double counting
    const wsAll = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "ALL",
    });
    expect(wsAll.eligibleLosses.length).toBe(3);
    expect(wsAll.karigarSummaries[0].eligibleOriginalFine).toBe("1.1040");

    // Complete bag and verify net metal & admin stock
    const completed = await service.completeOrder(admin, {
      orderId: created.order.id,
      businessDate: "2027-01-03",
      idempotencyKey: "split_a_complete",
    });
    expect(completed.order.finishedNetMetalWeight?.toFixed(3)).toBe("3.800");
    const dash = await service.getDashboardSummary(admin);
    const pool92 = dash.groupA_adminStock.byPurity.find((p) => p.purityId === p92.id);
    expect(pool92?.physicalWeight).toBe("5.000");
  });

  it("Scenario B — Half-completed Filing recovered in dec_2026, moved to Active Sheet for 2nd Filing + Repairing, zero double recovery", async () => {
    const { repo, service, admin } = createTestEnv();

    const p92 = await service.configurePurity(admin, {
      code: "22K_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });
    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "10.000",
      businessDate: "2026-12-01",
      reason: "Opening 22K",
      idempotencyKey: "split_b_open",
    });

    const customer = await service.createCustomer(admin, { name: "Rutt Showroom" });
    const hasan = await service.createKarigar(admin, {
      karigarCode: "HASAN",
      name: "Hasan",
      capabilities: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
    });

    const created = await service.createOrder(admin, {
      bagNumber: "302",
      customerId: customer.id,
      purityId: p92.id,
      orderName: "Split Filing Bag",
      orderDate: "2026-12-05",
      selectedProcesses: ["FILING", "FREE_POLISH"],
    });

    // Place bag in Dec 2026 folder
    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: "sheet_dec26" });
    });

    // 1. First Filing visit in dec_2026: 5.000g IN -> 4.000g OUT = 1.000g loss (0.9200g fine)
    // Close Filing for December checkpoint (or leave Free Polish remaining)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FILING",
      karigarId: hasan.id,
      grossInWeight: "5.000",
      grossOutWeight: "4.000",
      closeProcess: true,
      businessDate: "2026-12-10",
      idempotencyKey: "split_b_filing_1",
    });

    // Recover 1.000g (0.9200g fine) from Hasan in dec_2026
    const wsDecBefore = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "sheet_dec26",
    });
    expect(wsDecBefore.touchGroups[0].outstandingFine).toBe("0.9200");

    await service.postRecoverySettlement(admin, {
      karigarId: hasan.id,
      scopeType: "SINGLE_TOUCH",
      scopeTouchPercent: "92.00",
      businessDate: "2026-12-12",
      makingDeductionInput: "0",
      lines: [{ purityId: p92.id, grossWeight: "1.000", touchPercent: "92" }],
      snapshotClaimIds: wsDecBefore.touchGroups[0].claimIds,
      snapshotExpectedOutstandingFine: wsDecBefore.touchGroups[0].outstandingFine,
      idempotencyKey: "split_b_recover_dec",
    });

    // Move same bag back to Active Sheet for January work (reopen/repair Filing -> Free Polish)
    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: null });
    });

    // 2. Continue in Active Sheet: 2nd stage / Free Polish 4.000g -> 3.500g = 0.500g loss (0.4600g fine)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FREE_POLISH",
      karigarId: hasan.id,
      grossInWeight: "4.000",
      grossOutWeight: "3.500",
      closeProcess: true,
      businessDate: "2027-01-04",
      idempotencyKey: "split_b_fp_jan",
    });

    // Check Dec 2026: 0.9200g loss, 0.9200g recovered, 0.0000g pending!
    const wsDecAfter = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "sheet_dec26",
    });
    expect(wsDecAfter.karigarSummaries[0].eligibleOriginalFine).toBe("0.9200");
    expect(wsDecAfter.karigarSummaries[0].recoveredFine).toBe("0.9200");
    expect(wsDecAfter.karigarSummaries[0].outstandingFine).toBe("0.0000");

    // Check Active Sheet: 0.4600g loss, 0.0000g recovered, 0.4600g pending! (Cannot re-recover Dec's 0.9200g)
    const wsActiveAfter = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "ACTIVE",
    });
    expect(wsActiveAfter.karigarSummaries[0].eligibleOriginalFine).toBe("0.4600");
    expect(wsActiveAfter.karigarSummaries[0].recoveredFine).toBe("0.0000");
    expect(wsActiveAfter.karigarSummaries[0].outstandingFine).toBe("0.4600");

    // Check ALL Sheets: 1.3800g total loss (1.500g raw), 0.9200g recovered (1.000g raw), 0.4600g pending (0.500g raw)
    const wsAllAfter = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: hasan.id,
      sheetId: "ALL",
    });
    expect(wsAllAfter.karigarSummaries[0].eligibleOriginalFine).toBe("1.3800");
    expect(wsAllAfter.karigarSummaries[0].recoveredFine).toBe("0.9200");
    expect(wsAllAfter.karigarSummaries[0].outstandingFine).toBe("0.4600");

    // Complete Bag #302 -> Finished Gold = 3.500g, Admin Stock = 10 - 5 + 1 = 6.000g!
    const completed = await service.completeOrder(admin, {
      orderId: created.order.id,
      businessDate: "2027-01-05",
      idempotencyKey: "split_b_complete",
    });
    expect(completed.order.finishedNetMetalWeight?.toFixed(3)).toBe("3.500");
    const dash = await service.getDashboardSummary(admin);
    const pool92 = dash.groupA_adminStock.byPurity.find((p) => p.purityId === p92.id);
    expect(pool92?.physicalWeight).toBe("6.000");
  });
});
