import "./no-network";
import { describe, expect, test } from "bun:test";
import { extractId } from "../src/commands/detail";
import { parseJobDetail } from "../src/helpers";
import { fixture } from "./helpers";

describe("parseJobDetail", () => {
  test("reads the labelled fields from a saved posting page", async () => {
    const d = parseJobDetail(await fixture("detail.html"), "294233");

    expect(d.isActive).toBe(true);
    expect(d.id).toBe("294233");
    expect(d.title).toBe("Technician QC/Quality Controller (QC)");
    expect(d.company).toBe("GLOBAL PLATINUM INDUSTRY CO. LTD");
    expect(d.date).toBe("26 Nov, 2026");
    expect(d.deadline).toBe("12 Dec, 2026");
    expect(d.source).toBe("BDJobsToday.com Online Job Posting");
    expect(d.url).toBe("https://bdjobstoday.com/job_details.php?id=294233");
  });

  test("keeps the circular's own requirement text as the description", async () => {
    const d = parseJobDetail(await fixture("detail.html"), "294233");
    expect(d.description).not.toBeNull();
    expect(d.description).toContain("Photograph");
    expect(d.description).not.toContain("Organization Information");
    expect(d.description).not.toContain("PrintView");
  });

  test("marks an empty page inactive instead of inventing fields", () => {
    const d = parseJobDetail("", "1");
    expect(d.isActive).toBe(false);
    expect(d.title).toBe("");
    expect(d.description).toBeNull();
    expect(d.deadline).toBeNull();
  });

  test("marks a page without a Position label inactive", () => {
    const d = parseJobDetail("<html><body><h1>404</h1></body></html>", "9");
    expect(d.isActive).toBe(false);
  });

  test("marks a missing id inactive when the next label stands in for the title", () => {
    const html = "<div>Position :</div><div>&nbsp;</div><div>No. of Vacancies:</div><div>Published On:</div><div>Source:</div>";
    const d = parseJobDetail(html, "1");
    expect(d.isActive).toBe(false);
    expect(d.title).toBe("");
  });
});

describe("extractId", () => {
  test("accepts a bare id", () => {
    expect(extractId("294233")).toBe("294233");
  });

  test("accepts an absolute URL", () => {
    expect(extractId("https://bdjobstoday.com/job_details.php?id=294233")).toBe("294233");
  });

  test("accepts the relative link a result row carries", () => {
    expect(extractId("../job_details.php?id=294233")).toBe("294233");
  });

  test("accepts a bare id query parameter", () => {
    expect(extractId("https://bdjobstoday.com/x?foo=1&id=77")).toBe("77");
  });

  test("rejects input with no id", () => {
    expect(extractId("https://bdjobstoday.com/search.php?q=java")).toBeNull();
    expect(extractId("not-a-job")).toBeNull();
  });
});
