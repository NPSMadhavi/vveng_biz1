import { Router, type IRouter } from "express";
import { db, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  classifyTransaction,
  listTaxCodes,
  GST_CATEGORY_OPTIONS,
  GST_TREATMENTS,
  type ClassifyTransactionInput,
} from "@workspace/gst-sg";
import { isSingaporeCountry } from "../lib/singapore";

const router: IRouter = Router();

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) { res.status(401).json({ error: "Not authenticated" }); return false; }
  return true;
}

function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) { res.status(400).json({ error: "No company selected" }); return false; }
  return true;
}

async function requireSingapore(req: any, res: any): Promise<boolean> {
  const companyId = req.session.companyId;
  if (!companyId) { res.status(400).json({ error: "No company selected" }); return false; }
  const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
  if (!company || !isSingaporeCountry(company.country)) {
    res.status(403).json({ error: "GST classification is only available for Singapore companies." });
    return false;
  }
  return true;
}

/** Catalogue of IRAS-aligned tax codes + category options for UI. */
router.get("/gst/tax-codes", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const side = req.query.side === "purchase" || req.query.side === "supply"
    ? req.query.side
    : undefined;

  res.json({
    treatments: GST_TREATMENTS,
    categories: GST_CATEGORY_OPTIONS,
    taxCodes: listTaxCodes(side),
  });
});

/** Recommend GST classification from transaction facts. */
router.post("/gst/classify", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  if (!requireCompany(req, res)) return;
  if (!(await requireSingapore(req, res))) return;

  const body = (req.body || {}) as ClassifyTransactionInput;
  if (body.side !== "supply" && body.side !== "purchase") {
    res.status(400).json({ error: "side must be 'supply' or 'purchase'" });
    return;
  }

  const result = classifyTransaction(body);
  res.json(result);
});

export default router;
