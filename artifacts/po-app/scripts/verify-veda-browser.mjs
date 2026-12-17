// Run from artifacts/po-app. No requests are forwarded to the ERP or external services.
import { createServer } from "vite";
import puppeteer from "puppeteer";
import { readFileSync, mkdtempSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import XLSX from "xlsx";
import { zipSync, unzipSync } from "fflate";
import { setTimeout as wait } from "node:timers/promises";

process.env.API_PORT = "1";
process.env.PORT = process.argv.includes("--actions") ? "3198" : "3197";
const server = await createServer({ server: { host: "127.0.0.1", hmr: false }, logLevel: "error" });

const base = "http://127.0.0.1:" + process.env.PORT;
const company = { id: 1, name: "Browser Test", currency: "SGD", country: "Singapore" };
const user = { id: 1, role: "admin", username: "fixture", companies: [company], companyId: 1 };
const invoice = { id: 1, companyId: 1, invNumber: "TEST-100", customerName: "Example", customerId: 1,
  status: "draft", totalAmount: 42, invDate: new Date().toISOString(), items: [], currency: "SGD" };
let browser;
const downloads = mkdtempSync(join(tmpdir(), "veda-downloads-"));
const writes = [];
const replies = [];
try {
  await server.listen();
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH ||
    (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined) });
  const page = await browser.newPage();
  const protocol = await page.createCDPSession();
  await protocol.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloads});
  await page.setViewport({width: 1440, height: 960});
  await page.setRequestInterception(true);
  const fixtures = { "/api/auth/me": user, "/api/companies": [company], "/api/companies/1": company,
    "/api/accounts":[{id:1,code:"5000",name:"Purchases",type:"expense",subType:"purchases",isActive:true}],
    "/api/ar-aging":{customers:[{customerName:"Example",total:42}],totals:{total:42}},
    "/api/ap-aging":{vendors:[{vendorName:"Example",total:42}],totals:{total:42}},
    "/api/financial-years":{active:{id:1,label:"Test",startDate:"2026-01-01",endDate:"2026-12-31",status:"active"},years:[]},
    "/api/invoices/extract-po":{items:[{description:"PDF fixture",qty:1,unitPrice:42}]},
    "/api/cash-flow":{period:{from:"2026-01-01",to:"2026-12-31"},workingCapital:{},investing:{},financing:{}},
    "/api/iaf":{content:"",filename:"test.txt",gaCount:0,paCount:0,saCount:0},
    "/api/gst-f5":{company,invoices:[],vendorInvoices:[],expenses:[],incomeRecords:[],gstRate:9},
    "/api/gst-f7":{company,original:{},amended:{},delta:{box8:0}},
    "/api/balance-sheet":{assets:[],liabilities:[],equity:[],balanced:true},
    "/api/trial-balance":{rows:[],balanced:true},
    "/api/report-templates/1":{id:1,name:"Test",reportType:"invoice",templateJson:{version:1,reportType:"invoice",page:{width:210,height:297,margin:10},elements:[]}},
    "/api/profit-loss": {revenue:[],costOfSales:[],otherIncome:[],operatingExpenses:[],incomeTax:[],totalRevenue:0,totalCostOfSales:0,totalOperatingExpenses:0,grossProfit:0,netProfit:0,operatingProfit:0},
    "/api/payroll/configs": [1,2].map(id=>({id,employeeId:id,employeeName:"Fixture "+id,isActive:true,basicSalary:1000})),
    "/api/employees": [{id:1,employeeId:"QA1",name:"Fixture Employee",firstName:"Fixture",lastName:"Employee",status:"active",department:"Test",designation:"Tester"}],
    "/api/invoices": [invoice], "/api/invoices/1": invoice };
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return request.continue();
    if (url.origin !== base) return request.abort();
    if (url.pathname.startsWith("/api")) {
      if (url.pathname === "/api/agent/chat") {
        const reply = replies.shift();
        if (!reply) return request.respond({status:400,body:"Unexpected chat request"});
        reply.started = true;
        return wait(reply.delay || 0).then(()=>request.respond({contentType:"text/event-stream",
          body:[...reply.events,{type:"done"}].map(ev=>"data: "+JSON.stringify(ev)+"\n\n").join("")})).catch(()=>{});
      }
      if (request.method() !== "GET") {
        writes.push({path:url.pathname,body:request.postData(),method:request.method()});
        if (/^\/api\/invoices(\/1)?$/.test(url.pathname)) {
          const saved={...invoice,...JSON.parse(request.postData())};
          return request.respond({contentType:"application/json",body:JSON.stringify(saved)});
        }
      }
      if (url.pathname==="/api/payroll/payslips/download-batch") {
        const pdf = readFileSync(join(downloads,readdirSync(downloads).find(f=>f.endsWith(".pdf"))));
        return request.respond({contentType:"application/zip",body:Buffer.from(zipSync({"test.pdf":pdf}))});
      }
      if (!fixtures[url.pathname] && /\/1$/.test(url.pathname)) return request.respond({contentType:"application/json",body:JSON.stringify({...invoice,lines:[],payments:[],attachments:[],entries:[],name:"Fixture",date:invoice.invDate})});
      return request.respond({contentType:"application/json", body: JSON.stringify(fixtures[url.pathname] ?? [])});
    }
    return request.continue();
  });
  page.on("pageerror", error => {
    console.error(new URL(page.url()).pathname, error.message.slice(0,140));
    process.exitCode=1;
  });
  await page.evaluateOnNewDocument(() => {
    sessionStorage.setItem("bizone_tab_session", "mock");
    window.print = () => { window.printCount = (window.printCount || 0) + 1; };
    const originalFetch = window.fetch;
    window.fetch = async (url, init) => {
      if (url === "/api/send-email") {
        const pdf = init.body.get("pdf");
        window.emailCheck = [init.body.get("to"), await pdf.slice(0,5).text(), pdf.name];
      }
      return originalFetch(url, init);
    };
  });
  async function boot() {
  await page.goto(base + "/invoices", { timeout: 90000, waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    window.ui = await import("/src/lib/ai-agent-ui.ts");
    window.actions = await import("/src/lib/ai-agent-page-action.ts");
  });
  await wait(700);
  }
  await boot();
  if (process.argv.includes("--conversation")) {
    const input='[data-veda-panel] textarea';
    await page.click('[title*="Alt+M"]');
    await page.waitForSelector(input,{visible:true,timeout:4500});
    async function say(text) {
      await page.type(input,text);
      await page.keyboard.press("Enter");
    }
    const slow = {delay:1800,events:[{type:"ui_click",label:"Create Tax Invoice"}]};
    replies.push(slow);
    await say("Please create a new tax invoice");
    for(let i=0;i<30&&!slow.started;i++) await wait(100);
    assert.ok(slow.started,"Chat request was not started");
    await say("stop");
    await wait(2100);
    assert.equal(new URL(page.url()).pathname,"/invoices","Late action ran after Stop");
    console.log("Stopped delayed action");
    assert.equal(await page.$(input),null);
    await page.click('[title*="Alt+M"]');
    await page.waitForSelector(input,{visible:true,timeout:4500});
    replies.push({events:[{type:"ui_click",label:"View",row:"TEST-100"},{type:"text",content:"Opened TEST-100."}]});
    await say("View invoice TEST-100");
    await page.waitForFunction(()=>location.pathname==="/invoices/1",{timeout:6000});
    await wait(1800);
    const ack=writes.filter(w=>w.path==="/api/agent/ui-ack").map(w=>JSON.parse(w.body)).find(a=>a.action==="ui_click"&&a.label==="View");
    assert.ok(ack?.ok);
    console.log("Follow-up opened invoice",ack.detail);
    assert.ok(ack.detail.buttons.includes("Preview") && ack.detail.buttons.includes("Edit"));
  }
  if (process.argv.includes("--actions")) {
    const go = async path => page.evaluate(p => history.pushState(null,"",p), path);
    const click = async (name, row) => {
      await page.waitForFunction((n,r) => r ? !!ui.findRow(r) : ui.scanControls().some(c=>c.name===n), {timeout:5000}, name,row);
      const result = await page.evaluate((name,row) => {
        const r = window.ui.clickControl(name, {row});
        return [r.ok,r.message];
      },name,row);
      await wait(550);
      console.log(name,result[0],new URL(page.url()).pathname,await page.evaluate(()=>ui.scanControls().map(c=>c.name).slice(0,14)));
      if (!result[0]) { console.error(result[1]); process.exitCode=1; }
    };
    await click("View","TEST-100");
    assert.equal(new URL(page.url()).pathname,"/invoices/1");
    await click("Preview");
    await click("Email");
    assert.ok(await page.$("#email-subject"));
    await page.keyboard.press("Escape");
    await wait(400);
    await page.keyboard.press("Escape");
    await wait(500);
    await click("Edit");
    assert.equal(new URL(page.url()).pathname,"/invoices/1/edit");
    await go("/invoices");
    await wait(500);
    await click("Create Tax Invoice");
    assert.equal(new URL(page.url()).pathname,"/invoices/new");
    const mail = await page.evaluate(async company => {
      const {vedaAutoSendDocumentEmail: send} = await import("/src/lib/ai-agent-send-email.ts");
      const args = {company,docType:"inv",id:1,recipients:["fixture@example.invalid"]};
      const ctrl = new AbortController();
      const pending = send({...args,signal:ctrl.signal});
      ctrl.abort();
      const cancelled = await pending;
      const sent = await send(args);
      return {cancelled:cancelled.ok,sent,check:window.emailCheck};
    },company);
    console.log("Email",mail);
    assert.equal(mail.cancelled,false);
    assert.equal(mail.sent.ok,true);
    assert.deepEqual(mail.check.slice(0,2),["fixture@example.invalid","%PDF-"]);
    assert.equal(writes.filter(w=>w.path==="/api/send-email").length,1);
    await go("/employees");
    await wait(750);
    const act = async (...args) => {
      const r = await page.evaluate(a => window.actions.runPageAction(...a),args);
      console.log(args,r.ok,r.clicked,r.ok ? "" : r.note);
      if (!r.ok) process.exitCode = 1;
      await wait(350);
    };
    await act("export","excel");
    await act("export","pdf");
    const getDownload = async ext => {
      for(let n=0;n<40;n++){
        const file = readdirSync(downloads).find(f=>f.endsWith(ext));
        if(file) return join(downloads,file);
        await wait(100);
      }
      throw Error("Missing download "+ext+" found "+readdirSync(downloads));
    };
    const workbook = XLSX.readFile(await getDownload(".xlsx"));
    assert.match(XLSX.utils.sheet_to_csv(workbook.Sheets.Employees),/Fixture Employee/);
    assert.equal(readFileSync(await getDownload(".pdf")).subarray(0,5).toString(),"%PDF-");
    console.log("Verified Excel data and PDF signature");
    await act("import",null,"sample");
    await page.waitForFunction(()=>document.body.innerText.includes("Import (3)"),{timeout:4000});
    await act("confirm_import");
    assert.equal(writes.filter(w=>w.path==="/api/employees").length,3);
    await wait(450);
    await go("/payroll");
    await wait(650);
    await act("print",null,null,"Bulk print");
    assert.ok(await page.$('[role="dialog"]'));
    console.log("Bulk print",await page.evaluate(()=>ui.scanControls().map(c=>c.name)));
    const month = await page.evaluate(()=>ui.scanControls().find(c=>c.name.includes(String(new Date().getFullYear())))?.name);
    assert.ok(month);
    await click(month);
    assert.ok(unzipSync(readFileSync(await getDownload(".zip")))["test.pdf"]);
    assert.deepEqual(JSON.parse(writes.find(w=>w.path.endsWith("download-batch")).body).payrollConfigIds.sort(),[1,2]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([{Description:"Excel fixture",Qty:1,"Unit Price":42}]),"Items");
    XLSX.writeFile(book,join(downloads,"items.xlsx"));
    for(const format of ["excel","pdf"]) {
      await go("/invoices/new");
      await wait(750);
      await act("import",format);
      const fileInput=await page.waitForSelector('[role="dialog"] input[type="file"]',{timeout:3500});
      // Simulate the user's file choice, which is outside the agent's permissions.
      await fileInput.uploadFile(format==="excel"?join(downloads,"items.xlsx"):await getDownload(".pdf"));
      await page.waitForFunction(()=>ui.scanControls().some(c=>/^Import 1 Item/i.test(c.name)),{timeout:5000});
      await act("confirm_import");
      await page.waitForFunction(text=>document.body.innerText.includes(text)||[...document.querySelectorAll("input,textarea")].some(el=>el.value===text),{timeout:4000},format==="excel"?"Excel fixture":"PDF fixture");
      await go("/invoices");
      await wait(550);
    }
    fixtures["/api/payroll/configs"] = [];
    await boot();
    await go("/payroll");
    await wait(850);
    const empty = await page.evaluate(()=>actions.runPageAction("print",undefined,undefined,"Bulk print"));
    console.log("Empty payroll",empty);
    assert.equal(empty.ok,false);
    for(const path of ["/invoices/new","/invoices/1/edit"]) {
      await go(path);
      await wait(950);
      await page.evaluate(async () => {
        const form=await import("/src/hooks/useAiAgentFormFill.ts");
        form.queueVedaFormFill({customerName:"Fixture Co",items:[{type:"item",description:"Test service",qty:1,unitPrice:42}]});
        await form.waitForVedaFormFill();
      });
      await wait(450);
      const save=await page.evaluate(()=>ui.scanControls().find(c=>/^save/i.test(c.name))?.name);
      console.log("Saving",path,save);
      assert.ok(save);
      await click(save);
      console.log("Writes",writes.map(w=>w.method+" "+w.path),await page.evaluate(()=>document.body.innerText.slice(-250)));
      const write=writes.find(w=>w.path===(path.endsWith("new")?"/api/invoices":"/api/invoices/1"));
      assert.equal(JSON.parse(write?.body||"{}").customerName,"Fixture Co");
    }
  }
  const source=readFileSync("src/App.tsx","utf8");
  const pos=[...source.matchAll(/\["pos_\w+", "(\/point-of-sale\/\w+)"\]/g)].map(m=>m[1]);
  const routes = [...new Set([...source.matchAll(/<Route path="([^"]+)"[^\n]*<ProtectedRoute/g)]
    .map(m => m[1].replace(/:\w+/g,"1").replace(/\/$/,"")).concat("/point-of-sale",pos))];
  for (const route of process.argv.length > 2 ? process.argv.slice(2).filter(p=>p.startsWith("/")) : routes) {
    const result = await page.evaluate(async path => {
      history.pushState(null,"",path);
      await new Promise(resolve => setTimeout(resolve,400));
      for (let n=0;n<10 && !ui.scanControls().length;n++) await new Promise(resolve=>setTimeout(resolve,130));
      return { path:location.pathname, controls:[...new Set(ui.scanControls().map(c=>c.name))],
        main:document.querySelector("main")?.innerText?.trim().slice(0,90),
        actions:actions.visiblePageActions(), heading:document.body.innerText.trim().slice(-90) };
    }, route);
    console.log(JSON.stringify({route,...result}));
    if (!result.main) await boot();
  }
} finally {
  await browser?.close();
  await server.close();
  for(const file of readdirSync(downloads)) unlinkSync(join(downloads,file));
  rmdirSync(downloads);
}
