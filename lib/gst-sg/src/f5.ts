import { getTaxCode } from "./tax-codes";
import type { F5Box, GstTaxCode, GstTreatment } from "./types";
import { taxCodeFromTreatment } from "./classify";

export interface F5Contribution {
  box1: number;
  box2: number;
  box3: number;
  box5: number;
  box6: number;
  box7: number;
  box9: number;
  box13: number;
  box14: number;
  box15: number;
  box16: number;
  box17: number;
}

export function emptyF5Contribution(): F5Contribution {
  return {
    box1: 0, box2: 0, box3: 0, box5: 0, box6: 0, box7: 0,
    box9: 0, box13: 0, box14: 0, box15: 0, box16: 0, box17: 0,
  };
}

/**
 * Map a classified line into F5 box amounts (SGD).
 * value = net excl GST; gst = GST amount in SGD.
 */
export function contributeToF5(opts: {
  taxCode?: GstTaxCode | string | null;
  gstTreatment?: GstTreatment | string | null;
  side: "supply" | "purchase";
  netSgd: number;
  gstSgd: number;
  claimable?: boolean;
}): F5Contribution {
  const out = emptyF5Contribution();
  if (opts.gstTreatment === "none") return out;
  const code = (opts.taxCode ||
    taxCodeFromTreatment(opts.gstTreatment, opts.side, {
      claimable: opts.claimable,
      gstAmount: opts.gstSgd,
    })) as GstTaxCode;

  const def = getTaxCode(code);
  if (!def) return out;

  const net = Number(opts.netSgd) || 0;
  const gst = Number(opts.gstSgd) || 0;

  // Purchases: only claimable / eligible codes feed Box 5 & 7
  if (opts.side === "purchase") {
    if (opts.claimable === false && (code === "TX7" || code === "IM" || code === "IGDS" || code === "RC" || code === "CA")) {
      return out;
    }
    if (code === "BL" || code === "NR" || code === "EP" || code === "OP") {
      return out;
    }
  }

  for (const b of def.f5.valueBoxes) applyValue(out, b, net, code);
  for (const b of def.f5.gstBoxes) applyGst(out, b, gst, code);
  return out;
}

function applyValue(out: F5Contribution, box: F5Box, net: number, code: GstTaxCode) {
  switch (box) {
    case 1: out.box1 += net; break;
    case 2: out.box2 += net; break;
    case 3: out.box3 += net; break;
    case 5: out.box5 += net; break;
    case 9: out.box9 += net; break;
    case 13: out.box13 += net; break;
    case 14: out.box14 += net; break;
    case 15: out.box15 += net; break;
    case 16: out.box16 += net; break;
    case 17: out.box17 += net; break;
    default: break;
  }
  // Reverse charge also doubles as supply + purchase values via code definition
  void code;
}

function applyGst(out: F5Contribution, box: F5Box, gst: number, _code: GstTaxCode) {
  switch (box) {
    case 6: out.box6 += gst; break;
    case 7: out.box7 += gst; break;
    default: break;
  }
}

export function sumF5(parts: F5Contribution[]): F5Contribution {
  return parts.reduce((acc, p) => {
    (Object.keys(acc) as (keyof F5Contribution)[]).forEach((k) => {
      acc[k] += p[k];
    });
    return acc;
  }, emptyF5Contribution());
}

export function finalizeF5Boxes(c: F5Contribution) {
  const box4 = c.box1 + c.box2 + c.box3;
  const box8 = c.box6 - c.box7;
  return {
    ...c,
    box4: round2(box4),
    box8: round2(box8),
    box1: round2(c.box1),
    box2: round2(c.box2),
    box3: round2(c.box3),
    box5: round2(c.box5),
    box6: round2(c.box6),
    box7: round2(c.box7),
    box9: round2(c.box9),
    box13: round2(c.box13),
    box14: round2(c.box14),
    box15: round2(c.box15),
    box16: round2(c.box16),
    box17: round2(c.box17),
  };
}

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
