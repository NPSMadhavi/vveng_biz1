# Veda AI Assistant — Very Simple Team Guide

This guide explains only the **BizOne Veda AI Assistant**.

It explains:

- what Veda is;
- where to find it;
- how Veda understands a request;
- how Veda answers;
- how Veda searches BizOne;
- how Veda opens pages and documents;
- how Veda fills forms;
- what Veda can create or change;
- how voice mode works (wake word, interrupting Veda);
- how Veda checks the values you give it;
- how Veda works with pop-up forms, pickers and on-screen buttons;
- what Veda remembers;
- what can go wrong;
- where the code lives (for developers);
- how to deploy Veda updates on the server.

---

## 1. What is Veda?

Veda is a helper inside BizOne.

Think of Veda like a staff member sitting next to you:

1. You tell Veda what you want.
2. Veda reads your request.
3. Veda decides whether it must:
   - answer you;
   - search BizOne;
   - open a page;
   - fill a form;
   - create or update something.
4. Veda performs the required steps.
5. Veda tells you what happened.

Veda is not a separate accounting system. It works with the information already stored in BizOne.

---

## 2. Where is Veda?

After signing in to BizOne and selecting a company, the Veda panel is available from the main BizOne screen.

You can use Veda in three ways:

### A. Type a message

1. Open Veda.
2. Click the message box.
3. Type your request.
4. Press **Enter** or click **Send**.

Use **Shift + Enter** when you want a new line instead of sending the message.

### B. Use the microphone

1. Open Veda.
2. Click the microphone.
3. Speak clearly.
4. Click the microphone again to stop.
5. Veda converts your voice into words.
6. Veda handles the words exactly like a typed message.

Your browser must allow microphone access.

### C. Use ambient voice mode

Ambient mode allows a voice conversation without keeping the full panel open.

You can also press:

**Alt + M**

Veda will greet you and start listening.

### D. Wake her with your voice

While BizOne is open and the microphone is allowed, say:

> **Veda** — or **Hey Veda**

Veda plays a short sound, greets you, and listens. Saying it once at normal volume is enough. You can also say the request in the same breath:

> Veda, open purchase orders.

### If you say nothing

During a voice conversation, if Veda hears no command for **10 seconds**, she asks:

> I'm here. What should I do?

If there is still nothing for another **10 seconds**, she says:

> No command received. Shutting down myself.

and stops the conversation. Say **Veda** to wake her again. The clock pauses while she is speaking or working, and restarts whenever you speak, type or click.

### E. Interrupt her

You do not have to wait for Veda to finish talking. Start speaking and she stops and listens to you.

> Veda: "You have twelve employees. Would you like me to…"
> You: "How many vendors do we have?"
> Veda stops and answers the new question.

---

## 3. The easiest way to speak to Veda

Tell Veda:

1. **the action** you want;
2. **the document or person** involved;
3. **the important details**.

### Good examples

- `Open invoice INV-0042.`
- `Show me the latest purchase order for Westcon.`
- `Go to the new quotation form.`
- `Search for customer SP Systems.`
- `What is our revenue this month?`
- `Change the payment terms on this form to 30 Days Net.`
- `Create an invoice for ABC Company with one router at $500.`
- `Email invoice INV-0042 to accounts@example.com.`

### Less useful examples

- `Open it.`
- `Find that customer.`
- `Make the document.`
- `Change the date.`

These may work if the earlier conversation makes the meaning clear, but a complete request is safer.

---

## 4. What happens after you send a message?

Here is the full journey:

```text
You type or speak
        ↓
BizOne sends the message to the Veda server
        ↓
Veda checks that you are signed in
        ↓
Veda checks which company is currently selected
        ↓
Veda reads your request
        ↓
Veda chooses one or more BizOne tools
        ↓
The tools search, open, fill, create, or update
        ↓
Veda shows the answer and/or moves you to the correct page
```

Veda may use several steps for one simple request.

### Example

You say:

> Show me the latest invoice for SP Systems.

Veda may do this:

1. Search invoices for `SP Systems`.
2. Find the matching invoice.
3. Load its full details.
4. Open that invoice in BizOne.
5. Tell you its number, date, amount, and status.

You do not need to tell Veda the internal database ID.

---

## 5. How does Veda answer questions?

Veda has two types of answers.

### A. A normal explanation

For a simple question, Veda replies in the chat panel.

Example:

> What can you do?

Veda can explain its abilities without opening another page.

### B. An answer using real BizOne information

For questions about customers, vendors, documents, stock, or financial figures, Veda should search BizOne first.

Example:

> How much did we invoice this month?

Veda uses the financial statistics tool and then explains the result.

Veda is instructed not to guess business figures.

---

## 6. How does Veda search?

Veda can search the currently selected company for:

- customers;
- vendors and suppliers;
- invoices;
- quotations;
- purchase orders;
- delivery orders;
- vendor invoices;
- Goods Received Notes;
- stock items;
- company settings;
- financial statistics.

