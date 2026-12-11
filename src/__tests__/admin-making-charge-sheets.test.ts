import { describe, expect, it } from "vitest";
import { allocateBillMakingAcrossSheets } from "../lib/admin-making-charge";

describe("allocateBillMakingAcrossSheets", () => {
  const savedSheetsAsc = [
    { id: "sheet_dec", closedDateYmd: "2026-12-10" },
    { id: "sheet_jan", closedDateYmd: "2027-01-10" },
  ];

  it("allocates 100% to the bag's current sheet without double counting split-sheet processes", () => {
    const orderSheetMap = new Map([
      ["ord_247", "ACTIVE"], // Moved from Dec 2026 to Active Sheet before billing
      ["ord_101", "sheet_dec"],
    ]);

    const resActive = allocateBillMakingAcrossSheets({
      billAmount: 3.25,
      billDate: "2026-12-11",
      lines: [{ orderId: "ord_247", makingChargeFine: 3.25, fineGold: 12.0 }],
      orderSheetMap,
      savedSheetsAsc,
    });
    expect(resActive.get("ACTIVE")).toBeCloseTo(3.25, 3);
    expect(resActive.get("sheet_dec") ?? 0).toBe(0);

    const resDec = allocateBillMakingAcrossSheets({
      billAmount: 1.8,
      billDate: "2026-12-09",
      lines: [{ orderId: "ord_101", makingChargeFine: 1.8, fineGold: 8.5 }],
      orderSheetMap,
      savedSheetsAsc,
    });
    expect(resDec.get("sheet_dec")).toBeCloseTo(1.8, 3);
    expect(resDec.get("ACTIVE") ?? 0).toBe(0);
  });

  it("splits a mixed-sheet bill proportionally so the sum equals the exact bill total", () => {
    const orderSheetMap = new Map([
      ["ord_a", "sheet_dec"],
      ["ord_b", "ACTIVE"],
    ]);

    const alloc = allocateBillMakingAcrossSheets({
      billAmount: 4.0,
      billDate: "2026-12-11",
      lines: [
        { orderId: "ord_a", makingChargeFine: 1.0, fineGold: 5.0 },
        { orderId: "ord_b", makingChargeFine: 3.0, fineGold: 15.0 },
      ],
      orderSheetMap,
      savedSheetsAsc,
    });

    expect(alloc.get("sheet_dec")).toBeCloseTo(1.0, 3);
    expect(alloc.get("ACTIVE")).toBeCloseTo(3.0, 3);
    const total = Array.from(alloc.values()).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(4.0, 3);
  });

  it("handles rounding remainders cleanly without losing or adding 1mg", () => {
    const orderSheetMap = new Map([
      ["o1", "sheet_dec"],
      ["o2", "sheet_jan"],
      ["o3", "ACTIVE"],
    ]);

    const alloc = allocateBillMakingAcrossSheets({
      billAmount: 1.0,
      billDate: "2027-01-12",
      lines: [
        { orderId: "o1", makingChargeFine: 1, fineGold: 5 },
        { orderId: "o2", makingChargeFine: 1, fineGold: 5 },
        { orderId: "o3", makingChargeFine: 1, fineGold: 5 },
      ],
      orderSheetMap,
      savedSheetsAsc,
    });

    const totalMg = Math.round(
      Array.from(alloc.values()).reduce((s, v) => s + v, 0) * 1000
    );
    expect(totalMg).toBe(1000);
  });

  it("assigns direct/manual bills with no order lines strictly once based on sheet close dates", () => {
    const orderSheetMap = new Map<string, string>();

    const oldBill = allocateBillMakingAcrossSheets({
      billAmount: 2.5,
      billDate: "2026-12-08",
      lines: [{ orderId: null, makingChargeFine: 0, fineGold: 10 }],
      orderSheetMap,
      savedSheetsAsc,
    });
    expect(oldBill.get("sheet_dec")).toBe(2.5);
    expect(oldBill.size).toBe(1);

    const newBill = allocateBillMakingAcrossSheets({
      billAmount: 2.5,
      billDate: "2027-01-15",
      lines: [{ orderId: null, makingChargeFine: 0, fineGold: 10 }],
      orderSheetMap,
      savedSheetsAsc,
    });
    expect(newBill.get("ACTIVE")).toBe(2.5);
    expect(newBill.size).toBe(1);
  });
});
