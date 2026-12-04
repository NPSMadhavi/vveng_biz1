import { Router } from "express";
import { db, masterDb, pool, settingsTable, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { isSmtpConfigured } from "../lib/smtp.js";
import { loginPasswordMatches } from "../lib/login-password.js";

const router = Router();

/** One-shot schema heal — prevents /api/settings 500 when drizzle columns are missing on tenant DBs. */
let settingsSchemaReady: Promise<void> | null = null;

async function ensureSettingsSchema(): Promise<void> {
  if (!settingsSchemaReady) {
    settingsSchemaReady = (async () => {
      const stmts = [
        `CREATE TABLE IF NOT EXISTS settings (
          id serial PRIMARY KEY,
          company_id integer,
          gst_rate numeric(5,2) NOT NULL DEFAULT 9
        )`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS company_id integer`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS gst_rate numeric(5,2) NOT NULL DEFAULT 9`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_host text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_port text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_user text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_pass text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_from text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS po_prefix text DEFAULT 'PO'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS po_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS po_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pq_prefix text DEFAULT 'PQ'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pq_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pq_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS inv_prefix text DEFAULT 'INV'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS inv_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS inv_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS qt_prefix text DEFAULT 'QT'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS qt_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS qt_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS do_prefix text DEFAULT 'DO'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS do_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS do_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS so_prefix text DEFAULT 'SO'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS so_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS so_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS grn_prefix text DEFAULT 'GRN'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS grn_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS grn_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS cn_prefix text DEFAULT 'CN'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS cn_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS cn_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dn_prefix text DEFAULT 'DN'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dn_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dn_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pi_prefix text DEFAULT 'PI'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pi_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pi_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_prefix text DEFAULT 'VPI'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pv_prefix text DEFAULT 'PV'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pv_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS pv_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS si_prefix text DEFAULT 'STK'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS si_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS si_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS igr_prefix text DEFAULT 'IGR'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS igr_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS igr_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS gin_prefix text DEFAULT 'GIN'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS gin_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS gin_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS st_prefix text DEFAULT 'ST'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS st_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS st_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS sa_prefix text DEFAULT 'SA'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS sa_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS sa_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS fa_prefix text DEFAULT 'FA'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS fa_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS fa_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS bc_prefix text DEFAULT 'BC'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS bc_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS bc_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_prefix text DEFAULT 'DEP'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_prefix text DEFAULT 'TS'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS emp_prefix text DEFAULT 'EMP'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS emp_counter integer NOT NULL DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS emp_suffix text DEFAULT ''`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS demob_letter_template text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS demob_letter_name text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS work_contract_template text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS work_contract_name text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS allow_negative_stock boolean NOT NULL DEFAULT false`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS auto_deduct_on_do boolean NOT NULL DEFAULT false`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS low_stock_warning numeric(15,3) DEFAULT 0`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_uom text DEFAULT 'pcs'`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS bank_details text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS quotation_terms text`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_verifier_id integer`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_approver_id integer`,
        `ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_paid_by_id integer`,
      ];
      for (const stmt of stmts) {
        try {
          await pool.query(stmt);
        } catch {
          // ignore — column may already exist under race
        }
      }
    })();
  }
  await settingsSchemaReady;
}

function gstLabelForCountry(country: string | null | undefined): string {
  if (!country) return "GST";
  const c = country.toLowerCase();
  if (c === "india") return "GST (India)";
  if (c === "singapore") return "GST (Singapore)";
  return `GST (${country})`;
}

function defaultGstForCountry(country: string | null | undefined): string {
  if (!country) return "9";
  return country.toLowerCase() === "india" ? "18" : "9";
}

async function ensureSettings(companyId: number) {
  await ensureSettingsSchema();
  const cid = Number(companyId);
  const existing = await db.select().from(settingsTable).where(eq(settingsTable.companyId, cid)).limit(1);
  if (existing.length > 0) return existing[0];

  const [company] = await masterDb.select().from(companiesTable).where(eq(companiesTable.id, cid)).limit(1);
  const defaultGst = defaultGstForCountry(company?.country);

  try {
    const [created] = await db.insert(settingsTable).values({
      companyId: cid,
      gstRate: defaultGst,
      poPrefix: "PO",  poCounter: 0,  poSuffix: "",
      pqPrefix: "PQ",  pqCounter: 0,  pqSuffix: "",
      invPrefix: "INV", invCounter: 0, invSuffix: "",
      qtPrefix: "QT",  qtCounter: 0,  qtSuffix: "",
      soPrefix: "SO",  soCounter: 0,  soSuffix: "",
      doPrefix: "DO",  doCounter: 0,  doSuffix: "",
      grnPrefix: "GRN", grnCounter: 0, grnSuffix: "",
      cnPrefix: "CN",  cnCounter: 0,  cnSuffix: "",
      dnPrefix: "DN",  dnCounter: 0,  dnSuffix: "",
      piPrefix: "PI",  piCounter: 0,  piSuffix: "",
      vpiPrefix: "VPI", vpiCounter: 0, vpiSuffix: "",
      pvPrefix: "PV",  pvCounter: 0,  pvSuffix: "",
      siPrefix: "STK", siCounter: 0,  siSuffix: "",
      igrPrefix: "IGR", igrCounter: 0, igrSuffix: "",
      ginPrefix: "GIN", ginCounter: 0, ginSuffix: "",
      stPrefix: "ST",  stCounter: 0,  stSuffix: "",
      saPrefix: "SA",  saCounter: 0,  saSuffix: "",
      faPrefix: "FA",  faCounter: 0,  faSuffix: "",
      bcPrefix: "BC",  bcCounter: 0,  bcSuffix: "",
      depPrefix: "DEP", depCounter: 0, depSuffix: "",
      tsPrefix: "TS", tsCounter: 0, tsSuffix: "",
    }).returning();
    return created;
  } catch (err) {
    // Minimal insert if some optional columns are still missing on older tenant schemas.
    console.error("[settings] full insert failed, retrying minimal:", err instanceof Error ? err.message : err);
    const [created] = await db.insert(settingsTable).values({
      companyId: cid,
      gstRate: defaultGst,
    }).returning();
    return created;
  }
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : fallback;
}

function formatSettings(s: typeof settingsTable.$inferSelect, country?: string | null) {
  return {
    id: s.id,
    companyId: s.companyId,
    gstRate: num(s.gstRate, 9),
    taxLabel: gstLabelForCountry(country),
    smtpHost: s.smtpHost || "",
    smtpPort: s.smtpPort || "587",
    smtpUser: s.smtpUser || "",
    smtpFrom: s.smtpFrom || "",
    smtpConfigured: isSmtpConfigured({
      smtpHost: s.smtpHost,
      smtpPort: s.smtpPort,
      smtpUser: s.smtpUser,
      smtpPass: s.smtpPass,
      smtpFrom: s.smtpFrom,
    }),
    poPrefix: s.poPrefix ?? "PO",
    poCounter: s.poCounter ?? 0,
    poSuffix: s.poSuffix ?? "",
    pqPrefix: s.pqPrefix ?? "PQ",
    pqCounter: s.pqCounter ?? 0,
    pqSuffix: s.pqSuffix ?? "",
    invPrefix: s.invPrefix ?? "INV",
    invCounter: s.invCounter ?? 0,
    invSuffix: s.invSuffix ?? "",
    qtPrefix: s.qtPrefix ?? "QT",
    qtCounter: s.qtCounter ?? 0,
    qtSuffix: s.qtSuffix ?? "",
    soPrefix: s.soPrefix ?? "SO",
    soCounter: s.soCounter ?? 0,
    soSuffix: s.soSuffix ?? "",
    doPrefix: s.doPrefix ?? "DO",
    doCounter: s.doCounter ?? 0,
    doSuffix: s.doSuffix ?? "",
    grnPrefix: s.grnPrefix ?? "GRN",
    grnCounter: s.grnCounter ?? 0,
    grnSuffix: s.grnSuffix ?? "",
    cnPrefix: s.cnPrefix ?? "CN",
    cnCounter: s.cnCounter ?? 0,
    cnSuffix: s.cnSuffix ?? "",
    dnPrefix: s.dnPrefix ?? "DN",
    dnCounter: s.dnCounter ?? 0,
    dnSuffix: s.dnSuffix ?? "",
    piPrefix: s.piPrefix ?? "PI",
    piCounter: s.piCounter ?? 0,
    piSuffix: s.piSuffix ?? "",
    vpiPrefix: s.vpiPrefix ?? "VPI",
    vpiCounter: s.vpiCounter ?? 0,
    vpiSuffix: s.vpiSuffix ?? "",
    pvPrefix: s.pvPrefix ?? "PV",
    pvCounter: s.pvCounter ?? 0,
    pvSuffix: s.pvSuffix ?? "",
    siPrefix: s.siPrefix ?? "STK",
    siCounter: s.siCounter ?? 0,
    siSuffix: s.siSuffix ?? "",
    igrPrefix: s.igrPrefix ?? "IGR",
    igrCounter: s.igrCounter ?? 0,
    igrSuffix: s.igrSuffix ?? "",
    ginPrefix: s.ginPrefix ?? "GIN",
    ginCounter: s.ginCounter ?? 0,
    ginSuffix: s.ginSuffix ?? "",
    stPrefix: s.stPrefix ?? "ST",
    stCounter: s.stCounter ?? 0,
    stSuffix: s.stSuffix ?? "",
    saPrefix: s.saPrefix ?? "SA",
    saCounter: s.saCounter ?? 0,
    saSuffix: s.saSuffix ?? "",
    faPrefix: s.faPrefix ?? "FA",
    faCounter: s.faCounter ?? 0,
    faSuffix: s.faSuffix ?? "",
    bcPrefix: s.bcPrefix ?? "BC",
    bcCounter: s.bcCounter ?? 0,
    bcSuffix: s.bcSuffix ?? "",
    depPrefix: s.depPrefix ?? "DEP",
    depCounter: s.depCounter ?? 0,
    depSuffix: s.depSuffix ?? "",
    tsPrefix: s.tsPrefix ?? "TS",
    tsCounter: s.tsCounter ?? 0,
    tsSuffix: s.tsSuffix ?? "",
    empPrefix: s.empPrefix ?? "EMP",
    empCounter: s.empCounter ?? 0,
    empSuffix: s.empSuffix ?? "",
    demobLetterTemplate: (s as any).demobLetterTemplate ?? "",
    demobLetterName: (s as any).demobLetterName ?? "",
    workContractTemplate: (s as any).workContractTemplate ?? "",
    workContractName: (s as any).workContractName ?? "",
    allowNegativeStock: s.allowNegativeStock ?? false,
    autoDeductOnDo: s.autoDeductOnDo ?? false,
    lowStockWarning: num(s.lowStockWarning, 0),
    defaultUom: s.defaultUom ?? "pcs",
    bankDetails: s.bankDetails ?? "",
    termsAndConditions: s.termsAndConditions ?? "",
    quotationTerms: s.quotationTerms ?? "",
    // Voucher workflow defaults
    defaultVerifierId: s.defaultVerifierId ?? null,
    defaultApproverId: s.defaultApproverId ?? null,
    defaultPaidById: s.defaultPaidById ?? null,
  };
}

router.get("/", async (req, res) => {
  try {
    const companyId = Number((req.session as any).companyId);
    if (!companyId || Number.isNaN(companyId)) {
      return res.status(400).json({ error: "No company selected" });
    }
    const settings = await ensureSettings(companyId);
    if (!settings) {
      return res.status(500).json({ error: "Failed to create settings for company" });
    }
    const [company] = await masterDb.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    return res.json(formatSettings(settings, company?.country));
  } catch (err) {
    req.log?.error?.({ err }, "GET /api/settings failed");
    console.error("[settings] GET failed:", err);
    const message = err instanceof Error ? err.message : "Failed to get settings";
    return res.status(500).json({ error: "Failed to get settings", detail: message });
  }
});

router.put("/", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
  const companyId = (req.session as any).companyId;
  if (!companyId) return res.status(400).json({ error: "No company selected" });

  const {
    gstRate, smtpHost, smtpPort, smtpUser, smtpPass, smtpFrom,
    poPrefix, poCounter, poSuffix,
    pqPrefix, pqCounter, pqSuffix,
    invPrefix, invCounter, invSuffix,
    qtPrefix, qtCounter, qtSuffix,
    doPrefix, doCounter, doSuffix,
    grnPrefix, grnCounter, grnSuffix,
    cnPrefix, cnCounter, cnSuffix,
    dnPrefix, dnCounter, dnSuffix,
    piPrefix, piCounter, piSuffix,
    vpiPrefix, vpiCounter, vpiSuffix,
    pvPrefix, pvCounter, pvSuffix,
    siPrefix, siCounter, siSuffix,
    igrPrefix, igrCounter, igrSuffix,
    ginPrefix, ginCounter, ginSuffix,
    stPrefix, stCounter, stSuffix,
    saPrefix, saCounter, saSuffix,
    faPrefix, faCounter, faSuffix,
    bcPrefix, bcCounter, bcSuffix,
    depPrefix, depCounter, depSuffix,
    tsPrefix, tsCounter, tsSuffix,
    empPrefix, empCounter, empSuffix,
    demobLetterTemplate, demobLetterName,
    workContractTemplate, workContractName,
    allowNegativeStock, autoDeductOnDo, lowStockWarning, defaultUom,
    bankDetails, termsAndConditions, quotationTerms,
    defaultVerifierId, defaultApproverId, defaultPaidById,
  } = req.body;

  const updateData: Record<string, any> = {};
  if (gstRate !== undefined) {
    if (typeof gstRate !== "number" || gstRate < 0 || gstRate > 100)
      return res.status(400).json({ error: "Invalid GST rate" });
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!password) return res.status(400).json({ error: "Password is required to update GST" });
    const passwordOk = await loginPasswordMatches(req.session.userId, password);
    if (!passwordOk) return res.status(401).json({ error: "Incorrect password" });
    updateData.gstRate = gstRate.toString();
  }
  if (smtpHost !== undefined) updateData.smtpHost = smtpHost;
  if (smtpPort !== undefined) updateData.smtpPort = smtpPort;
  if (smtpUser !== undefined) updateData.smtpUser = smtpUser;
  if (smtpPass !== undefined && smtpPass !== "") updateData.smtpPass = smtpPass;
  if (smtpFrom !== undefined) updateData.smtpFrom = smtpFrom;
  if (poPrefix !== undefined) updateData.poPrefix = poPrefix;
  if (poCounter !== undefined) updateData.poCounter = Number(poCounter);
  if (poSuffix !== undefined) updateData.poSuffix = poSuffix;
  if (pqPrefix !== undefined) updateData.pqPrefix = pqPrefix;
  if (pqCounter !== undefined) updateData.pqCounter = Number(pqCounter);
  if (pqSuffix !== undefined) updateData.pqSuffix = pqSuffix;
  if (invPrefix !== undefined) updateData.invPrefix = invPrefix;
  if (invCounter !== undefined) updateData.invCounter = Number(invCounter);
  if (invSuffix !== undefined) updateData.invSuffix = invSuffix;
  if (qtPrefix !== undefined) updateData.qtPrefix = qtPrefix;
  if (qtCounter !== undefined) updateData.qtCounter = Number(qtCounter);
  if (qtSuffix !== undefined) updateData.qtSuffix = qtSuffix;
  if (doPrefix !== undefined) updateData.doPrefix = doPrefix;
  if (doCounter !== undefined) updateData.doCounter = Number(doCounter);
  if (doSuffix !== undefined) updateData.doSuffix = doSuffix;
  if (grnPrefix !== undefined) updateData.grnPrefix = grnPrefix;
  if (grnCounter !== undefined) updateData.grnCounter = Number(grnCounter);
  if (grnSuffix !== undefined) updateData.grnSuffix = grnSuffix;
  if (cnPrefix !== undefined) updateData.cnPrefix = cnPrefix;
  if (cnCounter !== undefined) updateData.cnCounter = Number(cnCounter);
  if (cnSuffix !== undefined) updateData.cnSuffix = cnSuffix;
  if (dnPrefix !== undefined) updateData.dnPrefix = dnPrefix;
  if (dnCounter !== undefined) updateData.dnCounter = Number(dnCounter);
  if (dnSuffix !== undefined) updateData.dnSuffix = dnSuffix;
  if (piPrefix !== undefined) updateData.piPrefix = piPrefix;
  if (piCounter !== undefined) updateData.piCounter = Number(piCounter);
  if (piSuffix !== undefined) updateData.piSuffix = piSuffix;
  if (vpiPrefix !== undefined) updateData.vpiPrefix = vpiPrefix;
  if (vpiCounter !== undefined) updateData.vpiCounter = Number(vpiCounter);
  if (vpiSuffix !== undefined) updateData.vpiSuffix = vpiSuffix;
  if (pvPrefix !== undefined) updateData.pvPrefix = pvPrefix;
  if (pvCounter !== undefined) updateData.pvCounter = Number(pvCounter);
  if (pvSuffix !== undefined) updateData.pvSuffix = pvSuffix;
  if (siPrefix !== undefined) updateData.siPrefix = siPrefix;
  if (siCounter !== undefined) updateData.siCounter = Number(siCounter);
  if (siSuffix !== undefined) updateData.siSuffix = siSuffix;
  if (igrPrefix !== undefined) updateData.igrPrefix = igrPrefix;
  if (igrCounter !== undefined) updateData.igrCounter = Number(igrCounter);
  if (igrSuffix !== undefined) updateData.igrSuffix = igrSuffix;
  if (ginPrefix !== undefined) updateData.ginPrefix = ginPrefix;
  if (ginCounter !== undefined) updateData.ginCounter = Number(ginCounter);
  if (ginSuffix !== undefined) updateData.ginSuffix = ginSuffix;
  if (stPrefix !== undefined) updateData.stPrefix = stPrefix;
  if (stCounter !== undefined) updateData.stCounter = Number(stCounter);
  if (stSuffix !== undefined) updateData.stSuffix = stSuffix;
  if (saPrefix !== undefined) updateData.saPrefix = saPrefix;
  if (saCounter !== undefined) updateData.saCounter = Number(saCounter);
  if (saSuffix !== undefined) updateData.saSuffix = saSuffix;
  if (faPrefix !== undefined) updateData.faPrefix = faPrefix;
  if (faCounter !== undefined) updateData.faCounter = Number(faCounter);
  if (faSuffix !== undefined) updateData.faSuffix = faSuffix;
  if (bcPrefix !== undefined) updateData.bcPrefix = bcPrefix;
  if (bcCounter !== undefined) updateData.bcCounter = Number(bcCounter);
  if (bcSuffix !== undefined) updateData.bcSuffix = bcSuffix;
  if (depPrefix !== undefined) updateData.depPrefix = depPrefix;
  if (depCounter !== undefined) updateData.depCounter = Number(depCounter);
  if (depSuffix !== undefined) updateData.depSuffix = depSuffix;
  if (tsPrefix !== undefined) updateData.tsPrefix = tsPrefix;
  if (tsCounter !== undefined) updateData.tsCounter = Number(tsCounter);
  if (tsSuffix !== undefined) updateData.tsSuffix = tsSuffix;
  if (empPrefix !== undefined) updateData.empPrefix = empPrefix;
  if (empCounter !== undefined) updateData.empCounter = Number(empCounter);
  if (empSuffix !== undefined) updateData.empSuffix = empSuffix;
  if (demobLetterTemplate !== undefined) updateData.demobLetterTemplate = demobLetterTemplate;
  if (demobLetterName !== undefined) updateData.demobLetterName = demobLetterName;
  if (workContractTemplate !== undefined) updateData.workContractTemplate = workContractTemplate;
  if (workContractName !== undefined) updateData.workContractName = workContractName;
  if (allowNegativeStock !== undefined) updateData.allowNegativeStock = Boolean(allowNegativeStock);
  if (autoDeductOnDo !== undefined) updateData.autoDeductOnDo = Boolean(autoDeductOnDo);
  if (lowStockWarning !== undefined) updateData.lowStockWarning = String(lowStockWarning);
  if (defaultUom !== undefined) updateData.defaultUom = defaultUom;
  if (bankDetails !== undefined) updateData.bankDetails = bankDetails;
  if (termsAndConditions !== undefined) updateData.termsAndConditions = termsAndConditions;
  if (quotationTerms !== undefined) updateData.quotationTerms = quotationTerms;
  // Voucher workflow
  if (defaultVerifierId !== undefined) updateData.defaultVerifierId = defaultVerifierId ? Number(defaultVerifierId) : null;
  if (defaultApproverId !== undefined) updateData.defaultApproverId = defaultApproverId ? Number(defaultApproverId) : null;
  if (defaultPaidById !== undefined) updateData.defaultPaidById = defaultPaidById ? Number(defaultPaidById) : null;

  if (Object.keys(updateData).length === 0) {
    return res.status(400).json({ error: "No fields to update" });
  }

  try {
    const settings = await ensureSettings(companyId);
    const [company] = await masterDb.select().from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
    const [updated] = await db.update(settingsTable).set(updateData).where(eq(settingsTable.id, settings.id)).returning();
    return res.json(formatSettings(updated, company?.country));
  } catch (err) {
    console.error("[settings] PUT failed:", err);
    const message = err instanceof Error ? err.message : "Failed to update settings";
    return res.status(500).json({ error: "Failed to update settings", detail: message });
  }
});

export default router;