### Use the full name

Say:

> Search for Micro United Network.

Do not unnecessarily shorten it to:

> Search Micro.

Veda normally starts with the full name. If nothing is found, it may try fewer words.

### Search is limited to the selected company

If Company A is selected, Veda searches Company A.

It should not return Company B's records.

To work with Company B:

1. Switch to Company B in BizOne.
2. Then ask Veda again.

---

## 7. How does Veda navigate inside BizOne?

Veda has a navigation tool containing approved BizOne page paths.

When you say:

> Go to Purchase Orders.

Veda returns a navigation instruction to your browser.

The browser then opens the Purchase Orders page.

### Navigation is not a mouse click

Veda does not move a visible mouse pointer through the menu.

It directly tells BizOne:

> Open this page path.

This is why navigation can feel immediate.

### Opening a specific document

When you say:

> Open invoice INV-0042.

Veda normally:

1. Searches for the invoice.
2. Finds its internal ID.
3. Loads its details.
4. Builds the correct invoice page path.
5. Tells the browser to open that path.

### Opening a record on the page you are on

When you are already on a list page, name the record and Veda opens it there. She does not ask "which page do you mean?".

On the Projects page:

> Open Beta Site Test.

Veda finds that row on the screen and opens its details. An ID or number works too:

> Show 1042.

If two rows match, Veda asks which one you mean.

### Opening menus and listing their pages

Some sidebar entries are menus that hold several pages (for example Payroll, Manpower Supply, Fixed Assets).

> Open Manpower Supply.

Veda opens that menu in the sidebar. Then you can ask:

> What are the pages it has?

Veda reads out the pages in that menu. Pages added to BizOne later are learned automatically from the sidebar, so they do not need a new rule.

### Modules you cannot access

If you ask for a module your role does not allow, Veda opens the sidebar page you can see instead of showing Access Denied.

### Which page "create …" opens

| You say | Veda opens |
|---|---|
| `Create quotation` | New Quotation, then asks for the customer |
| `Create invoice` | New Invoice, then asks for the customer |
| `Create purchase order` | New Purchase Order |
| `Create sales order` | New Sales Order, then asks for the customer |
| `Create delivery order` | New Delivery Order, then asks for the customer |
| `Create customer` / `Create vendor` | The New Customer / New Vendor pop-up |
| `Create project` | New Project, then asks for the project name |
| `Create stock item` | New Stock Item |
| `Create asset` | New Asset |
| `Create employee` | New Employee, then asks the fields one by one |
| `Create expense` / `Create journal entry` | New Expense / New Journal Entry |
| `Create credit note` | New Credit Note (Manpower customers) |
| `Create timesheet` | New Supplier Timesheet (Manpower) |
| `Create customer timesheet` | New Customer Timesheet (Manpower) |
| `Create payment` | The dashboard's **New Payment** button, which opens New Expense |
| `Create leave` | Nothing: BizOne has no Leave page, and Veda says so |

Veda never says she created or opened something that does not exist.

### Permissions still matter

Veda may request a page, but BizOne still applies the normal page permissions.

If the signed-in user does not have access:

- BizOne may show **Access Denied**; or
- BizOne may redirect the user to an allowed page.

Veda does not give a normal user an administrator screen merely because the user asked for it.

---

## 8. How does Veda fill an open form?

Suppose you are already on a new or edit form.

You say:

> Change payment terms to 15 Days Net and currency to USD.

Veda sends these field changes to the open page.

The form then places the values into the matching boxes.

### Important

Filling a form is not always the same as saving it.

Veda can place values into the visible form, but the user should:

1. Review the values.
2. Correct anything necessary.
3. Save or submit the form.

### Examples of fields Veda can fill

- customer or vendor details;
- addresses;
- contact information;
- currency;
- payment terms;
- delivery date;
- notes;
- PO reference;
- discount;
- GST;
- income or expense details;
- journal-entry description and reference.

The exact fields depend on the page supporting Veda form filling (`useAiAgentFormFill`). Pages that do not register their form are filled by finding the visible boxes by their labels.

### Step-by-step questions

For some forms (for example `Create employee`) Veda first **opens the form**, then asks for one field at a time:

> Veda: "Opening New Employee. What's the employee's full name?"
> You: "Ravi Kumar."
> Veda: "Okay — name is Ravi Kumar. And what's their email address?"

You can answer the question she asked, or name any other field at any time:

> Basic salary is 5000.

Veda puts **5000** into Monthly Salary, even if she had just asked for the email. Spoken names she understands include "basic salary", "basic pay", "monthly salary", "mobile number", "contact number" and "birthday".

### Veda keeps only the value

When you say a whole sentence, Veda keeps only the value:

