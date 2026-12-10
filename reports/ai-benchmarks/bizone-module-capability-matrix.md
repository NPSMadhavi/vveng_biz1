# BizOne AI Agent — Module Capability Matrix

Generated: 2026-12-10T07:11:43.734Z

| Module | Route | Search | List | Read | View Details | Create | Edit | Delete/Archive | Export | Import | Filter/Sort | Print |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Assets | `/assets` | Yes (searchRecords) | Yes (listRecords) | Yes (getRecord, getAssetPayments) | Yes (AssetViewDialog + useAiAgentActions) | Yes (/assets/new + form tools) | Yes (updateAsset + /assets/:id/edit) | Yes (deleteRecord soft delete + approval) | Yes (Excel/PDF on Register) | No | Yes (search/location) | Yes (Location report) |
| Asset Register | `/assets/register` | Yes | Yes | Yes | Yes (/assets dialog) | Yes (/assets/register/new) | Yes (/assets/register/:id/edit) | Yes (soft delete) | Yes (Excel/PDF) | No | Yes | Via Depreciation/Export |
| Projects | `/projects/organizations-sites` | Yes (searchProjects / searchRecords) | Yes | Yes | Yes (/projects/:id) | Yes (/projects/new + form tools) | Yes (/projects/:id/edit) | Yes (API) | No | No | Yes | No |
| Organizations & Sites | `/projects/organizations-sites` | Yes (UI search) | Yes (UI tables) | Yes (readScreen) | Yes (drawer/panel) | Yes (+ New organization / form) | Yes (UI icons) | Yes (UI action) | No | No | Yes | No |
| Payroll | `/payroll` | Yes | Yes | Yes | Yes (useAiAgentActions) | Yes (/payroll/process) | Yes (useAiAgentActions) | Yes (soft delete) | Yes (Payroll exports) | No | Yes | Yes (Payslip) |
| Employers (IR8A) | `/payroll/ir8a/employers` | Yes (registry/data tool) | Yes | Yes | Yes (openEdit + useAiAgentActions) | Yes (Create Employee inline form) | Yes | Yes (/api/ir8a/employers DELETE) | No | No | Yes | IR8A forms |
| Employees | `/employees` | Yes | Yes | Yes | Yes (EntityViewDialog) | Yes (/employees/new) | Yes (/employees/:id/edit) | Yes (deleteRecord soft delete) | Yes (Excel/PDF) | Yes (Excel template/import) | Yes | Credentials/Documents |
| Customers | `/customers` | Yes | Yes | Yes (+ getCustomerReceivables) | Yes (dialog + useAiAgentActions) | Yes (inline dialog / createCustomer) | Yes | Yes | Yes | Yes | Yes | Statement |
| Vendors | `/vendors` | Yes | Yes | Yes | Yes (dialog + useAiAgentActions) | Yes (inline dialog / createVendor) | Yes | Yes | Yes | No | Yes | Statement |
| Item Master (Stock Items) | `/stock` | Yes | Yes | Yes | Yes (Item Details Dialog + useAiAgentActions) | Yes (/stock/new) | Yes (/stock/:id/edit) | Yes (deleteRecord / StockList confirm) | Yes (Excel/PDF) | Yes (Excel/PDF preview modal) | Yes (search/category/type/status) | Yes (Barcode Preview & Print) |
| Warehouses | `/inventory/warehouses` | Yes (UI) | Yes (UI) | Yes (readScreen) | Yes (UI) | Yes (form) | Yes | Restricted | No | No | Yes | No |
| Stock Transfers / Inventory | `/inventory/stock-transfer` | Yes (UI) | Yes (UI) | Yes (readScreen) | Yes (UI) | Yes (UI/API) | Yes (PUT) | Restricted | Reports | No | Yes | Report |
| Tax Invoices | `/manpower/customers/tax-invoices` | Yes | Yes | Yes | Yes (/tax-invoices/:id) | Yes (createInvoice / form) | Yes (updateDocumentFields / form) | Yes (deleteRecord) | Yes (PDF/Email) | No | Yes | Yes (Preview/PDF) |
| Quotations | `/manpower/customers/quotations` | Yes | Yes | Yes | Yes | Yes (createQuotation) | Yes (updateDocumentFields) | Yes | Yes (PDF/Email) | No | Yes | Yes (Preview/PDF) |
| Sales Orders | `/manpower/customers/sales-orders` | Yes | Yes | Yes | Yes | Yes (createSalesOrder) | Yes | Yes | Yes (PDF/Email) | No | Yes | Yes |
| Purchase Orders | `/manpower/suppliers/purchase-orders` | Yes | Yes | Yes | Yes | Yes (createPurchaseOrder) | Yes (updateDocumentFields) | Yes | Yes (PDF/Email) | No | Yes | Yes |
| Delivery Orders | `/delivery-orders` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes (PDF) | No | Yes | Yes |
| Accounting (GL/TB/BS/P&L/CF/GST) | `/accounting/*` | Yes (queryMetric / UI) | Yes | Yes (queryMetric) | Yes (route) | JE/Expense/Income | JE | Restricted | Yes (Reports) | No | Yes (period) | Yes (PDF/Print) |
| Expenses | `/accounting/expenses` | Yes | Yes | Yes (queryMetric total_expenses) | Yes | Yes (recordExpense) | Yes (UI) | Restricted | Yes | Receipt OCR | Yes | No |
| Income | `/accounting/income` | Yes | Yes | Yes (queryMetric total_income) | Yes | Yes | Yes (UI) | Restricted | Yes | No | Yes | No |
| Timesheets | `/timesheets` | Yes (getTimesheets) | Yes (getTimesheets) | Yes (getTimesheets) | Yes | Yes (UI) | Yes (UI) | Restricted | Yes | No | Yes (employee/status/date) | Report |
| Sales Persons / Address Book / Licenses | `/sales-persons, /address-book, /licenses` | Yes | Yes | Yes | Yes (dialog) | Yes | Yes | Yes (soft delete) | Partial | No | Yes | No |
