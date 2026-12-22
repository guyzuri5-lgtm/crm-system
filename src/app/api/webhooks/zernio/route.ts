import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { markFailed, recordIncoming } from "@/lib/webhook-inbox";
import { parseZernioWebhook } from "@/lib/instagram/pure/zernio";
import { ingestComment, ingestEvent } from "@/lib/instagram/dm";

/**
 * /api/webhooks/zernio — הודעות ותגובות מאינסטגרם, דרך Zernio.
 *
 * Zernio כבר מחובר לחשבון לצורך הפרסום, ויש לו מול מטא את ההרשאה המתקדמת
 * שתגובות דורשות. לכן אין כאן טוקן של מטא ואין App Review.
 *
 * חתימה: X-Zernio-Signature = HMAC-SHA256 (hex) של הגוף הגולמי, עם
 * ZERNIO_WEBHOOK_SECRET. צריך לענות תוך 5 שניות; אחרת Zernio שולח שוב,
 * והמזהים הייחודיים מונעים התראה כפולה.
 */
export const dynamic = "force-dynamic";

function validSignature(raw: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.trim().toLowerCase());
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("x-zernio-signature"), process.env.ZERNIO_WEBHOOK_SECRET?.trim())) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = parseZernioWebhook(payload);
  if (!parsed) return NextResponse.json({ ok: true, result: "ignored" });

  try {
    const result = parsed.type === "comment" ? await ingestComment(parsed.comment) : await ingestEvent(parsed.event);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error("[zernio] קליטה נכשלה:", reason);
    const id = await recordIncoming("instagram", payload);
    await markFailed(id, reason);
    // לא נשמר גם בתיבה = המסד לא זמין. 500 גורם ל-Zernio לנסות שוב מאוחר יותר.
    return NextResponse.json({ ok: false }, { status: id ? 200 : 500 });
  }
}