| You say | Goes into the field |
|---|---|
| `Basic salary is 5000` | `5000` |
| `It's five thousand` | `5000` |
| `Date of birth is 12 March 1990` | `12/03/1990` |
| `Email is ravi at gmail dot com` | `ravi@gmail.com` |
| `The customer name should be Acme` | `Acme` |

### Veda checks the value

Veda refuses a value that does not fit the field and tells you what it needs:

> You: "Date of birth is Ravi."
> Veda: "I couldn't parse that date. Please say it like 4th December 2026 or 04/12/2026."

| Field kind | What Veda accepts |
|---|---|
| Date | `12 March 1990`, `March 12 1990`, `12/03/1990`, `1990-03-12`, `today`, `tomorrow`, `yesterday` (day first, Singapore style) |
| Number / amount | `5000`, `5,000`, `5k`, `five thousand`, `2.5 million`, `1 lakh` |
| Email | A real address; "at" and "dot" are converted |
| Phone | At least six digits |

### The form follows along

On long forms, the page scrolls to the field Veda is asking about, and to each field as she fills it, so you can always see it.

### Pop-up forms

Many pages open a small window (a pop-up) to add something, for example **New customer** on Projects → Customer & Sites.

> Add customer.
> Customer name is Delta Test Co.
> Save it.

Veda fills the boxes **inside the pop-up**, not the page behind it, and "save it" presses the pop-up's own Save button.

### Pickers ("Pick from customers")

Some forms have a button that opens a list to choose from, for example on Quotations.

> Pick from customers.

Veda opens the Select Customer list. Say the name and Veda searches the list; when only one entry is left, she picks it. "Pick from vendors" and "pick from stock" work the same way.

### Buttons on the screen

Veda can press buttons she can see on the page:

> Click Add Item.
> Press Preview.

She never presses a delete button for you.

### Saving

When the required fields are filled, Veda asks "shall I save?". Saying **yes**, **save it**, or **create this project** saves the open form. If something required is still empty, Veda tells you what is missing instead of saving.

---

## 9. Opening a new form with information already filled

Veda can also navigate to a new document form and carry information with it.

Example:

> Prepare a new invoice for ABC Company with two routers, but let me review it.

Veda can:

1. Collect the customer and item information.
2. Open the new invoice page.
3. Pass the information to that page.
4. Let the invoice page prefill the form.
5. Leave the user to review and save it.

This information is carried temporarily in the browser (`window.__vedaPrefill`, and `__ariaPrefill` for invoice new pages). It is consumed by supported new-document pages.

---

## 10. Can Veda create documents directly?

Yes. Veda has direct tools for creating:

- invoice drafts;
- quotation drafts;
- purchase orders;
- delivery orders.

For a simple document, Veda may use the direct creation tool.

For a complex document, or when the user wants to review it, Veda should open a prefilled form instead.

### Normal creation procedure

1. You provide the customer/vendor and item details.
2. Veda searches for any information it needs.
3. Veda gives one short summary.
4. Veda asks:

   > Shall I go ahead?

5. You answer `yes`, `ok`, `sure`, `do it`, or similar.
6. Veda creates the document.
7. Veda tells you the new document number.
8. Veda can offer to open or email it.

### Always review important documents

Before confirming, sending, or using a document, check:

- customer or vendor;
- items;
- quantity;
- price;
- currency;
- GST;
- date;
- payment terms;
- total.

Veda is helpful, but the responsible staff member remains the final reviewer.

---

## 11. Confirming, voiding, and marking paid

Veda has tools that can perform important document actions.

Examples:

- confirm an invoice, quotation, purchase order, or delivery order;
- void an invoice;
- mark or knock off an invoice as paid.

### Be very clear

Say:

> Confirm invoice INV-0042.

or:

> Void invoice INV-0042 because it was issued twice.

or:

> Mark invoice INV-0042 as paid.

An explicit command may be acted on immediately after Veda finds the document.

### Voiding

Veda must have a void reason.

If you do not give one, Veda should ask for it instead of inventing a reason.

### Team safety rule

Never use vague instructions for important actions.

Avoid:

> Confirm it.

Prefer:

> Confirm invoice INV-0042.

After the action, check the document page and status.

---

## 12. How does email work?

When asked to email a supported document, Veda:

1. Searches for the document.
2. Finds the recipient from the document, or uses the email you supplied.
3. Opens the correct document page.
4. Opens or prepares the email dialog.
5. Prefills the recipient.

If Veda cannot find a recipient email, it should ask you for one.

### Important

The current Veda email procedure prepares the document's email screen. The user should review:

- recipient;
- subject;
- message;
- attachment.

Then use the normal email dialog to send.

---

## 13. How does voice work?

Voice has three separate steps.

### Step 1: Record

Your browser records your microphone.

### Step 2: Convert speech to text

The audio is sent to BizOne's transcription service (`POST /api/agent/transcribe`).

The service returns words.

Example:

