import type { IncomingMessage, ServerResponse } from 'node:http';

interface AnalyzeKycBody {
  idFrontDataUrl?: string;
  selfieDataUrl?: string;
  inputName?: string;
  nationalIdNumber?: string;
  usedLiveCamera?: boolean;
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<AnalyzeKycBody> {
  if (req.body && typeof req.body === 'object') {
    return req.body as AnalyzeKycBody;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as AnalyzeKycBody) : {};
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function normalizeArabicNameServer(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064Aa-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

function compareNamesServer(inputName: string, cardName: string): { matched: boolean; ratio: number } {
  const a = normalizeArabicNameServer(inputName);
  const b = normalizeArabicNameServer(cardName);
  if (!a || !b) return { matched: false, ratio: 0 };
  if (a === b) return { matched: true, ratio: 1 };

  const aTokens = a.split(' ').filter((t) => t.length >= 2);
  const bTokens = b.split(' ').filter((t) => t.length >= 2);
  if (aTokens.length === 0 || bTokens.length === 0) return { matched: false, ratio: 0 };

  const bSet = new Set(bTokens);
  let hits = 0;
  aTokens.forEach((tok) => {
    if (bSet.has(tok)) hits += 1;
  });
  const ratio = Number((hits / Math.max(aTokens.length, bTokens.length)).toFixed(2));
  const firstTwoMatch =
    aTokens.length >= 2 &&
    bTokens.length >= 2 &&
    aTokens[0] === bTokens[0] &&
    aTokens[1] === bTokens[1];
  return { matched: ratio >= 0.7 || (firstTwoMatch && hits >= 2), ratio };
}

function parseDataUrlParts(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const inputName = String(body.inputName || '').trim();
    const nationalIdNumber = String(body.nationalIdNumber || '').replace(/\D/g, '');
    const usedLiveCamera = Boolean(body.usedLiveCamera);

    const apiKey = (
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.GOOGLE_GEMINI_API_KEY ||
      ''
    ).trim();
    const idParts = parseDataUrlParts(body.idFrontDataUrl);
    const selfieParts = parseDataUrlParts(body.selfieDataUrl);

    if (!apiKey || !idParts) {
      return sendJson(res, 200, {
        ocrAvailable: false,
        isRealEgyptianId: false,
        extractedName: '',
        extractedNationalId: '',
        nameMatched: false,
        nameMatchRatio: 0,
        nationalIdMatched: false,
        faceMatchScore: 0,
        autoApproved: false,
        recommendedStatus: 'pending_review',
        reasonAr: !apiKey
          ? 'تم حفظ مستنداتك وصورة التحقق بنجاح — يُحال الطلب للمراجعة اليدوية من الإدارة لعدم ضبط مفتاح GEMINI_API_KEY في إعدادات الخادم.'
          : 'تعذر قراءة بيانات البطاقة آلياً — يُحال الطلب للمراجعة اليدوية من الإدارة.',
        reasonEn:
          'Documents saved successfully and queued for admin review (automatic ID OCR unavailable).',
      });
    }

    const parts: Array<Record<string, unknown>> = [
      {
        text: `You are an Egyptian National ID KYC verification inspector.
Analyze the provided Egyptian National ID front image${selfieParts ? ' and live selfie image' : ''}.
Return STRICT JSON only (no markdown):
{
  "isRealEgyptianId": boolean,
  "extractedName": string,
  "extractedNationalId": string,
  "faceMatchScore": number
}
Rules:
- "isRealEgyptianId": true ONLY if the first image clearly shows an authentic Egyptian National ID card (not blank, cartoon, random photo, or blurry).
- "extractedName": Full Arabic name printed on the ID card (empty string if unreadable).
- "extractedNationalId": 14-digit Arabic/English ID number converted to English digits (empty string if unreadable).
- "faceMatchScore": 0 to 100 comparing the face on the ID card with the live selfie (0 if no selfie or faces do not match or photo is fake).`,
      },
      { inlineData: idParts },
    ];
    if (selfieParts) {
      parts.push({ inlineData: selfieParts });
    }

    const callGemini = async (modelName: string) =>
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

    let geminiRes = await callGemini('gemini-2.5-flash');
    if (!geminiRes.ok && (geminiRes.status === 404 || geminiRes.status === 400)) {
      geminiRes = await callGemini('gemini-2.0-flash');
    }

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text().catch(() => '');
      console.warn('[api/kyc/analyze] Gemini error:', geminiRes.status, errBody.slice(0, 300));
      const detailReasonAr =
        geminiRes.status === 401 || geminiRes.status === 403
          ? 'مفتاح خدمة القراءة الآلية (GEMINI_API_KEY) غير صالح أو مقيد الصلاحيات — يُحال الطلب للمراجعة اليدوية.'
          : geminiRes.status === 429
            ? 'تم تجاوز الحد اللحظي لخدمة القراءة الآلية — تم توجيه الطلب للمراجعة اليدوية.'
            : `تعذر الاتصال بخدمة القراءة الآلية (رمز ${geminiRes.status}) — تم توجيه الطلب للمراجعة اليدوية من الإدارة.`;
      return sendJson(res, 200, {
        ocrAvailable: false,
        isRealEgyptianId: false,
        extractedName: '',
        extractedNationalId: '',
        nameMatched: false,
        nameMatchRatio: 0,
        nationalIdMatched: false,
        faceMatchScore: 0,
        autoApproved: false,
        recommendedStatus: 'pending_review',
        reasonAr: detailReasonAr,
        reasonEn: `Queued for manual admin review (OCR HTTP ${geminiRes.status}).`,
      });
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = (geminiJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(rawText) as {
      isRealEgyptianId?: boolean;
      extractedName?: string;
      extractedNationalId?: string;
      faceMatchScore?: number;
    };

    const extractedName = String(parsed.extractedName || '').trim();
    const extractedIdDigits = String(parsed.extractedNationalId || '').replace(/\D/g, '');
    const isRealId = Boolean(parsed.isRealEgyptianId);
    const nameComp = compareNamesServer(inputName, extractedName);
    const nationalIdMatched =
      Boolean(extractedIdDigits) && extractedIdDigits === nationalIdNumber;
    const faceScore = Math.max(0, Math.min(100, Number(parsed.faceMatchScore) || 0));

    const autoApproved =
      isRealId &&
      usedLiveCamera &&
      nameComp.matched &&
      nationalIdMatched &&
      faceScore >= 75;

    let reasonAr = 'تم التحقق الآلي من البطاقة ومطابقة الرقم القومي والاسم والوجه بنجاح ✓';
    let reasonEn = 'ID card, 14-digit National ID, name match, and facial comparison passed automatically.';

    if (!isRealId) {
      reasonAr =
        'لم يتم التعرف بوضوح على صورة بطاقة رقم قومي مصرية صالحة — تم توجيه الطلب للمراجعة اليدوية.';
      reasonEn = 'Valid Egyptian National ID was not clearly detected — queued for review.';
    } else if (!nationalIdMatched) {
      reasonAr = extractedIdDigits
        ? `الرقم القومي المقروء من البطاقة (${extractedIdDigits}) لا يطابق الرقم القومي المدخل (${nationalIdNumber}) — لا يمكن الاعتماد التلقائي وتم توجيه الطلب للمراجعة اليدوية.`
        : 'تعذر قراءة الـ 14 رقماً من صورة البطاقة لمطابقتها مع الرقم القومي المدخل — تم توجيه الطلب للمراجعة اليدوية.';
      reasonEn = '14-digit National ID on card did not match entered ID or could not be read — queued for manual review.';
    } else if (!nameComp.matched) {
      reasonAr = extractedName
        ? `الاسم المدخل (${inputName}) لا يطابق الاسم المقروء من البطاقة (${extractedName}) — تم تحويل الطلب للمراجعة اليدوية من الإدارة.`
        : 'تعذر قراءة الاسم بوضوح من صورة البطاقة — تم تحويل الطلب للمراجعة اليدوية من الإدارة.';
      reasonEn = 'Entered name did not match ID card name clearly — queued for admin review.';
    } else if (!usedLiveCamera || faceScore < 75) {
      reasonAr =
        'نسبة تطابق الوجه الحي مع صورة البطاقة دون الحد المطلوب أو لم يتم التقاط كاميرا حية — تم تحويل الطلب للمراجعة اليدوية.';
      reasonEn = 'Face match score below threshold or live camera missing — queued for review.';
    }

    return sendJson(res, 200, {
      ocrAvailable: true,
      isRealEgyptianId: isRealId,
      extractedName,
      extractedNationalId: extractedIdDigits,
      nameMatched: nameComp.matched,
      nameMatchRatio: nameComp.ratio,
      nationalIdMatched,
      faceMatchScore: faceScore,
      autoApproved,
      recommendedStatus: autoApproved ? 'verified' : 'pending_review',
      reasonAr,
      reasonEn,
    });
  } catch (err) {
    console.warn('[api/kyc/analyze] fallback:', err);
    return sendJson(res, 200, {
      ocrAvailable: false,
      isRealEgyptianId: false,
      extractedName: '',
      extractedNationalId: '',
      nameMatched: false,
      nameMatchRatio: 0,
      nationalIdMatched: false,
      faceMatchScore: 70,
      autoApproved: false,
      recommendedStatus: 'pending_review',
      reasonAr: 'تعذر إتمام الفحص الآلي — تم توجيه الطلب إلى المراجعة اليدوية (pending_review).',
      reasonEn: 'Auto-check error — queued for manual review.',
    });
  }
}
