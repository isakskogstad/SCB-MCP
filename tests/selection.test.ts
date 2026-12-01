import { describe, expect, it } from "vitest";
import {
  orderedCodes,
  resolveSelection,
  resolveVariable,
} from "../src/scb/selection.js";
import { codelistFixture, metadataFixture } from "./fixtures.js";

const metadata = metadataFixture();
const asObject = (items: { variableCode: string; valueCodes: string[] }[]) =>
  Object.fromEntries(items.map((item) => [item.variableCode, item.valueCodes]));

describe("orderedCodes", () => {
  it("follows the index, not JavaScript key order", () => {
    expect(Object.keys({ "0180": 0, "1441": 1 })).toEqual(["1441", "0180"]); // the trap
    expect(orderedCodes({ "0180": 0, "1441": 1 })).toEqual(["0180", "1441"]);
  });
});

describe("resolveVariable", () => {
  it.each([
    ["Region", "Region"],
    ["region", "Region"],
    ["kön", "Kon"],
    ["Kon", "Kon"],
    ["år", "Tid"],
    ["year", "Tid"],
    ["tabellinnehåll", "ContentsCode"],
    ["contents", "ContentsCode"],
    ["kommun", "Region"],
  ])("resolves %s to %s", (name, expected) => {
    expect(resolveVariable(metadata, name)).toBe(expected);
  });

  it("returns undefined for unknown names", () => {
    expect(resolveVariable(metadata, "Inkomst")).toBeUndefined();
  });
});

describe("resolveSelection", () => {
  it("fills in defaults when nothing is selected", () => {
    const result = resolveSelection(metadata, undefined);
    expect(result.errors).toEqual([]);
    // Optional variables are left out; time gets the latest period.
    expect(asObject(result.items)).toEqual({
      ContentsCode: ["*"],
      Tid: ["TOP(1)"],
    });
    expect(result.cells).toBe(1);
    expect(result.selectedCodes.Tid).toEqual(["2025"]);
  });

  it("accepts a partial selection", () => {
    const result = resolveSelection(metadata, {
      Region: ["1441"],
      Tid: ["2024"],
    });
    expect(result.errors).toEqual([]);
    expect(asObject(result.items)).toEqual({
      Region: ["1441"],
      ContentsCode: ["*"],
      Tid: ["2024"],
    });
  });

  it("counts cells for expressions", () => {
    const result = resolveSelection(metadata, {
      Region: ["*"],
      Kon: ["1", "2"],
      Tid: ["FROM(2023)"],
    });
    expect(result.errors).toEqual([]);
    expect(result.cells).toBe(5 * 2 * 1 * 3);
  });

  it("resolves TOP from the latest period for time and from the start otherwise", () => {
    const result = resolveSelection(metadata, {
      Region: ["TOP(2)"],
      Tid: ["top(2)"],
    });
    expect(result.selectedCodes.Region).toEqual(["00", "01"]);
    expect(result.selectedCodes.Tid).toEqual(["2024", "2025"]);
  });

  it("handles TOP with offset, BOTTOM, RANGE and TO", () => {
    expect(
      resolveSelection(metadata, { Tid: ["TOP(2,1)"] }).selectedCodes.Tid,
    ).toEqual(["2023", "2024"]);
    expect(
      resolveSelection(metadata, { Tid: ["BOTTOM(2)"] }).selectedCodes.Tid,
    ).toEqual(["2021", "2022"]);
    expect(
      resolveSelection(metadata, { Tid: ["RANGE(2022,2024)"] }).selectedCodes
        .Tid,
    ).toEqual(["2022", "2023", "2024"]);
    expect(
      resolveSelection(metadata, { Tid: ["TO(2022)"] }).selectedCodes.Tid,
    ).toEqual(["2021", "2022"]);
  });

  it("supports wildcards", () => {
    const result = resolveSelection(metadata, { Region: ["14*"] });
    expect(result.selectedCodes.Region).toEqual(["14", "1441"]);
    expect(result.items[0]).toEqual({
      variableCode: "Region",
      valueCodes: ["14*"],
    });
  });

  it("translates variable names and value labels, and says so", () => {
    const result = resolveSelection(metadata, {
      kommun: ["Lerum"],
      kön: "kvinnor",
      år: ["2024"],
    });
    expect(result.errors).toEqual([]);
    expect(asObject(result.items)).toEqual({
      Region: ["1441"],
      Kon: ["2"],
      ContentsCode: ["*"],
      Tid: ["2024"],
    });
    expect(result.notes).toContain(
      '"Lerum" was interpreted as Region code "1441"',
    );
  });

  it("reports unknown variables and values with suggestions", () => {
    const result = resolveSelection(metadata, {
      Foo: ["x"],
      Region: ["9999", "stockholm"],
      Tid: ["RANGE(1900,2024)"],
    });
    expect(result.errors).toEqual([
      'Variable "Foo" does not exist in this table',
      'Value "9999" does not exist for variable "Region"',
      'Value "1900" does not exist for variable "Tid"',
    ]);
    expect(result.suggestions[0]).toContain(
      "Available variables: Region (region)",
    );
    expect(result.items).toEqual([]);
  });

  it("suggests similar values", () => {
    const result = resolveSelection(metadata, { Region: ["Stockh"] });
    expect(result.suggestions[0]).toContain('"01" (Stockholms län)');
    expect(result.suggestions[0]).toContain('"0180" (Stockholm)');
  });

  it("validates against a code list when one is given", () => {
    const codelists = { Region: codelistFixture };
    const all = resolveSelection(metadata, {}, codelists);
    expect(all.items[0]).toEqual({
      variableCode: "Region",
      valueCodes: ["*"],
      codelist: "vs_RegionLän99EjAggr",
    });
    expect(all.cells).toBe(2);

    const bad = resolveSelection(metadata, { Region: ["1441"] }, codelists);
    expect(bad.errors).toEqual([
      'Value "1441" does not exist for variable "Region"',
    ]);
  });

  it("rejects code lists that do not belong to the variable", () => {
    const result = resolveSelection(metadata, {}, { Kon: codelistFixture });
    expect(result.errors[0]).toContain('is not available for variable "Kon"');
  });
});
