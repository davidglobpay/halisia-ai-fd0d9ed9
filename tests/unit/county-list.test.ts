import { describe, expect, it } from "vitest";
import list from "@/data/kenya-county-list.json";
import borders from "@/data/kenya-counties.json";
import { countyByName, countyForPoint } from "@/lib/location-validation";

describe("light county list", () => {
  it("matches the border file it was taken from", () => {
    expect(list).toEqual(borders.features.map((f) => f.properties));
    expect(list).toHaveLength(47);
  });

  it("still finds counties by name and by point", () => {
    expect(countyByName("Nairobi City County")?.code).toBe(47);
    expect(countyForPoint(-1.2864, 36.8172)?.code).toBe(47);
  });
});
