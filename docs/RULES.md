# Finance rules

The registry lives in `lib/engine/rules/registry.ts`. Each rule has an id, description, severity, impact kind, parameters, a pure `check(facts)` function and examples.
`tests/rules.test.ts` runs every example (and the `/rules` page runs the same ones in the browser).

| Id | Exception type | Fires when |
| --- | --- | --- |
| R-V01 | VENDOR_DUPLICATE_BILL | the same vendor bill reference is booked more than once |
| R-V02 | VENDOR_INVOICE_MISSING_IN_BOOKS | a statement invoice has no Tally purchase |
| R-V03 | BOOKS_INVOICE_MISSING_IN_VENDOR | a Tally purchase in the period is not on the statement |
| R-V04 | VENDOR_AMOUNT_MISMATCH | matched document differs by more than ₹1 (low severity under ₹100; transpositions called out) |
| R-V05 | VENDOR_PAYMENT_NOT_ACKNOWLEDGED | a Tally payment is not on the vendor statement |
| R-V06 | VENDOR_CREDIT_NOT_IN_BOOKS | a statement credit note / payment is not in Tally |
| R-A01 | AGG_SHORT_PAYMENT / AGG_EXCESS_PAYMENT | bank credit differs from the report's net payout |
| R-A02 | AGG_EXCESS_COMMISSION | order commission rate exceeds the contract rate by more than 0.05 pp |
| R-A03 | AGG_TDS_RATE | TDS deducted differs from the configured rate on gross value |
| R-A04 | AGG_REFUND_ON_DELIVERED | a delivered order carries a refund deduction |
| R-A05 | AGG_DUPLICATE_ORDER | an order id appears twice in a report |
| R-A06 | AGG_PAYOUT_DELAYED | credit arrives more than 2 days after the expected payout date |
| R-A07 | AGG_PAYOUT_IN_TRANSIT | payout due after the statement period (marked expected) |
| R-A08 | AGG_PAYOUT_MISSING | payout due in the period but no credit |
| R-A09 | AGG_SETTLEMENT_ARITHMETIC | net does not equal gross minus listed deductions |
| R-A10 | BOOKS_SETTLEMENT_MISMATCH | Tally weekly journal differs from the report |
| R-B01..B04 | BANK_CREDIT_NOT_IN_BOOKS, BOOKS_RECEIPT_NOT_IN_BANK, BOOKS_BANK_AMOUNT_MISMATCH, BANK_DEBIT_NOT_IN_BOOKS, BOOKS_PAYMENT_NOT_IN_BANK | bank and Tally vouchers disagree |
| R-G01 | GST_ITC_MISSING_IN_2B | input GST booked but supplier invoice absent from GSTR-2B |
| R-G02 | GST_2B_NOT_IN_BOOKS | GSTR-2B invoice not booked (high above ₹10,000) |
| R-G03 | GST_VALUE_MISMATCH | taxable value or tax differs by more than ₹1 |
| R-G04 | GST_INVOICE_NO_SUGGESTED | same GSTIN and amounts but different invoice number |
| R-G05 | GST_INVALID_GSTIN | GSTIN fails format or check-digit validation |
| R-T01 | (meta) | differences within the ₹1 tolerance raise nothing |

**Priority** = rupee impact × severity weight (critical 4, high 3, medium 2, low 1) × (1 + min(age, 60) / 30). Exceptions of ₹50,000 or more that are recoverable or cash-at-risk are raised to critical.
**Cash at risk** = recoverable + GST ITC at risk + cash at risk, for open items.
