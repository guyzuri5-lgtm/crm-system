import { NextRequest, NextResponse } from "next/server";
import { verifyMetaChallenge, verifyMetaSignature } from "@/lib/meta-webhook";
import { markFailed, recordIncoming } from "@/lib/webhook-inbox";
import { parseInstagramWebhook } from "@/lib/instagram/pure/parse";
import { ingestEvent } from "@/lib/instagram/dm";

/**
 * /api/webhooks/instagram — הודעות אינסטגרם (DM ותגובות לסטורי).
 *
 * מוגדר באפליקציה whtsp-leads ← Webhooks ← Instagram, עם השדה messages.
 * Verify token = META_LEADS_VERIFY_TOKEN (אותו אחד של הלידים: אותה אפליקציה).
 *
 * כמו שני ה-webhooks האחרים של מטא: GET לאימות, POST חתום, ותמיד 200 אחרי
 * שהחתימה עברה — מטא חוזרת על webhook שלא נענה ב-200.
 *
 * בשונה מהלידים, payload נשמר ב-webhook_inbox רק כשהעיבוד נכשל. כל הודעה
 * כבר נשמרת עם ה-raw שלה ב-ig_messages, ועותק שני של כל DM היה מנפח את
 * המסד (והתעבורה) בלי סיבה.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const challenge = verifyMetaChallenge(request.nextUrl.searchParams, process.env.META_LEADS_VERIFY_TOKEN);
  if (challenge === null) return NextResponse.json({ error: "verification failed" }, { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const secret = process.env.META_APP_SECRET || process.env.WHATSAPP_APP_SECRET;
  if (!verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const failures: string[] = [];
  let saved = 0;
  for (const event of parseInstagramWebhook(payload)) {
    try {
      if ((await ingestEvent(event)) === "saved") saved++;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(reason);
      console.error("[instagram] שמירת הודעה נכשלה:", reason);
    }
  }

  if (failures.length) {
    const id = await recordIncoming("instagram", payload);
    await markFailed(id, failures.join(" | "));
  }

  return NextResponse.json({ ok: true, saved, failed: failures.length });
}
