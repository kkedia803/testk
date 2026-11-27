import { getDocumentProxy } from "unpdf";

/** First-page text of a PDF for classification. Returns '' when unreadable or image-only. */
export async function extractPdfTextForClassify(bytes: Buffer): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const page = await pdf.getPage(1);
    const tc = await page.getTextContent();
    return (tc.items as Array<{ str: string }>).map((i) => i.str).join(" ");
  } catch {
    return "";
  }
}