```text
Recorded sound
    ↓
"Open the latest invoice for SP Systems"
```

In hands-free mode ("Veda" wake word), the browser's own speech recognition listens instead, so there is no recording to upload.

### Step 3: Handle it like typed text

The transcript is sent through the normal Veda chat procedure.

### Step 4: Veda speaks the answer

Veda speaks with **one voice**, made by BizOne's voice server (`POST /api/agent/speak`). She never switches to a different browser voice. If the voice server is not available, the answer is shown as text.

To start talking sooner, Veda makes the audio for the **first short sentence** first and prepares the rest while she is speaking. Phrases she says often are kept and replayed instantly.

### Things Veda ignores

- Her own voice coming back through your speakers (echo) is not treated as a new request.
- Wrong-heard "Veda" (for example "Vedha", "Beda") still wakes her.
- Words like "Beta" or "Assistant" inside a real answer ("Beta Site Test") are kept as words, not taken as the wake word.

### Voice problems

Voice may fail when:

- microphone permission is blocked;
- no microphone is available;
- the recording is too short;
- there is heavy background noise;
- the browser cannot record the required audio format;
- the transcription service is unavailable.

If voice fails, type the same request.

---

## 14. What does Veda remember?

Veda has two kinds of short-term context.

### A. The current chat

While the current panel conversation is open, earlier messages are sent with the next message.

This lets you say:

> Open invoice INV-0042.

Then:

> What is its total?

### B. Small browser memory

Veda stores up to 10 small memory notes in that browser (`localStorage` key `veda_memory_v1`).

For example, after creating a document, it may remember:

> Created invoice INV-0042.

This browser memory helps with recent context.

### C. Saved chat history

Veda saves the chat on the BizOne server, separately for each user and each company (`/api/agent/history`, table `veda_conversation_log`). When you open Veda again, your recent conversation is loaded back.

Therefore:

- the chat history follows your user account, not the browser;
- switching company shows that company's history;
- the small browser memory (part B) still stays in that browser only;
- clicking **Clear** removes the messages displayed in the current panel.

Do not treat Veda chat as the permanent record of a business decision.

---

## 15. What does Veda know about the current screen?

Veda can change a supported open form when the page is listening for Veda field updates.

However, Veda does not literally see the screen like a human watching every pixel.

She does read the parts of the page she needs:

- the open form or pop-up: its fields, labels, current values and errors;
- the rows of the list on the page (to open a record by name or number);
- the visible buttons (to press one by voice);
- the sidebar menus (to open a menu and list its pages).

It works from:

- your message;
- the recent chat;
- its small browser memory;
- the selected company;
- the BizOne tools available to it;
- records returned by those tools.

For best results, mention the document or field clearly.

---

## 16. What can users see while Veda is working?

The panel can show activity messages such as:

- Searching customers
- Searching vendors
- Searching invoices
- Loading invoice
- Calculating stats
- Updating form
- Navigating
- Creating invoice
- Creating quotation
- Creating purchase order
- Creating delivery order
- Confirming document
- Voiding invoice
- Marking invoice paid
- Preparing email

These labels mean Veda is using a BizOne tool.

The final written answer appears gradually while it is generated.

---

## 17. Security and company separation

Before answering a chat request, the server checks:

1. Is the user signed in?
2. Has the user selected a company?

Veda's database searches and document operations use the company selected in the user's session.

Normal BizOne route permissions are still checked when a page opens. Tool access is also filtered by module RBAC (`agent-rbac.ts`).

### Team procedure

Before using Veda:

1. Check the company shown in BizOne.
2. Switch company if necessary.
3. Make the request.
4. Verify the company and document before saving or confirming.

---

## 18. Simple examples from start to finish

### Example A: Open an invoice

You:

> Open invoice INV-0042.

Veda:

1. Searches for INV-0042.
2. Loads the full invoice.
3. Sends a navigation instruction.
4. BizOne opens the invoice.
5. Veda gives a short summary.

---

### Example B: Find a customer's latest invoice

You:

> Show the latest invoice for SP Systems.

Veda:

1. Searches invoices using the full customer name.
2. Chooses the matching result.
3. Loads the invoice.
4. Opens it.
5. Explains the amount and status.

---

### Example C: Change an open form

You are already editing an invoice / quotation / PO (supported pages).

You:

> Change payment terms to 30 Days Net.

Veda:

1. Decides the current form should be updated.
2. Sends `{ paymentTerms: "30 Days Net" }` to the page.
3. The form updates that field.
4. Veda confirms the change.
5. You review and save.

---

### Example D: Prepare a new invoice for review

You:

> Prepare an invoice for ABC Company for two routers at $500 each. Let me review it.

Veda:

1. Searches for ABC Company.
2. Gathers the customer information.
3. Opens the new invoice page.
4. Prefills the customer and item information.
5. You review totals, GST, dates, and terms.
6. You save when satisfied.

---

