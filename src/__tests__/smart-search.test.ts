import { describe, expect, it } from "vitest";
import {
  indianPhonetic,
  indianPhoneticSkeleton,
  smartFilterAndRank,
} from "../lib/smart-search";

describe("smartFilterAndRank", () => {
  const customers = [
    { id: "1", name: "Aakash Jewellers", code: "CUST-001", phone: "9800000001" },
    { id: "2", name: "Subham Jewellery", code: "CUST-042", phone: "9811111111" },
    { id: "3", name: "Poresh Bhai BD", code: "CUST-019", phone: "9822222222" },
    { id: "4", name: "Mahakali Jewellers", code: "CUST-082", phone: "9737912547" },
    { id: "5", name: "Ramesh Soni", code: "CUST-055", phone: "9833333333" },
  ];

  const searchCustomers = (q: string) =>
    smartFilterAndRank(customers, q, (c) => [
      { text: c.name, weight: 1.4 },
      { text: c.code, weight: 1.1 },
      { text: c.phone, weight: 1.0 },
    ]);

  it("matches progressive single-letter to full-name queries like Google/Flipkart", () => {
    // "s" matches Subham and Soni (word start) but NOT Aakash (contains "s" in middle)
    const sRes = searchCustomers("s").map((c) => c.name);
    expect(sRes).toContain("Subham Jewellery");
    expect(sRes).toContain("Ramesh Soni");
    expect(sRes).not.toContain("Aakash Jewellers");

    expect(searchCustomers("su")[0].name).toBe("Subham Jewellery");
    expect(searchCustomers("suv")[0].name).toBe("Subham Jewellery");
    expect(searchCustomers("suvam")[0].name).toBe("Subham Jewellery");
    expect(searchCustomers("shubham")[0].name).toBe("Subham Jewellery");
  });

  it("handles Indian spelling variations & typos across words", () => {
    expect(indianPhonetic("subham")).toBe(indianPhonetic("suvam"));
    expect(indianPhonetic("shubham")).toBe(indianPhonetic("suvam"));
    expect(indianPhoneticSkeleton("poresh")).toBe(indianPhoneticSkeleton("paresh"));

    expect(searchCustomers("paresh")[0].name).toBe("Poresh Bhai BD");
    expect(searchCustomers("jwelry").map((c) => c.name)).toContain("Subham Jewellery");
    expect(searchCustomers("jwellers").map((c) => c.name)).toContain("Aakash Jewellers");
    expect(searchCustomers("mahakli")[0].name).toBe("Mahakali Jewellers");
  });

  it("supports multi-word out-of-order queries and bag # matching", () => {
    const orders = [
      { bagNumber: "247", orderName: "Gold Ring", customerName: "Subham Jewellery", purity: "22K (92%)" },
      { bagNumber: "613", orderName: "Bangle Set", customerName: "Poresh Bhai BD", purity: "18K (75%)" },
      { bagNumber: "1247", orderName: "Chain", customerName: "Mahakali Jewellers", purity: "22K (92%)" },
    ];

    const searchOrders = (q: string) =>
      smartFilterAndRank(orders, q, (o) => [
        { text: o.bagNumber, weight: 1.5 },
        { text: o.customerName, weight: 1.3 },
        { text: o.orderName, weight: 1.2 },
        { text: o.purity, weight: 0.9 },
      ]);

    expect(searchOrders("247")[0].bagNumber).toBe("247");
    expect(searchOrders("#247")[0].bagNumber).toBe("247");
    expect(searchOrders("bag #247")[0].bagNumber).toBe("247");
    expect(searchOrders("suvam ring 22k")[0].bagNumber).toBe("247");
    expect(searchOrders("paresh bangl")[0].bagNumber).toBe("613");
  });
});
