import { describe, expect, it } from "vitest";
import { REGION_STATS, searchRegions } from "../src/regions.js";
import { toRecords } from "../src/scb/jsonstat.js";
import { formatJson } from "../src/tools/helpers.js";
import { dataFixture } from "./fixtures.js";

describe("toRecords", () => {
  it("attributes values to the right region (regression: values were swapped between regions)", () => {
    const { records } = toRecords(dataFixture(), 100);
    expect(records).toEqual([
      { Region: "0180", Region_label: "Stockholm", Tid: "2024", value: 40.4 },
      { Region: "0180", Region_label: "Stockholm", Tid: "2025", value: 40.7 },
      { Region: "1441", Region_label: "Lerum", Tid: "2024", value: 40.8 },
      {
        Region: "1441",
        Region_label: "Lerum",
        Tid: "2025",
        value: null,
        status: "..",
      },
    ]);
  });

  it("reports single-valued variables once and describes all variables", () => {
    const { fixed, variables } = toRecords(dataFixture(), 100);
    expect(fixed).toEqual({
      ContentsCode: { code: "BE0101G9", label: "Medelålder" },
    });
    expect(variables.map((v) => [v.code, v.role, v.value_count])).toEqual([
      ["Region", "geo", 2],
      ["ContentsCode", "metric", 1],
      ["Tid", "time", 2],
    ]);
    expect(variables[1].units).toEqual({ BE0101G9: "medelvärde" });
  });

  it("truncates to maxRows and says so", () => {
    const result = toRecords(dataFixture(), 3);
    expect(result.records).toHaveLength(3);
    expect(result.total_rows).toBe(4);
    expect(result.truncated).toBe(true);
  });

  it("handles a dataset without values", () => {
    const dataset = dataFixture();
    dataset.value = null;
    expect(toRecords(dataset, 10).records).toEqual([]);
  });
});

describe("formatJson", () => {
  it("produces valid JSON with one record per line", () => {
    const data = {
      title: "x",
      records: [
        { a: 1, b: "two" },
        { a: 2, b: 'three "quoted"' },
      ],
      notes: [],
    };
    const text = formatJson(data);
    expect(JSON.parse(text)).toEqual(data);
    expect(text).toContain('\n    {"a":1,"b":"two"},\n');
  });
});

describe("searchRegions", () => {
  it("knows all counties and municipalities", () => {
    expect(REGION_STATS).toEqual({
      total: 312,
      counties: 21,
      municipalities: 290,
    });
  });

  it("is accent-insensitive", () => {
    expect(searchRegions("Goteborg")[0]).toMatchObject({
      code: "1480",
      name: "Göteborg",
    });
    expect(searchRegions("malmo")[0].code).toBe("1280");
    expect(searchRegions("Älvsbyn")[0].code).toBe("2560");
  });

  it("returns both municipality and county for an ambiguous name, municipality first", () => {
    expect(searchRegions("Stockholm").map((r) => r.code)).toEqual([
      "0180",
      "01",
    ]);
    expect(
      searchRegions("Örebro")
        .map((r) => r.code)
        .slice(0, 2),
    ).toEqual(["1880", "18"]);
  });

  it('finds counties with or without "län"', () => {
    expect(searchRegions("Skåne")[0].code).toBe("12");
    expect(searchRegions("Västra Götalands län")[0].code).toBe("14");
    expect(searchRegions("Dalarna")[0].code).toBe("20");
  });

  it("looks up codes and common English names", () => {
    expect(searchRegions("1441")[0].name).toBe("Lerum");
    expect(searchRegions("00")[0].type).toBe("country");
    expect(searchRegions("Gothenburg")[0].code).toBe("1480");
    expect(searchRegions("Sweden")[0].code).toBe("00");
  });

  it('strips "kommun" and matches prefixes', () => {
    expect(searchRegions("Lerums kommun")[0].code).toBe("1441");
    expect(searchRegions("kung").map((r) => r.name)).toEqual(
      expect.arrayContaining(["Kungälv", "Kungsbacka"]),
    );
  });

  it("returns nothing for blank or unknown queries", () => {
    expect(searchRegions("  ")).toEqual([]);
    expect(searchRegions("Atlantis")).toEqual([]);
  });
});