### Example E: Ask for financial figures

You:

> What is this month's revenue?

Veda:

1. Calls the financial statistics tool for this month.
2. Receives the totals.
3. Calculates and formats the useful figures.
4. Answers in the panel.

---

### Example F: Prepare an invoice email

You:

> Email invoice INV-0042 to accounts@example.com.

Veda:

1. Finds the invoice.
2. Opens the invoice page.
3. Prepares the email action.
4. Prefills `accounts@example.com`.
5. You review the email and send it.

---

## 19. What Veda cannot be trusted to do blindly

Do not blindly accept:

- amounts;
- GST treatment;
- payment status;
- customer or vendor matching;
- bank-related information;
- destructive actions;
- document confirmation;
- email recipients.

Always review important results.

Veda uses real tools and real records. A mistaken instruction can therefore have a real business effect.

---

## 20. Common problems and easy solutions

### Problem: Veda says “Not authenticated”

**Meaning:** Your sign-in session is missing or expired.

**Fix:**

1. Refresh BizOne.
2. Sign in again.
3. Retry.

---

### Problem: Veda says “No company selected”

**Meaning:** Veda does not know which company's records to use.

**Fix:**

1. Select a company.
2. Retry the request.

---

### Problem: Veda finds the wrong customer or document

**Fix:**

1. Use the full customer/vendor name.
2. Include the document number if known.
3. Include the document type.
4. Ask Veda to show the result before taking action.

Example:

> Find invoice INV-0042 and show it to me. Do not change anything.

---

### Problem: Veda navigates to Access Denied

**Meaning:** The user's BizOne role does not allow that module.

**Fix:** Ask an administrator to review the user's module permissions.

Do not ask Veda to bypass access control.

---

### Problem: Veda fills nothing on the form

Possible reasons:

- the page does not support Veda form filling;
- the field name is not recognized;
- the user is not on a form;
- the request was unclear.

**Fix:**

1. Open the correct new/edit form.
2. Name the field and value clearly.
3. Retry.

Example:

> On this open invoice form, set Currency to USD.

---

### Problem: Microphone does not work

**Fix:**

1. Allow microphone permission.
2. Check the correct microphone is selected.
3. Speak for longer than one second.
4. Reduce background noise.
5. Type the request if it still fails.

---

### Problem: Veda does not wake up

**Fix:**

1. Check the browser allows the microphone for BizOne.
2. Say "Veda" or "Hey Veda" clearly, then pause a moment.
3. Press **Alt + M** or click the microphone instead.

---

### Problem: Veda refuses a value ("… is not a date")

**Meaning:** The value does not fit the field.

**Fix:** Say it in the form Veda asks for, for example `12 March 1990` for a date or `5000` for an amount.

---

### Problem: A pop-up form does not save

**Meaning:** Usually a required box in the pop-up is still empty, or the page behind it failed to load its data.

**Fix:**

1. Look at the pop-up for a red message under a box.
2. Fill the missing box and say "save it" again.

---

### Problem: After an update, a page is blank or shows "Failed to fetch dynamically imported module"

**Meaning:** The browser still had the old version of BizOne open after the server was updated.

**Fix:** BizOne now reloads the page once by itself when this happens. If it still shows, refresh the page.

---

### Problem: Settings or other pages give error 500 after an update

**Meaning:** The database has not been updated for the new version.

**Fix:** The technical team runs the database update (see section 33).

---

### Problem: Veda says “Something went wrong”

Possible reasons:

- internet interruption;
- AI service interruption;
- BizOne server error;
- invalid tool information;
- request stopped before completion.

**Fix:**

1. Wait a few seconds.
2. Repeat the request once.
3. Make the request shorter and more specific.
4. If it repeatedly fails, report the exact request and time to the technical team.

---

## 21. Recommended team procedure

Teach every team member this five-step rule:

### 1. Check

Check that the correct company is selected.

### 2. Ask clearly

Say the action, document/person, and details.

### 3. Watch

Read Veda's search or action messages.

### 4. Review

Check the opened page, form, amount, status, and recipient.

### 5. Save or approve

Only complete the normal BizOne save, confirm, void, payment, or email procedure after reviewing.

In one sentence:

> **Ask Veda clearly, let Veda prepare the work, then let a human check the important parts.**

---

## 22. Quick instruction card

