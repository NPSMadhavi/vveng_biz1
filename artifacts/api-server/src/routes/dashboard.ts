import { Router, type IRouter } from "express";
import { getCashBalance, getNetProfit, getOutstandingPayables, getOutstandingReceivables,
  getTotalExpenses, getTotalIncome, metricScope, type Scope } from "../services/metrics.js";

const router: IRouter = Router();

export async function dashboardMetrics(s: Scope) {
  const income = getTotalIncome(s);
  const expenses = getTotalExpenses(s);
  const [totalIncome,totalExpenses,netProfit,receivables,payables,cashBalance] = await Promise.all([
    income, expenses, getNetProfit(s,income,expenses), getOutstandingReceivables(s),
    getOutstandingPayables(s), getCashBalance(s),
  ]);
  return {companyId:s.companyId,currency:s.currency,from:s.from,to:s.to,
    totalIncome,totalExpenses,netProfit,receivables,payables,cashBalance};
}

router.get("/dashboard/metrics", async (req,res) => {
  const {companyId,userId,isAdmin,userRole} = req.session;
  if (!userId || !companyId) { res.sendStatus(401); return; }
  try {
    const {from,to} = req.query;
    const scope = await metricScope(companyId, from || to ? "custom" : "this_month",
      {from:String(from || ""),to:String(to || "")});
    res.json(await dashboardMetrics({...scope,viewer:{userId,isAdmin:!!isAdmin,role:userRole || "user"}}));
  } catch {
    res.status(422).json({error:"I couldn't fetch that right now"});
  }
});
export default router;
