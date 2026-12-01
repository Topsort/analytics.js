import { beforeEach, describe, expect, test } from "vitest";
import { claimLanding, parseOffsiteLanding } from "./offsite";

const OPENAI_QUERY =
  "?utm_source=openai&utm_medium=paid&utm_campaign=c1&utm_content=a1&click_id=opp-123&externalCampaignId=ts-campaign-1";

describe("parseOffsiteLanding", () => {
  test("reads an OpenAI landing", () => {
    expect(parseOffsiteLanding(OPENAI_QUERY)).toEqual({
      id: "openai-opp-123",
      externalCampaignId: "ts-campaign-1",
      dspMetadata: { oppref: "opp-123" },
    });
  });

  test.each([
    ["no click_id", "?utm_source=openai&externalCampaignId=ts-campaign-1"],
    ["no externalCampaignId", "?utm_source=openai&click_id=opp-123"],
    ["empty click_id", "?utm_source=openai&click_id=&externalCampaignId=ts-campaign-1"],
    ["unknown source", "?utm_source=newsletter&click_id=opp-123&externalCampaignId=ts-campaign-1"],
    ["prototype key", "?utm_source=constructor&click_id=opp-123&externalCampaignId=ts-campaign-1"],
    ["no query", ""],
  ])("ignores a URL with %s", (_name, search) => {
    expect(parseOffsiteLanding(search)).toBeUndefined();
  });
});

describe("claimLanding", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("claims a landing only once", () => {
    expect(claimLanding("openai-1")).toBe(true);
    expect(claimLanding("openai-1")).toBe(false);
    expect(claimLanding("openai-2")).toBe(true);
  });

  test("keeps only the most recent landings", () => {
    for (let i = 0; i < 51; i++) {
      claimLanding(`openai-${i}`);
    }
    expect(JSON.parse(localStorage.getItem("ts-o") || "[]")).toHaveLength(50);
    expect(claimLanding("openai-0")).toBe(true);
  });

  test("starts over when the stored list is corrupt", () => {
    localStorage.setItem("ts-o", "{");
    expect(claimLanding("openai-1")).toBe(true);
  });
});