| I want to… | Say this… |
|---|---|
| Open a module | `Go to Purchase Orders.` |
| Open a document | `Open invoice INV-0042.` |
| Search by company name | `Find the latest invoice for SP Systems.` |
| Search a customer | `Search customer Micro United Network.` |
| Get statistics | `Show this quarter's revenue.` |
| Fill the current form | `Set payment terms to 30 Days Net on this form.` |
| Prepare a document | `Prepare a quotation for ABC Company and let me review it.` |
| Create a simple draft | `Create an invoice draft for ABC Company with one router at $500.` |
| Confirm a document | `Confirm invoice INV-0042.` |
| Void an invoice | `Void invoice INV-0042 because it was issued twice.` |
| Mark paid | `Mark invoice INV-0042 as paid.` |
| Prepare an email | `Email invoice INV-0042 to accounts@example.com.` |
| Wake Veda by voice | `Veda` or `Hey Veda` |
| Open a record on this page | `Open Beta Site Test.` |
| List a menu's pages | `Open Payroll.` then `What are the pages it has?` |
| Start a form | `Create employee.` (Veda asks the fields) |
| Fill one field | `Basic salary is 5000.` |
| Use a picker | `Pick from customers.` |
| Press a button | `Click Add Item.` |
| Save the open form or pop-up | `Save it.` |

---

## 23. Technical summary for the support team

This is the same flow in technical language:

1. The BizOne application shell displays the Veda panel.
2. Typed or transcribed messages are sent to `/api/agent/chat`.
3. The request includes the current visible chat and up to 10 browser memory facts.
4. The API requires an authenticated session and selected company.
5. The API builds Veda's instruction prompt and filters tools by module RBAC.
6. The AI chooses from the registered BizOne tools.
7. Tool execution uses the selected company ID for data scoping.
8. The API streams events to the browser:
   - `text`
   - `tool_call`
   - `navigate`
   - `fill_form`
   - `trigger_email`
   - `error`
   - `done`
9. The browser displays text as it arrives.
10. A navigation event changes the BizOne route directly.
11. A form-fill event sends field values to supported React forms (`veda:fill-form`).
12. An email event opens the relevant document/email flow (`veda:open-email` / `__vedaOpenEmail`).
13. Recorded voice uses `/api/agent/transcribe`; hands-free mode uses the browser's speech recognition.
14. Spoken replies use the server voice (`/api/agent/speak`), one sentence-sized clip at a time.
15. When a form is open, the browser sends a snapshot of it (fields, values, errors) with each message, and the server keeps a form session so short answers ("5000", "yes") go to the right field.
16. Chat history is saved and loaded with `/api/agent/history`.

### Current implementation limits

- Browser memory is limited to 10 small facts.
- Not every form is guaranteed to support Veda field filling; unregistered forms are filled by label.
- Veda's server entry checks authentication and selected company; normal page/module permissions are applied by BizOne when navigating.
- Voice quality depends on microphone, browser, and background noise.
- How fast Veda starts speaking depends on the voice server's connection; on production it is reached over the network and is slower than on a local machine.

---

## 24. Developer codebase map — where the Veda code lives

The project contains two main applications involved in Veda (under `BizOne_SG/`):

```text
artifacts/
├── po-app/       ← BizOne browser application (frontend)
└── api-server/   ← BizOne server and Veda intelligence (backend)

lib/
└── db/           ← shared database table definitions
```

### The most important rule for developers

Start with these two files:

```text
Frontend:
artifacts/po-app/src/components/agent-panel.tsx

Backend:
artifacts/api-server/src/routes/agent.ts
```

Most Veda changes will touch one or both of them.

Do not depend permanently on line numbers. Search for the function, variable, route, or tool name shown below.

---

## 25. Main Veda files and what each one controls

### 25.1 Main frontend assistant

```text
artifacts/po-app/src/components/agent-panel.tsx
```

Controls: panel UI, chat, suggestions, mic, ambient mode, Alt+M, SSE streaming, navigation, form-fill events, email prep, browser memory.

Important names: `MEMORY_KEY`, `MAX_MEMORY`, `TOOL_LABELS`, `PATH_LABELS`, `SUGGESTIONS`, `speakBrowser`, `streamChat`, `storeVedaPrefill`, `handleNavigate`, `send`, `mic`, `clear`, `AgentPanel`.

### 25.2 Where Veda is attached to BizOne

```text
artifacts/po-app/src/components/layout/shell.tsx
```

Renders `<AgentPanel />` so Veda is available across authenticated pages that use this shell.

### 25.3 Main backend Veda file

```text
artifacts/api-server/src/routes/agent.ts
```

Contains auth/company checks, `AGENT_TOOLS`, search helpers, `executeTool`, `systemPrompt`, chat/transcribe/speak endpoints, and SSE streaming.

### 25.4 API route registration

```text
artifacts/api-server/src/routes/index.ts
```

Registers `agentRouter`. Browser calls: `/api/agent/chat`, `/api/agent/transcribe`, `/api/agent/speak`.

### 25.5 Module RBAC

```text
artifacts/api-server/src/lib/agent-rbac.ts
```

Filters which tools a user may call based on module permissions.

### 25.6 Form-fill hook

```text
artifacts/po-app/src/hooks/useAiAgentFormFill.ts
```

Listens for `veda:fill-form` and calls React Hook Form `setValue()`.

### 25.7 Prefill bridge

Writer: `agent-panel.tsx` → `storeVedaPrefill()` sets:

