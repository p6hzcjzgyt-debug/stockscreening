import { POST } from "@/app/api/research/route";

describe("POST /api/research", () => {
  it("returns 400 for an invalid ticker", async () => {
    const response = await POST(
      new Request("http://localhost/api/research", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ticker: "AMD!",
          prompt: "Invalid ticker test",
          portfolioSize: 25000,
          riskProfile: "Aggressive",
          strategyPhase: "Short-Term Tactical",
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        "Ticker must be 1-10 characters and contain only letters, numbers, dots, or hyphens.",
    });
  });
});
