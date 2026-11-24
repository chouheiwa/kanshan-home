// 提交一份工厂回价：业主在工作台填 / 贴微信回复，或工厂凭询价单 token 在线填写，都走这里。
import { updateDesign } from "./store";
import { parseQuoteReply } from "./quoteParse";
import { validateQuote } from "./quotes";
import type { Rfq } from "./rfq";
import type { Design, FactoryQuote } from "./types";

export class QuoteInputError extends Error {
  constructor(message: string, readonly status: number, readonly parser?: string) {
    super(message);
  }
}

export async function submitQuote(
  designId: string,
  rfq: Rfq,
  input: Record<string, unknown>,
  mode: "form" | "text",
  opts: { allowRevision?: boolean } = {},
): Promise<{ design: Design; quote: FactoryQuote; parser: "form" | "llm" | "rules" } | null> {
  let raw = input;
  let parser: "form" | "llm" | "rules" = "form";
  if (mode === "text") {
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 8000) throw new QuoteInputError("Paste the reply (up to 8000 characters).", 400);
    ({ raw, parser } = await parseQuoteReply(input.text, rfq));
  }
  let quote: FactoryQuote;
  try {
    quote = validateQuote(raw, rfq, mode);
  } catch (e) {
    throw new QuoteInputError((e as Error).message, 422, parser);
  }
  let savedQuote = quote;
  const design = await updateDesign(designId, (x) => {
    const prev = (x.quotes ?? []).find((q) => q.rfqNo === rfq.no);
    if (prev?.accepted && !opts.allowRevision) {
      throw new QuoteInputError("业主已采用此报价，如需修改请先点击「解锁修订」确认。", 409, parser);
    }
    const next: FactoryQuote = {
      ...quote,
      revision: prev ? (prev.revision ?? 1) + 1 : 1,
      ...(prev?.accepted ? { accepted: false, needsReconfirm: true } : {}),
    };
    savedQuote = next;
    return { ...x, quotes: [...(x.quotes ?? []).filter((q) => q.rfqNo !== rfq.no), next] };
  });
  return design ? { design, quote: savedQuote, parser } : null;
}