- `window.__vedaPrefill` (quotations, POs, sales orders, etc.)
- `window.__ariaPrefill` (legacy invoice new page)

Consumers clear the value after reading it.

### 25.8 Shared database schema

```text
lib/db/src/schema/
```

The `conversations` / `messages` table files here are **not** used by Veda. Veda's saved chat history lives in the `veda_conversation_log` table, created and managed by `api-server/src/lib/ai-agent-conversation-log.ts`.

### 25.9 Newer Veda files (voice, forms, screen)

| File | What it does |
|---|---|
| `po-app/src/lib/ai-agent-voice-runtime.ts` | Microphone owner: wake word, listening, end-of-speech, speaking with the server voice in sentence clips, interruption |
| `po-app/src/lib/ai-agent-echo-guard.ts` | Ignores Veda's own echo; `isWakeOnlyUtterance` decides what counts as just "Veda" |
| `po-app/src/lib/ai-agent-field-value.ts` | One check for every value written into a field: strips "basic salary is", converts dates, numbers, emails, refuses wrong kinds (`checkFieldValue`) |
| `po-app/src/hooks/useAiAgentForm.ts` | Pages register their form with Veda (field list, `setValue`, errors) |
| `po-app/src/hooks/useAiAgentFormFill.ts` | Fills the open form or pop-up; DOM fallback by label; `scrollToAskedField` scrolls to the asked field |
| `po-app/src/hooks/useAiAgentFormActions.ts` | Save / close / preview / download; presses the pop-up's own button when a pop-up is open |
| `po-app/src/lib/ai-agent-form-snapshot.ts` | Snapshot of the open form or pop-up sent to the server |
| `po-app/src/lib/ai-agent-form-intent.ts` and `api-server/src/lib/ai-agent-form-intent.ts` | Decides what a sentence means on an open form (answer, change another field, save, cancel). **Keep both copies the same.** |
| `api-server/src/lib/ai-agent-form-session.ts` | Server form session: which field is being asked, what is filled |
| `po-app/src/lib/ai-agent-guided-employee.ts` | Step-by-step New Employee questions and spoken field names |
| `po-app/src/lib/ai-agent-screen-actions.ts` | Opens a list row by name/ID; presses visible buttons |
| `po-app/src/lib/ai-agent-ui.ts` | Pickers ("Pick from customers / vendors / stock") |
| `po-app/src/lib/ai-agent-nav.ts` | Page list used for navigation |
| `api-server/src/lib/ai-agent-conversation-log.ts` | Saved chat history |
| `po-app/src/main.tsx` | Reloads the page once when an old app file is missing after a deploy |

In `agent-panel.tsx`, `matchQuickNavigateInner` holds the "create …" → page rules and `matchSidebarFolder` handles sidebar menus.

### 25.10 AI integration

```ts
@workspace/integrations-openai-ai-server
```

Provides chat completion streaming, speech-to-text, and server TTS helpers. Do not hardcode API keys.
Configure the assistant with `AI_API_URL` and `AI_API_KEY`; set `AI_MODEL` only when the gateway does not report its available models. Legacy `VEDA_GATEWAY_URL`, `VEDA_API_KEY`, and model variable names remain supported.

---

## 26. How the backend tool system is organized

A Veda tool has two required halves in `agent.ts`:

1. **Definition** in `AGENT_TOOLS` — tells the AI the tool exists and its parameters.
2. **Implementation** in `executeTool` — performs the real work.

| Missing part | What happens |
|---|---|
| Missing `AGENT_TOOLS` definition | The AI does not know it can choose the tool |
| Missing `executeTool` case | The server returns `Unknown tool` |

Names must match exactly. Always scope DB queries with `eq(table.companyId, companyId)`.

---

## 27. Procedure for adding a new Veda capability

1. Decide read vs write, permissions, confirmation, and expected result.
2. Find the existing BizOne API/business logic — prefer shared logic over a weaker Veda-only copy.
3. Add the tool to `AGENT_TOOLS`.
4. Add the matching `case` in `executeTool` with company scoping and permission checks.
5. Update `systemPrompt` with when/how to use the tool.
6. Add frontend handling only if needed (`navigate` / `fill_form` / `trigger_email` / new event).
7. Add a progress label to `TOOL_LABELS` in `agent-panel.tsx`.
8. Add route/prefill support if navigating to a new page.
9. Test admin / accountant / restricted user and Company A vs Company B.
10. Test error cases (missing args, wrong status, empty search, abort).

---

## 28. “I want to change X” — exact file to edit

