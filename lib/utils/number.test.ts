import { formatCurrency } from "@/lib/utils/number";

describe("formatCurrency", () => {
  it("shows a live-data warning when the value is null", () => {
    expect(formatCurrency(null)).toBe("Live data unavailable");
  });
});
