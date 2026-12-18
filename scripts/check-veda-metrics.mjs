// node --import tsx --env-file=artifacts/api-server/.env scripts/check-veda-metrics.mjs
// Local transaction, synthetic TEMP tables only. No customer data sent to a model.
import assert from "node:assert/strict";
import pg from "pg";
import {companyDbContext} from "@workspace/db";
import router from "../artifacts/api-server/src/routes/dashboard.ts";
import {executeQueryMetric} from "../artifacts/api-server/src/lib/ai-agent-data-tools.ts";
import {guardModelText,unavailable} from "../artifacts/api-server/src/lib/ai-agent-metric-answer.ts";
import {quickRead,verifiedQuickAnswer} from "../artifacts/api-server/src/lib/ai-agent-quick-read.ts";
import {resolveMetricPeriodRange} from "../artifacts/api-server/src/services/metrics.ts";
import {currencyEcho,speakCurrency} from "../artifacts/po-app/src/lib/ai-agent-money.ts";

const url = new URL(process.env.DATABASE_URL);
assert(["localhost","127.0.0.1"].includes(url.hostname));
const directory = new pg.Client({connectionString:url.href});
await directory.connect();
try {
  const {rows} = await directory.query("SELECT database_name FROM companies WHERE database_name IS NOT NULL AND coalesce(is_deleted,0)=0 ORDER BY id LIMIT 1");
  if (rows[0]?.database_name) url.pathname="/"+encodeURIComponent(rows[0].database_name);
} finally { await directory.end(); }
const pool = new pg.Pool({connectionString:url.href,max:1});
const handler = router.stack.find(layer=>layer.route?.path==="/dashboard/metrics").route.stack[0].handle;
const dec = {from:"2026-12-01",to:"2026-12-31"};
assert.deepEqual(resolveMetricPeriodRange("this_month",{},new Date("2026-11-30T16:01:00Z")),{...dec,label:"this month"});
assert.equal(guardModelText("Income is SGD 120,045.00"),unavailable);
assert.equal(guardModelText("Income is SGD 120,045.00",'{"value":787.5}'),unavailable);
assert.equal(guardModelText("Payroll total is SGD 15,020.00",'{"value":15020}'),"Payroll total is SGD 15,020.00");
assert.equal(guardModelText("There is no total salary metric for 2026","2026-12-04"),"There is no total salary metric for 2026");
assert.equal(guardModelText("There are 7 total payroll records"),"There are 7 total payroll records");
const read = text => quickRead(text,[],{}, {currentPath:"/dashboard",editing:false,pending:false});
assert.equal(read("How many payrolls are there?"),null);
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
    INSERT INTO pg_temp.invoices(id,company_id,issue_date,status,total_amount,is_deleted,created_at)
      VALUES(1,1,'2026-12-01','confirmed',787.50,0,'2026-11-01'),
      (2,1,'2026-12-07','draft',120045,0,now()),(3,2,'2026-12-31','confirmed',43,0,now()),
      (4,1,'2026-12-02','confirmed',99,1,now()),(5,1,'2026-12-03','void',666,0,now()),
      (6,1,'2026-12-04','cancelled',300,0,now()),(7,1,'2025-12-31','confirmed',900,0,now());
    INSERT INTO pg_temp.income_records(company_id,income_date,status,amount,created_at)
      VALUES(1,'','confirmed',15,'2026-10-31T16:00:00Z'),(2,'2026-11-01','confirmed',90,now());
    INSERT INTO pg_temp.accounts(id,company_id,code,name,type) VALUES(1,1,'1000','Cash','asset'), (2,1,'4000','Sales Revenue','revenue');
    INSERT INTO pg_temp.journal_entries(id,company_id,entry_date,status,ref_type) VALUES(1,1,'2026-12-01','posted','income_record');
    INSERT INTO pg_temp.journal_lines(id,journal_entry_id,account_id,debit,credit) VALUES(1,1,1,3000,0),(2,1,2,0,3000);
    INSERT INTO pg_temp.income_records(company_id,income_date,status,amount)
      VALUES(1,'2026-12-01','draft',6),(1,'2026-12-01','void',99),(1,'2026-12-01','confirmed',3000),
        (1,'2026-11-02','draft',15);
    INSERT INTO pg_temp.expenses(company_id,expense_date,status,amount) VALUES(1,'2026-11-02','draft',5);
    INSERT INTO pg_temp.invoice_payments(company_id,invoice_id,amount) VALUES(2,3,3);
    INSERT INTO pg_temp.vendor_invoices(company_id,pi_date,status,total_amount,paid_amount)
      VALUES(2,'2026-12-12','confirmed',11,4);
  `);
  await companyDbContext.run(pool,async()=>{
    for(const [companyId,range,expected] of [[1,dec,[3006,0,3006,787.5,0,3000]],
      [2,dec,[43,11,32,40,7,0]],[1,{from:"2026-11-01",to:"2026-11-30"},[15,5,10,0,0,0]],
      [1,{from:"2026-12-02",to:dec.to},[0,0,0,0,0,3000]]]) {
      const auth={userId:1,companyId,isAdmin:true,role:"admin",modules:[],permissions:[]};
      let cards;
      await handler({session:auth,query:range},{json(data){cards=data;},status(){throw Error("dashboard failed");}});
      assert.deepEqual(Object.keys(keys).map(k=>cards[k].value),expected);
      for(const [key,metric] of Object.entries(keys)){
        const tool=await executeQueryMetric(metric,"custom",{custom:range},companyId,auth);
        for(const field of ["value","from","to","currency","basis","definition","includedStatuses"])
          assert.deepEqual(tool[field],cards[key][field]);
      }
      await assert.rejects(executeQueryMetric("total_income","custom",{custom:{from:"2025-01-01",to:"2025-12-31"}},companyId,auth));
      if (companyId===1 && range===dec) {
        const denied = await executeQueryMetric("total_income","custom",{custom:range},companyId,
          {...auth,isAdmin:false,role:"external",modules:[]});
        assert.equal(denied.denied,true);
        assert.equal(denied.value,undefined);
        const question=read("What is the total income this financial year?");
        const figure=await executeQueryMetric(question.args.metric,question.args.period,{},companyId,auth);
        assert.match(verifiedQuickAnswer(question,figure),/SGD\s*3,021\.00/);
      }
      await assert.rejects(executeQueryMetric("total_income","custom",{custom:range},companyId+1,auth));
      console.log("PASS",companyId,range,expected);
    }
  });
} finally {
  await pool.query("ROLLBACK");
  await pool.end();
}