| Desired change | Primary file |
|---|---|
| Personality / response rules | `agent.ts` → `systemPrompt` |
| Confirmation rules | `agent.ts` → tool descriptions + `systemPrompt` + write validation |
| New AI tool | `agent.ts` → `AGENT_TOOLS` + `executeTool` |
| Search behaviour | `agent.ts` → matching `executeTool` case |
| Financial stats | `agent.ts` → `periodStartDate` + `getFinancialStats` |
| Allowed navigation paths | `agent.ts` → `navigateTo` description |
| Browser navigation / prefill | `agent-panel.tsx` → `handleNavigate` / `storeVedaPrefill` |
| Navigation labels | `agent-panel.tsx` → `PATH_LABELS` |
| Progress labels | `agent-panel.tsx` → `TOOL_LABELS` |
| Suggested prompts | `agent-panel.tsx` → `SUGGESTIONS` |
| Panel UI | `agent-panel.tsx` |
| Where Veda mounts | `shell.tsx` |
| Form filling | Target page + `useAiAgentFormFill.ts` |
| Transcription | `agent.ts` → `/agent/transcribe` |
| Spoken replies, wake word, interruption | `ai-agent-voice-runtime.ts` (`speakText`, `splitForSpeech`) + `ai-agent-echo-guard.ts` |
| Chat history | `ai-agent-conversation-log.ts` + `/agent/history` in `agent.ts` |
| Value checks (dates, amounts, emails) | `ai-agent-field-value.ts` |
| "Create …" opens which page | `agent-panel.tsx` → `matchQuickNavigateInner` |
| Pop-up save / close | `useAiAgentFormActions.ts` |
| Pickers | `ai-agent-ui.ts` |
| Open a row / press a button | `ai-agent-screen-actions.ts` |
| Database column changes | `api-server/src/migrate-drizzle-columns.ts` + `lib/db/src/schema/` |
| Tool RBAC | `agent-rbac.ts` |

---

## 29. How streamed events connect backend and frontend

| Event | Backend meaning | Frontend action |
|---|---|---|
| `text` | Piece of written answer | Append to assistant message |
| `tool_call` | Tool selected | Show progress label |
| `navigate` | Open a BizOne route | Store optional prefill and navigate |
| `fill_form` | Change current form values | Dispatch `veda:fill-form` |
| `trigger_email` | Prepare document email | Store recipients and open email flow |
| `error` | Failure | Show error message |
| `done` | Stream complete | Stop reading |

---

## 30. Local developer verification

From the `BizOne_SG` repository root:

```bash
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/po-app run typecheck
git diff --check
```

Restart:

```text
artifacts/api-server: API Server
artifacts/po-app: web
```

Then verify chat, navigation, form fill, company scoping, and permissions.

---

## 31. Minimum manual test list after every Veda change

- Chat streams into the panel.
- Search known / unknown customer and known invoice number.
- Open a list page and a specific document; try a denied module.
- Form fill changes visible values but does not silently save.
- Prefill reaches the correct new form and does not leak to the next form.
- Create draft, confirm number and company ownership; test missing confirmation.
- Voice transcript + spoken reply stop.
- Company A vs Company B isolation.
- Admin / accountant / restricted user write permissions.

---

## 32. Developer warning list

Do not:

- hardcode AI keys;
- remove `companyId` filters;
- trust an ID from the AI without checking company ownership;
- rely only on frontend route permissions for writes;
- let prompt wording be the only protection for destructive actions;
- add a tool definition without an execution case (or the reverse);
- return full database records when a small safe result is enough;
- leave `window.__vedaPrefill` / `__ariaPrefill` uncleared;
- assume all forms use the same field names;
- duplicate normal BizOne business logic with weaker Veda-only logic;
- treat browser memory as permanent business history;
- change unrelated document pages when fixing Veda — keep Veda changes in agent files unless a page must explicitly opt in.

---

## 33. Deploying Veda updates on the server (Plesk)

Do these steps in this order every time:

1. Pull the latest code.
2. Rebuild both apps: `po-app` and `api-server`.
3. Run the database update:

   ```bash
   npm run migrate:production
   ```

4. Restart the API server straight away.
5. Open BizOne and hard-refresh the browser once.

### Why the order matters

The database update can add or remove columns. If the old server keeps running after the update, pages that use those tables can show error 500 until the restart.

### Database changes made so far

| Change | What happens |
|---|---|
| New `companies` columns (domain, business type, slug, database name, logo) | Added. Missing columns caused `/api/settings` 500 errors. |
| `vouchers.proof_data` and `vouchers.proof_mime_type` removed | Nothing used them any more. Any old proof is first copied into voucher attachments (named "proof"), then the two columns are dropped. Runs once per company database; does nothing after that. |

### After deploying, the server also

- answers a missing app file with "not found" instead of the BizOne page, so the browser reloads cleanly;
- tells browsers not to keep an old copy of the BizOne start page.

---

## Final rule

Veda is an assistant, not the final approver.

Use Veda to:

- find;
- explain;
- open;
- prepare;
- prefill;
- speed up work.

Use a responsible human to:

- verify;
- save;
- confirm;
- void;
- mark paid;
- send.
