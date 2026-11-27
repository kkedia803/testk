import { fmtDateShort } from "../domain/dates";
import { formatINR } from "../domain/format";
import type { ExceptionType, Paise, RecommendedAction } from "../domain/types";

export type Vars = Record<string, string | number>;
const s = (v: Vars, k: string) => String(v[k] ?? "");
const inr = (v: Vars, k: string) => formatINR(Number(v[k] ?? 0) as Paise);

/** Recommended-action templates (FR-21). `vars` come from the rule hit. */
export function actionFor(type: ExceptionType, v: Vars, gstr3bDue: string): RecommendedAction {
  const gstDue = `before GSTR-3B for Oct 2026 (${fmtDateShort(gstr3bDue)})`;
  switch (type) {
    case "VENDOR_DUPLICATE_BILL":
      return { summary: `Reverse duplicate entry ${s(v, "vchNo2")} for ${s(v, "vendor")} invoice ${s(v, "inv")}; hold payment of ${inr(v, "amt")} until fixed`, owner: "accountant",
        steps: [`In Tally, cancel or delete voucher ${s(v, "vchNo2")} (the second booking of ${s(v, "inv")}).`, `Check whether the bill was paid twice and ask ${s(v, "vendor")} for a refund or credit note if so.`, "Re-run reconciliation to confirm the vendor statement now matches."] };
    case "VENDOR_INVOICE_MISSING_IN_BOOKS":
      return { summary: `Get invoice ${s(v, "inv")} from ${s(v, "vendor")} and book it in Tally for ${s(v, "outlet")}; claim ITC if it is in GSTR-2B`, owner: "accountant",
        steps: [`Request the original bill ${s(v, "inv")} (${inr(v, "amt")}) from ${s(v, "vendor")}.`, `Book a purchase voucher for ${s(v, "outlet")} with the correct GST split.`, "If the invoice appears in GSTR-2B, ITC becomes claimable once booked."], dueHint: `Book ${gstDue}` };
    case "BOOKS_INVOICE_MISSING_IN_VENDOR":
      return { summary: `Ask ${s(v, "vendor")} to confirm invoice ${s(v, "inv")}; it is not on their statement`, owner: "analyst",
        steps: ["Check whether the bill was issued under another number or date.", "Ask the vendor to add it to their ledger, or reverse the booking if it is not theirs."],
        draftMessage: `Hi ${s(v, "vendor")} team, our books show invoice ${s(v, "inv")} for ${inr(v, "amt")} but it is missing from your October statement. Could you please confirm and share an updated statement?` };
    case "VENDOR_AMOUNT_MISMATCH":
      return { summary: `Correct ${s(v, "inv")} to ${inr(v, "vendorAmt")} (books show ${inr(v, "booksAmt")})${v.transposition ? "; likely digit transposition" : ""}`, owner: "accountant",
        steps: [`Compare the original bill with the Tally voucher for ${s(v, "vendor")}.`, `Edit the voucher so the total matches the bill (${inr(v, "vendorAmt")}), including the right GST rate.`, ...(v.lowConf ? ["The vendor figure came from low-confidence extraction. Check the source document first."] : [])] };
    case "VENDOR_PAYMENT_NOT_ACKNOWLEDGED":
      return { summary: `Send ${s(v, "vendor")} the UTR ${s(v, "utr")} for ${inr(v, "amt")} paid on ${s(v, "date")}; ask them to update their ledger`, owner: "analyst",
        steps: ["Share the payment proof with the vendor.", "Ask for a corrected statement showing the receipt."],
        draftMessage: `Hi ${s(v, "vendor")} team, we paid ${inr(v, "amt")} on ${s(v, "date")} via NEFT (UTR ${s(v, "utr")}). This is not reflected on your statement. Please confirm receipt and share an updated statement.` };
    case "VENDOR_CREDIT_NOT_IN_BOOKS":
      return { summary: `Book ${s(v, "cn") || "the credit"} for ${inr(v, "amt")}; deduct it from the next payment to ${s(v, "vendor")}`, owner: "accountant",
        steps: [`Pass a debit note in Tally against ${s(v, "vendor")} for ${inr(v, "amt")}.`, "Adjust the next payment to the vendor accordingly."] };
    case "AGG_SHORT_PAYMENT":
      return { summary: `Raise a payout dispute with ${s(v, "platform")} for ${s(v, "cycle")}: short by ${inr(v, "amt")}`, owner: "founder", dueHint: "Raise this week; dispute windows are limited",
        steps: [`Open a payout ticket in the ${s(v, "platform")} partner portal for ${s(v, "cycle")}.`, `Attach the settlement report (net ${inr(v, "net")}) and the bank credit (${inr(v, "credited")}).`, "Track the ticket and book the recovery when it arrives."],
        draftMessage: `Subject: Short payment for ${s(v, "cycle")} (UTR ${s(v, "utr")})\n\nThe settlement report shows a net payout of ${inr(v, "net")} but only ${inr(v, "credited")} was credited. Please reconcile and release the balance of ${inr(v, "amt")}.` };
    case "AGG_EXCESS_PAYMENT":
      return { summary: `${s(v, "platform")} paid ${inr(v, "amt")} more than the report for ${s(v, "cycle")}; expect a clawback`, owner: "analyst", steps: ["Confirm with the platform whether the excess is an advance or an error.", "Keep the amount as a payable until adjusted."] };
    case "AGG_EXCESS_COMMISSION":
      return { summary: `Dispute commission at ${s(v, "actual")} vs contract ${s(v, "contract")} for ${s(v, "cycle")}; claim ${inr(v, "amt")}`, owner: "founder", dueHint: "Raise this week; dispute windows are limited",
        steps: ["Check the contract / offer letter for the commission slab.", `Raise a commission dispute with ${s(v, "platform")} for ${s(v, "cycle")}.`, "Ask for a corrected settlement and a revised tax invoice."],
        draftMessage: `Subject: Commission charged above agreed rate (${s(v, "cycle")})\n\nOrders in ${s(v, "cycle")} were charged ${s(v, "actual")} commission against our agreed ${s(v, "contract")}. Please correct this and refund ${inr(v, "amt")} (commission plus GST).` };
    case "AGG_TDS_RATE":
      return { summary: `Ask ${s(v, "platform")} to correct TDS u/s 194O for ${s(v, "cycle")} (${s(v, "actual")} vs ${s(v, "expected")}); check Form 26AS`, owner: "accountant",
        steps: ["Verify the applicable TDS rate with your CA (public guidance on the rate is conflicting).", "Check Form 26AS for the TDS actually reported.", `Ask ${s(v, "platform")} for a corrected deduction or refund of ${inr(v, "amt")}.`] };
    case "AGG_REFUND_ON_DELIVERED":
      return { summary: `Contest refunds on ${s(v, "n")} delivered orders (${s(v, "orders")}) worth ${inr(v, "amt")}`, owner: "analyst", dueHint: "Raise this week; dispute windows are limited",
        steps: ["Review the refunded orders in the platform dashboard.", "Raise a dispute where the order was delivered and the refund is not justified."],
        draftMessage: `Subject: Refund deductions on delivered orders (${s(v, "cycle")})\n\nThe following delivered orders carry refund deductions: ${s(v, "orders")}. Please share the refund reason or reverse ${inr(v, "amt")}.` };
    case "AGG_DUPLICATE_ORDER":
      return { summary: `Confirm with ${s(v, "platform")} whether order ${s(v, "orderId")} was paid twice; expect a clawback of ${inr(v, "amt")}`, owner: "analyst",
        steps: ["Check the order in the platform dashboard.", "Hold the amount aside; a duplicate line is usually reversed in a later cycle."] };
    case "AGG_PAYOUT_DELAYED":
      return { summary: `Payout for ${s(v, "cycle")} arrived ${s(v, "days")} days after the expected date; track the SLA and escalate if it repeats`, owner: "analyst", steps: ["Note the delay against the platform's payout SLA.", "Escalate to the account manager if this recurs."] };
    case "AGG_PAYOUT_IN_TRANSIT":
      return { summary: `Expected on ${s(v, "date")}; carry ${inr(v, "amt")} as a receivable into next month`, owner: "analyst", steps: ["No action needed. Confirm the credit in the November statement."] };
    case "AGG_PAYOUT_MISSING":
      return { summary: `No bank credit for ${s(v, "cycle")} (${inr(v, "amt")}) although it was due on ${s(v, "date")}`, owner: "founder", steps: ["Check the platform payout status and bank account details.", "Raise a ticket if the payout shows as released."] };
    case "AGG_SETTLEMENT_ARITHMETIC":
      return { summary: `Settlement lines in ${s(v, "cycle")} do not add up (${inr(v, "amt")} difference)`, owner: "analyst", steps: ["Re-download the report and re-check the deductions.", "Raise a query with the platform if the file is unchanged."] };
    case "BOOKS_SETTLEMENT_MISMATCH":
      return { summary: `Tally journal for ${s(v, "cycle")} differs from the settlement report by ${inr(v, "amt")}`, owner: "accountant", steps: ["Compare the journal with the report totals.", "Correct the journal so gross sales and net receivable match."] };
    case "BANK_CREDIT_NOT_IN_BOOKS":
      return { summary: `Pass a receipt voucher in Tally for ${inr(v, "amt")} from ${s(v, "party")}${v.utr ? ` (UTR ${s(v, "utr")})` : ""}`, owner: "accountant", steps: ["Identify what the credit is for (settlement, customer, refund).", "Pass the receipt against the right ledger and outlet."] };
    case "BOOKS_RECEIPT_NOT_IN_BANK":
      return { summary: `Receipt ${s(v, "vch")} for ${inr(v, "amt")} has no bank credit; verify immediately or reverse the entry`, owner: "founder", dueHint: "Verify before month close",
        steps: ["Check the bank statement and the platform payout status.", "If no money was received, reverse the receipt and restore the receivable."] };
    case "BOOKS_BANK_AMOUNT_MISMATCH":
      return { summary: `Correct receipt ${s(v, "vch")} from ${inr(v, "booksAmt")} to ${inr(v, "bankAmt")}`, owner: "accountant", steps: ["Edit the receipt voucher to the amount credited by the bank.", "Check for a digit transposition in the original entry."] };
    case "BANK_DEBIT_NOT_IN_BOOKS":
      return { summary: `Pass a payment voucher for ${inr(v, "amt")} (${s(v, "narration")})`, owner: "accountant", steps: ["Identify the payee and purpose.", "Pass the payment voucher in Tally."] };
    case "BOOKS_PAYMENT_NOT_IN_BANK":
      return { summary: `Payment ${s(v, "vch")} for ${inr(v, "amt")} is not in the bank statement`, owner: "accountant", steps: ["Check whether the payment cleared or was made from another account.", "Correct or reverse the voucher."] };
    case "GST_ITC_MISSING_IN_2B":
      return { summary: `Hold ITC ${inr(v, "amt")} on ${s(v, "inv")}; ask ${s(v, "vendor")} to file GSTR-1 ${gstDue}; consider holding payment`, owner: "founder", dueHint: `Before ${fmtDateShort(gstr3bDue)}`,
        steps: ["Do not claim this ITC in GSTR-3B until it appears in GSTR-2B.", `Ask ${s(v, "vendor")} to file or amend their GSTR-1.`, "Consider holding the pending payment until they do."],
        draftMessage: `Hi ${s(v, "vendor")} team, your invoice ${s(v, "inv")} (GST ${inr(v, "amt")}) is not reflecting in our GSTR-2B for October 2026. Please file or amend your GSTR-1 so we can claim input credit. Thanks.` };
    case "GST_2B_NOT_IN_BOOKS":
      return { summary: `Book ${s(v, "inv")} from ${s(v, "supplier")} with input GST ${inr(v, "amt")} to claim ITC`, owner: "accountant", dueHint: `Book ${gstDue}`,
        steps: ["Get the invoice and book it in Tally with the GST split shown in GSTR-2B.", "Claim the ITC in GSTR-3B for October 2026."] };
    case "GST_VALUE_MISMATCH":
      return { summary: `Tax on ${s(v, "inv")} differs (books ${inr(v, "booksTax")}, 2B ${inr(v, "twoBTax")}); get the correct invoice and align the books`, owner: "accountant", dueHint: `Fix ${gstDue}`,
        steps: ["Check the invoice for the correct GST rate.", "Update the Tally voucher to match, or ask the vendor to amend their GSTR-1."] };
    case "GST_INVOICE_NO_SUGGESTED":
      return { summary: `Change bill ref ${s(v, "booksNo")} to ${s(v, "gstNo")} in Tally so ITC matching works`, owner: "accountant", steps: ["Edit the bill reference in the Tally voucher to the invoice number printed on the invoice."] };
    case "GST_INVALID_GSTIN":
      return { summary: `GSTIN ${s(v, "gstin")} on ${s(v, "party")} looks invalid`, owner: "accountant", steps: ["Verify the GSTIN on the GST portal and correct the party master."] };
  }
}
