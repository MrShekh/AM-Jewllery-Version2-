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

  it("Scenario C — Bag #613: Filing + extra gold, Free Polish, Setting with wrong 0.703g AD in dec_2026, then move to Active Sheet & re-Setting with corrected AD weight", async () => {
    const { repo, service, admin } = createTestEnv();

    const p92 = await service.configurePurity(admin, {
      code: "22K_92",
      displayLabel: "22K (92%)",
      karatLabel: "22KT",
      touchPercent: "92.0000",
    });
    await service.postOpeningBalance(admin, {
      purityId: p92.id,
      physicalWeight: "30.000",
      businessDate: "2026-12-01",
      reason: "Opening 22K",
      idempotencyKey: "split_c_open",
    });

    const customer = await service.createCustomer(admin, { name: "CN Jewellers" });
    const hasan = await service.createKarigar(admin, {
      karigarCode: "HASAN",
      name: "Hasan",
      capabilities: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
    });
    const setter = await service.createKarigar(admin, {
      karigarCode: "JOSIM",
      name: "Josim",
      capabilities: ["SETTING"],
    });

    const created = await service.createOrder(admin, {
      bagNumber: "613",
      customerId: customer.id,
      purityId: p92.id,
      orderName: "gr rimg",
      orderDate: "2026-12-07",
      selectedProcesses: ["FILING", "FREE_POLISH", "SETTING", "FINAL_POLISH"],
    });

    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: "sheet_dec26" });
    });

    // 1. Filing IN 13.755g + extra 1.920g gold -> total 15.675g -> OUT 13.539g (2.136g loss in dec_26)
    await service.giveWorkToProcess(admin, {
      orderId: created.order.id,
      processType: "FILING",
      karigarId: hasan.id,
      grossInWeight: "13.755",
      businessDate: "2026-12-07",
      idempotencyKey: "split_c_f_give",
    });
    await service.addFilingGoldIssue(admin, {
      orderId: created.order.id,
      additionalWeight: "1.920",
      karigarId: hasan.id,
      businessDate: "2026-12-07",
      idempotencyKey: "split_c_f_add",
    });
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FILING",
      karigarId: hasan.id,
      grossInWeight: "15.675",
      grossOutWeight: "13.539",
      closeProcess: true,
      businessDate: "2026-12-08",
      idempotencyKey: "split_c_f_out",
    });

    // 2. Free Polish 13.539g -> OUT 13.445g (0.094g loss in dec_26)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FREE_POLISH",
      karigarId: hasan.id,
      grossInWeight: "13.539",
      grossOutWeight: "13.445",
      closeProcess: true,
      businessDate: "2026-12-09",
      idempotencyKey: "split_c_fp_out",
    });

    // 3. Setting Visit #1 in dec_26 with wrong AD 0.703g -> OUT 14.005g (13.302g metal + 0.703g AD -> 0.143g loss in dec_26)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "SETTING",
      karigarId: setter.id,
      grossInWeight: "13.445",
      grossOutWeight: "14.005",
      stoneComponents: [
        { componentType: "AD", direction: "ADDED", pieces: 10, weightGrams: "0.703" },
      ],
      closeProcess: true,
      nextProcessType: "FINAL_POLISH",
      businessDate: "2026-12-10",
      idempotencyKey: "split_c_set_1",
    });

    // Move Bag #613 to Active Sheet and reopen Setting for AD weight correction (13.302g metal + 0.703g stone -> FINAL_POLISH to SETTING)
    await repo.runInTransaction(async (tx) => {
      const ord = (await tx.getOrderById(admin.organizationId, created.order.id))!;
      await tx.updateOrder({ ...ord, registerSheetId: null });
      const procs = await tx.listOrderProcesses(admin.organizationId, ord.id);
      const fp = procs.find((p) => p.processType === "FINAL_POLISH")!;
      const st = procs.find((p) => p.processType === "SETTING")!;
      await tx.updateOrderProcess({
        ...fp,
        issuedMetalWeight: fp.issuedMetalWeight.sub("13.302"),
        custodyMetalWeight: fp.custodyMetalWeight.sub("13.302"),
        carriedStoneInWeight: fp.carriedStoneInWeight.sub("0.703"),
        carriedStoneOutWeight: fp.carriedStoneOutWeight.sub("0.703"),
        latestGrossInWeight: fp.latestGrossInWeight.sub("14.005"),
      });
      await tx.updateOrderProcess({
        ...st,
        status: "IN_PROGRESS",
        issuedMetalWeight: st.issuedMetalWeight.add("13.302"),
        custodyMetalWeight: st.custodyMetalWeight.add("13.302"),
        carriedStoneInWeight: st.carriedStoneInWeight.add("0.703"),
        latestGrossInWeight: st.latestGrossInWeight.add("14.005"),
        closedAt: null,
        closedById: null,
      });
    });

    // 4. Setting Visit #2 in Active Sheet: remove 0.703g old AD, add 0.850g correct AD -> OUT 14.100g (13.250g metal + 0.850g AD -> 0.052g loss)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "SETTING",
      karigarId: setter.id,
      grossInWeight: "14.005",
      grossOutWeight: "14.100",
      stoneComponents: [
        { componentType: "AD", direction: "REMOVED_LOST", pieces: 0, weightGrams: "0.703" },
        { componentType: "AD", direction: "ADDED", pieces: 12, weightGrams: "0.850" },
      ],
      closeProcess: true,
      nextProcessType: "FINAL_POLISH",
      businessDate: "2026-12-11",
      idempotencyKey: "split_c_set_2",
    });

    // Verify Setter (Josim) losses split cleanly: 0.143g (0.1316g fine) in dec_26, 0.052g (0.0478g fine) in ACTIVE
    const wsSetterDec = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: setter.id,
      sheetId: "sheet_dec26",
    });
    const setterSumDec = wsSetterDec.karigarSummaries.find(
      (k) => k.karigarId === setter.id
    )!;
    const hasanSumDec = wsSetterDec.karigarSummaries.find(
      (k) => k.karigarId === hasan.id
    )!;
    expect(wsSetterDec.eligibleLosses.length).toBe(1);
    expect(wsSetterDec.eligibleLosses[0].rawLossWeight).toBe("0.143");
    expect(setterSumDec.eligibleOriginalFine).toBe("0.1316");
    expect(hasanSumDec.eligibleOriginalFine).toBe("2.0516");

    const wsSetterActive = await service.getKarigarRecoveryWorkspace(admin, {
      karigarId: setter.id,
      sheetId: "ACTIVE",
    });
    const setterSumActive = wsSetterActive.karigarSummaries.find(
      (k) => k.karigarId === setter.id
    )!;
    expect(wsSetterActive.eligibleLosses.length).toBe(1);
    expect(wsSetterActive.eligibleLosses[0].rawLossWeight).toBe("0.052");
    expect(setterSumActive.eligibleOriginalFine).toBe("0.0478");

    // 5. Final Polish in Active Sheet: 14.100g gross (13.250g metal + 0.850g AD) -> OUT 14.000g (0.100g loss)
    await service.postProcessEntry(admin, {
      orderId: created.order.id,
      processType: "FINAL_POLISH",
      karigarId: hasan.id,
      grossInWeight: "14.100",
      grossOutWeight: "14.000",
      closeProcess: true,
      businessDate: "2026-12-11",
      idempotencyKey: "split_c_fp_final",
    });

    // Verify Complete Order & Admin Stock (30 - 15.675 = 14.325g; finished net metal = 13.150g; stone = 0.850g)
    const completed = await service.completeOrder(admin, {
      orderId: created.order.id,
      businessDate: "2026-12-11",
      idempotencyKey: "split_c_complete",
    });
    expect(completed.order.finishedStoneWeight?.toFixed(3)).toBe("0.850");
    expect(completed.order.finishedNetMetalWeight?.toFixed(3)).toBe("13.150");
    const dash = await service.getDashboardSummary(admin);
    const pool92 = dash.groupA_adminStock.byPurity.find((p) => p.purityId === p92.id);
    expect(pool92?.physicalWeight).toBe("14.325");
  });
});
