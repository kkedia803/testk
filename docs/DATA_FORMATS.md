# Data formats (all simulated look-alikes)

Official Swiggy and Zomato payout layouts are not public, and Tally exports vary by version and report options. The generator
(`scripts/gen/writers.ts`) writes plausible layouts and the parsers detect headers by synonyms (`lib/parsers/header-detect.ts`). To adapt to a real export,
add the real header to the relevant synonym list in `lib/parsers/*`.

| File | Format | Key columns | Canonical type |
| --- | --- | --- | --- |
| Tally Day Book | XLSX | `Date, Particulars, Vch Type, Vch No., Debit Amount, Credit Amount, Narration, Cost Centre, Bill Ref, Party GSTIN`. A voucher header row carries the date; indented ledger rows follow. | `LedgerEntry` |
| Tally bank ledger | CSV | `Ledger: <name>` preamble, then `Date, Particulars, Vch Type, Vch No., Debit, Credit, Balance` | `LedgerEntry` (de-duplicated against the Day Book by voucher type + number) |
| Swiggy payout | XLSX | `Summary` sheet (restaurant id, cycle, payout date, UTR) + `Order Level` sheet (Order ID, Item Total, Commission %, Commission, GST on Commission, Payment Collection Charges, TDS u/s 194O, Net Payable, Payout Cycle ...) | `SettlementRecord` |
| Zomato settlement | CSV | `Res ID, Order ID, Order Date Time, Settlement Week, Payout Date, UTR Number, Subtotal, Commission Rate, Commission Value, Payment Gateway Fee, Tax on Service & Commission, TDS 194O, Net Settlement Amount ...` | `SettlementRecord` |
| Bank statement | CSV / XLSX | preamble lines, then `Date, Narration, Chq./Ref.No., Value Dt, Withdrawal Amt., Deposit Amt., Closing Balance`. Aggregator credits are recognised from the narration. | `BankTxn` |
| GSTR-2B | XLSX | `B2B` sheet with a two-row header (`GSTIN of supplier`, `Invoice details` > number/date/value, `Taxable Value`, `Tax Amount` > IGST/CGST/SGST, `ITC Availability`) | `GstInvoice` |
| Vendor statement | XLSX, PDF (text layer), JPG/PNG | varies by vendor: Date, doc number, debit/credit or bill amount/receipt, balance. PDFs are rebuilt from text positions. | `VendorInvoice` |

## Settlement arithmetic (as simulated)

```
base       = item total + packaging - restaurant discount
commission = base x commission rate           (Swiggy 22%, Zomato 20%)
GST on fees = 18% x (commission + payment charges + platform fee)
net        = base - commission - GST on fees - payment charges - platform fee - ad spend - penalties - refunds - TDS - TCS
```

TDS u/s 194O is configured at 0.1% of base; TCS at 0%. Public guidance on both rates conflicts, so they are settings (`lib/config/rules-config.ts`).
The 5% GST on delivery orders is paid by the platform under Sec 9(5) and is informational only.

## Settlement calendar

ISO weeks (Mon-Sun). Swiggy pays on the Wednesday after the cycle, Zomato on the Thursday. Week 40 is truncated (1-4 Oct) and week 44 runs 26-31 Oct; its payouts
(4 and 5 Nov) fall after the bank statement and are reported as *expected* "in transit" items.
