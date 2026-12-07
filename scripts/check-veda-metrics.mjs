// node --import tsx --env-file=artifacts/api-server/.env scripts/check-veda-metrics.mjs
// Local transaction, synthetic TEMP tables only. No customer data sent to a model.
import assert from "node:assert/strict";
import pg from "pg";
import {companyDbContext} from "@workspace/db";
import router from "../artifacts/api-server/src/routes/dashboard.ts";
import {executeQueryMetric} from "../artifacts/api-server/src/lib/ai-agent-data-tools.ts";
import {answerCardQuestion,guardModelText,unavailable} from "../artifacts/api-server/src/lib/ai-agent-metric-answer.ts";
const adminAuth = {userId:1,companyId:1,isAdmin:true,role:"admin",modules:[],permissions:[]};
import {resolveMetricPeriodRange} from "../artifacts/api-server/src/services/metrics.ts";
import {currencyEcho,speakCurrency} from "../artifacts/po-app/src/lib/ai-agent-money.ts";

const url = new URL(process.env.DATABASE_URL);
assert(["localhost","127.0.0.1"].includes(url.hostname));
url.pathname="/bizone_madhuinfotech";
const pool = new pg.Pool({connectionString:url.href,max:1});
const handler = router.stack.find(layer=>layer.route?.path==="/dashboard/metrics").route.stack[0].handle;
const dec = {from:"2026-12-01",to:"2026-12-31"};
assert.deepEqual(resolveMetricPeriodRange("this_month",{},new Date("2026-11-30T16:01:00Z")),{...dec,label:"this month"});
assert.equal(guardModelText("Income is SGD 120,045.00"),unavailable);
assert.equal(guardModelText("Income is SGD 120,045.00",'{"value":787.5}'),unavailable);
assert.equal(guardModelText("Payroll total is SGD 15,020.00",'{"value":15020}'),"Payroll total is SGD 15,020.00");
assert.equal(guardModelText("There is no total salary metric for 2026","2026-12-04"),"There is no total salary metric for 2026");
assert.equal(guardModelText("There are 7 total payroll records"),"There are 7 total payroll records");
assert.equal(await answerCardQuestion("How many payrolls are there?",adminAuth),null);
const spoken = speakCurrency("SGD 120,045.00");
assert.equal(spoken,"one hundred twenty thousand forty-five Singapore dollars");
assert(currencyEcho("Singapore dollars.",spoken));
assert.equal(speakCurrency("SGD 787.50"),"seven hundred eighty-seven Singapore dollars and fifty cents");
const keys = {totalIncome:"total_income",totalExpenses:"total_expenses",netProfit:"profit_loss",
  receivables:"receivables_outstanding",payables:"payables_outstanding",cashBalance:"cash_balance"};
try {
  await pool.query("BEGIN");
  for (const table of ["companies","financial_years","invoices","income_records","expenses","vendor_invoices",
    "invoice_payments","credit_notes","journal_entries","journal_lines","accounts","customer_opening_balances","vendor_opening_balances"]) {
    await pool.query("CREATE TEMP TABLE "+table+" ON COMMIT DROP AS SELECT * FROM public."+table+" WITH NO DATA");
  }
  await pool.query(`
    INSERT INTO pg_temp.companies(id,country) VALUES(1,'SG'),(2,'IN');
    INSERT INTO pg_temp.financial_years(id,company_id,start_date,end_date,status)
      VALUES(1,1,'2026-01-01','2026-12-31','active'),(2,2,'2026-01-01','2026-12-31','active');
    INSERT INTO pg_temp.invoices(id,company_id,issue_date,status,total_amount,subtotal,is_deleted,created_at)
      VALUES(1,1,'2026-12-01','confirmed',787.50,787.50,0,'2026-11-01'),
      (2,1,'2026-12-07','draft',120045,120045,0,now()),(3,2,'2026-12-31','confirmed',43,40,0,now()),
      (4,1,'2026-12-02','confirmed',99,99,1,now()),(5,1,'2026-12-03','void',666,666,0,now()),
      (6,1,'2026-12-04','cancelled',300,300,0,now()),(7,1,'2025-12-31','confirmed',900,900,0,now());
    INSERT INTO pg_temp.income_records(company_id,income_date,status,amount,created_at)
      VALUES(1,'','confirmed',15,'2026-10-31T16:00:00Z'),(2,'2026-11-01','confirmed',90,now());
    INSERT INTO pg_temp.expenses(company_id,expense_date,status,amount) VALUES(1,'2026-11-02','confirmed',5);
    INSERT INTO pg_temp.invoice_payments(company_id,invoice_id,amount) VALUES(2,3,3);
    INSERT INTO pg_temp.vendor_invoices(company_id,pi_date,status,total_amount,paid_amount)
      VALUES(2,'2026-12-12','confirmed',11,4);
  `);
  await companyDbContext.run(pool,async()=>{
    for(const [companyId,range,expected] of [[1,dec,[787.5,0,787.5,787.5,0,0]],
      [2,dec,[40,11,29,40,7,0]],[1,{from:"2026-11-01",to:"2026-11-30"},[15,5,10,0,0,0]],
      [1,{from:"2026-12-02",to:dec.to},[0,0,0,0,0,0]]]) {
      const auth={userId:1,companyId,isAdmin:true,role:"admin",modules:[],permissions:[]};
      let cards;
      await handler({session:auth,query:range},{json(data){cards=data;},status(){throw Error("dashboard failed");}});
      assert.deepEqual(Object.keys(keys).map(k=>cards[k].value),expected);
      for(const [key,metric] of Object.entries(keys)){
        const tool=await executeQueryMetric(metric,"custom",{custom:range},companyId,auth);
        for(const field of ["value","from","to","currency","basis","definition","includedStatuses"])
          assert.deepEqual(tool[field],cards[key][field]);
      }
      const answer=await answerCardQuestion("What's the income here?",auth,range);
      assert(answer.includes((companyId===1?"SGD ":"INR ")+expected[0].toFixed(2)),answer);
      assert.equal(await answerCardQuestion("What is the total income this month?",auth,range),answer);
      assert.equal(await answerCardQuestion("What is the total income this month?",auth,{from:"2025-01-01",to:"2025-12-31"}),unavailable);
      if (companyId===1 && range===dec) {
        assert.equal(await answerCardQuestion("what is the total income of december month",auth,{from:"2026-11-01",to:"2026-11-30"}),answer);
        assert(String(await answerCardQuestion("What is the income for November 2026?",auth)).includes("SGD 15.00"));
      }
      await assert.rejects(executeQueryMetric("total_income","custom",{custom:range},companyId+1,auth));
      console.log("PASS",companyId,range,expected);
    }
  });
} finally {
  await pool.query("ROLLBACK");
  await pool.end();
}
