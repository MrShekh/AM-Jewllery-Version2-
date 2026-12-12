import { describe, expect, it } from "vitest";
import { HELP_GUIDES, searchHelpGuides } from "../lib/help-guides";

describe("Smart Help Guide Knowledge Base", () => {
  it("contains complete English and Hinglish content for all 16 guides", () => {
    expect(HELP_GUIDES.length).toBe(16);
    for (const guide of HELP_GUIDES) {
      expect(guide.title.en.trim().length).toBeGreaterThan(5);
      expect(guide.title.hinglish.trim().length).toBeGreaterThan(5);
      expect(guide.summary.en.trim().length).toBeGreaterThan(10);
      expect(guide.summary.hinglish.trim().length).toBeGreaterThan(10);
      expect(guide.steps.en.length).toBeGreaterThanOrEqual(3);
      expect(guide.steps.hinglish.length).toBeGreaterThanOrEqual(3);
      expect(guide.importantNote.en.trim().length).toBeGreaterThan(10);
      expect(guide.importantNote.hinglish.trim().length).toBeGreaterThan(10);
      expect(guide.keywords.length).toBeGreaterThanOrEqual(5);
    }
  });

  it("ranks exact top guides for real English, Hinglish, and typo manager queries", () => {
    expect(searchHelpGuides("galaya", "ALL")[0]?.id).toBe("melt-to-stock");
    expect(searchHelpGuides("order cancel karke gala diya fine me", "ALL")[0]?.id).toBe(
      "melt-to-stock"
    );
    expect(searchHelpGuides("meena", "ALL")[0]?.id).toBe("meena-weight");
    expect(searchHelpGuides("patthar galat", "ALL")[0]?.id).toBe(
      "wrong-stone-reset"
    );
    expect(searchHelpGuides("dec 2026", "ALL")[0]?.id).toBe("save-move-sheets");
    expect(searchHelpGuides("direct fine", "ALL")[0]?.id).toBe("admin-stock-cards");
    expect(searchHelpGuides("iphone", "ALL")[0]?.id).toBe("customer-app-iphone");
  });

  it("filters cleanly by category", () => {
    const sheets = searchHelpGuides("", "SHEETS");
    expect(sheets.length).toBe(2);
    expect(sheets.every((g) => g.category === "SHEETS")).toBe(true);
  });
});
