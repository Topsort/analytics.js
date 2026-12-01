const SENT_KEY = "ts-o";
const MAX_SENT = 50;

/** Maps the landing `utm_source` to the key Topsort expects inside `dspMetadata`. */
const DSP_METADATA_KEYS = new Map([["openai", "oppref"]]);

export interface OffsiteLanding {
  /** `<utm_source>-<click_id>`, so a reload or retry of the same ad click reuses the event id. */
  id: string;
  externalCampaignId: string;
  dspMetadata: Record<string, string>;
}

/**
 * Reads an offsite ad landing from a query string. A landing needs a known `utm_source`, the DSP
 * click reference in `click_id` and the Topsort campaign id in `externalCampaignId`.
 */
export function parseOffsiteLanding(search: string): OffsiteLanding | undefined {
  try {
    const params = new URLSearchParams(search);
    const source = params.get("utm_source") || "";
    const clickId = params.get("click_id");
    const externalCampaignId = params.get("externalCampaignId");
    const key = DSP_METADATA_KEYS.get(source);
    if (!key || !clickId || !externalCampaignId) {
      return undefined;
    }
    return { id: `${source}-${clickId}`, externalCampaignId, dspMetadata: { [key]: clickId } };
  } catch {
    return undefined;
  }
}

let memorySent: string[] = [];

function readSent(): string[] {
  try {
    const sent = JSON.parse(window.localStorage.getItem(SENT_KEY) || "[]");
    return Array.isArray(sent) ? sent : [];
  } catch {
    return memorySent;
  }
}

/**
 * Records that the landing with this id was queued. Returns false when an earlier page load
 * already queued it, so reloads, back and forward navigation and new tabs do not send it again.
 */
export function claimLanding(id: string): boolean {
  const sent = readSent();
  if (sent.indexOf(id) !== -1) {
    return false;
  }
  memorySent = sent.concat(id).slice(-MAX_SENT);
  try {
    window.localStorage.setItem(SENT_KEY, JSON.stringify(memorySent));
  } catch {}
  return true;
}
