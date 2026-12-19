import { normalizeArabicDigits, VALIDATION_LIMITS } from './validation';

export interface NationalIdValidationResult {
  valid: boolean;
  normalized: string;
  birthDateIso?: string;
  errorAr?: string;
  errorEn?: string;
}

const VALID_GOVERNORATE_CODES = new Set([
  '01', '02', '03', '04', '11', '12', '13', '14', '15', '16', '17', '18',
  '19', '21', '22', '23', '24', '25', '26', '27', '28', '29', '31', '32',
  '33', '34', '35', '88',
]);

/**
 * Strict validator for 14-digit Egyptian National ID:
 * - Normalizes Arabic/Hindi digits
 * - Validates century digit (2 = 1900s, 3 = 2000s)
 * - Validates logical YYMMDD birth date & realistic adult age (18..105)
 * - Validates official  governorate code
 */
export function validateEgyptianNationalIdStrict(raw: string): NationalIdValidationResult {
  const normalized = normalizeArabicDigits(String(raw || '')).replace(/\D/g, '');
  if (!VALIDATION_LIMITS.NATIONAL_ID_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      errorAr: 'الرقم القومي المصري يجب أن يتكون من 14 رقماً بالضبط ويبدأ بـ 2 أو 3.',
      errorEn: 'Egyptian National ID must be exactly 14 digits starting with 2 or 3.',
    };
  }

  const century = normalized[0];
  const yy = Number(normalized.slice(1, 3));
  const mm = Number(normalized.slice(3, 5));
  const dd = Number(normalized.slice(5, 7));
  const govCode = normalized.slice(7, 9);

  const year = (century === '2' ? 1900 : 2000) + yy;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return {
      valid: false,
      normalized,
      errorAr: 'تاريخ الميلاد داخل الرقم القومي غير صحيح (تأكد من الأرقام 2 إلى 7).',
      errorEn: 'Birth date digits inside the National ID are invalid.',
    };
  }

  const testDate = new Date(year, mm - 1, dd);
  if (
    testDate.getFullYear() !== year ||
    testDate.getMonth() !== mm - 1 ||
    testDate.getDate() !== dd
  ) {
    return {
      valid: false,
      normalized,
      errorAr: 'تاريخ الميلاد في الرقم القومي لا يطابق يوماً حقيقياً في التقويم.',
      errorEn: 'Birth date inside National ID is not a valid calendar date.',
    };
  }

  const now = new Date();
  let age = now.getFullYear() - year;
  if (
    now.getMonth() < mm - 1 ||
    (now.getMonth() === mm - 1 && now.getDate() < dd)
  ) {
    age -= 1;
  }

  if (age < 18 || age > 105) {
    return {
      valid: false,
      normalized,
      errorAr: 'يجب أن يكون عمر صاحب البطاقة 18 عاماً على الأقل (تاريخ ميلاد منطقي).',
      errorEn: 'Holder age derived from National ID must be at least 18 years old.',
    };
  }

  if (!VALID_GOVERNORATE_CODES.has(govCode)) {
    return {
      valid: false,
      normalized,
      errorAr: 'كود المحافظة داخل الرقم القومي (الخانتان 8 و9) غير صحيح.',
      errorEn: 'Governorate code inside National ID is invalid.',
    };
  }

  const birthDateIso = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return { valid: true, normalized, birthDateIso };
}

/**
 * Normalizes Arabic text for name comparison:
 * - Unifies أ/إ/آ/ٱ -> ا, ة -> ه, ى -> ي
 * - Strips diacritics (Tashkeel), Tatweel, punctuation & extra spaces
 */
export function normalizeArabicName(raw: string): string {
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

export function compareArabicNames(inputName: string, cardName: string): {
  matched: boolean;
  ratio: number;
  normalizedInput: string;
  normalizedCard: string;
} {
  const normalizedInput = normalizeArabicName(inputName);
  const normalizedCard = normalizeArabicName(cardName);
  if (!normalizedInput || !normalizedCard) {
    return { matched: false, ratio: 0, normalizedInput, normalizedCard };
  }

  if (normalizedInput === normalizedCard) {
    return { matched: true, ratio: 1, normalizedInput, normalizedCard };
  }

  const inputTokens = normalizedInput.split(' ').filter((t) => t.length >= 2);
  const cardTokens = normalizedCard.split(' ').filter((t) => t.length >= 2);
  if (inputTokens.length === 0 || cardTokens.length === 0) {
    return { matched: false, ratio: 0, normalizedInput, normalizedCard };
  }

  const cardSet = new Set(cardTokens);
  let hits = 0;
  inputTokens.forEach((token) => {
    if (cardSet.has(token)) hits += 1;
  });

  const ratio = hits / Math.max(inputTokens.length, cardTokens.length);
  const firstTwoMatch =
    inputTokens.length >= 2 &&
    cardTokens.length >= 2 &&
    inputTokens[0] === cardTokens[0] &&
    inputTokens[1] === cardTokens[1];

  return {
    matched: ratio >= 0.7 || (firstTwoMatch && hits >= 2),
    ratio: Number(ratio.toFixed(2)),
    normalizedInput,
    normalizedCard,
  };
}

export interface ImageQualityInspectionResult {
  ok: boolean;
  width: number;
  height: number;
  brightness: number;
  contrastStd: number;
  edgeRatio: number;
  previewDataUrl?: string;
  errorAr?: string;
  errorEn?: string;
}

function inspectImageElementPixels(img: HTMLImageElement): ImageQualityInspectionResult {
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;

  if (width < 240 || height < 150) {
    return {
      ok: false,
      width,
      height,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: `دقة الصورة منخفضة جداً (${width}×${height}). يرجى رفع صورة واضحة بدقة لا تقل عن 240×150 بكسل.`,
      errorEn: `Image resolution is too low (${width}×${height}). Minimum is 240×150.`,
    };
  }

  const sampleW = 160;
  const sampleH = Math.max(90, Math.round((height / width) * sampleW));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      ok: false,
      width,
      height,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'تعذر فحص الصورة في المتصفح الحالي.',
      errorEn: 'Could not inspect image pixels in browser.',
    };
  }

  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  const luma = new Float32Array(sampleW * sampleH);
  let sum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    luma[p] = y;
    sum += y;
  }

  const count = luma.length;
  const mean = sum / count;
  let sqDiffSum = 0;
  for (let i = 0; i < count; i += 1) {
    const d = luma[i] - mean;
    sqDiffSum += d * d;
  }
  const stdDev = Math.sqrt(sqDiffSum / count);

  let strongEdges = 0;
  for (let y = 1; y < sampleH - 1; y += 1) {
    for (let x = 1; x < sampleW - 1; x += 1) {
      const idx = y * sampleW + x;
      const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
      const gy = Math.abs(luma[idx + sampleW] - luma[idx - sampleW]);
      if (gx + gy > 28) strongEdges += 1;
    }
  }
  const edgeRatio = strongEdges / Math.max(1, (sampleW - 2) * (sampleH - 2));

  if (mean < 16) {
    return {
      ok: false,
      width,
      height,
      brightness: mean,
      contrastStd: stdDev,
      edgeRatio,
      errorAr: 'الصورة المرفوعة معتمة أو سوداء بالكامل. يرجى التقاط صورة واضحة في إضاءة جيدة.',
      errorEn: 'Uploaded image is completely dark/black. Please capture a well-lit photo.',
    };
  }
  if (mean > 246) {
    return {
      ok: false,
      width,
      height,
      brightness: mean,
      contrastStd: stdDev,
      edgeRatio,
      errorAr: 'الصورة المرفوعة بيضاء أو ساطعة بشكل يطمس البيانات. يرجى رفع صورة حقيقية واضحة.',
      errorEn: 'Uploaded image is overexposed/blank white. Please upload a clear photo.',
    };
  }
  if (stdDev < 12) {
    return {
      ok: false,
      width,
      height,
      brightness: mean,
      contrastStd: stdDev,
      edgeRatio,
      errorAr: 'الصورة تبدو بلون واحد مصمت أو فارغة من التفاصيل. يرجى رفع صورة بطاقة حقيقية.',
      errorEn: 'Image appears to be a solid color or blank. Please upload a real ID card photo.',
    };
  }
  if (edgeRatio < 0.015) {
    return {
      ok: false,
      width,
      height,
      brightness: mean,
      contrastStd: stdDev,
      edgeRatio,
      errorAr: 'الصورة غير واضحة أو خالية من تفاصيل النصوص والبطاقة. يرجى إعادة التصوير بتركيز أوضح.',
      errorEn: 'Image lacks legible card details or is blurry. Please retake clearly.',
    };
  }

  // Generate compressed JPEG preview data URL for optional OCR/analysis
  const ocrW = Math.min(900, width);
  const ocrH = Math.round((height / width) * ocrW);
  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = ocrW;
  ocrCanvas.height = ocrH;
  const ocrCtx = ocrCanvas.getContext('2d');
  let previewDataUrl: string | undefined;
  if (ocrCtx) {
    ocrCtx.drawImage(img, 0, 0, ocrW, ocrH);
    previewDataUrl = ocrCanvas.toDataURL('image/jpeg', 0.82);
  }

  return {
    ok: true,
    width,
    height,
    brightness: Number(mean.toFixed(1)),
    contrastStd: Number(stdDev.toFixed(1)),
    edgeRatio: Number(edgeRatio.toFixed(3)),
    previewDataUrl,
  };
}

export async function inspectIdCardImageQuality(file: File): Promise<ImageQualityInspectionResult> {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
  if (!allowedTypes.has(file.type.toLowerCase()) && !file.type.startsWith('image/')) {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'صيغة الملف غير مدعومة لصور البطاقة — يرجى رفع صورة بصيغة JPG أو PNG أو WEBP.',
      errorEn: 'Unsupported image format — please upload JPG, PNG, or WEBP.',
    };
  }
  if (file.size < 10 * 1024) {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'حجم صورة البطاقة صغير جداً أو تالفة (أقل من 10 كيلوبايت). يرجى رفع صورة أصلية واضحة.',
      errorEn: 'Image file is too small or corrupted (< 10 KB).',
    };
  }
  if (file.size > 12 * 1024 * 1024) {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'حجم الصورة يتجاوز الحد الأقصى المسموح (12 ميجابايت).',
      errorEn: 'Image file exceeds maximum allowed size (12 MB).',
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('invalid_image'));
      el.src = objectUrl;
    });
    return inspectImageElementPixels(img);
  } catch {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'ملف الصورة تالف أو لا يمكن قراءته كصورة صالحة.',
      errorEn: 'Image file is corrupted or unreadable.',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function inspectSelfieDataUrlQuality(dataUrl: string): Promise<ImageQualityInspectionResult> {
  if (!dataUrl || dataUrl.startsWith('data:image/svg+xml')) {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'صورة التحقق الحي غير صالحة — يجب التقاط صورة كاميرا حقيقية.',
      errorEn: 'Invalid verification selfie — real camera capture is required.',
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('invalid_selfie'));
      el.src = dataUrl;
    });
    return inspectImageElementPixels(img);
  } catch {
    return {
      ok: false,
      width: 0,
      height: 0,
      brightness: 0,
      contrastStd: 0,
      edgeRatio: 0,
      errorAr: 'تعذر قراءة صورة التحقق الملتقطة.',
      errorEn: 'Could not read captured selfie.',
    };
  }
}

export async function computeCameraMotionDelta(frameA: string, frameB: string): Promise<number> {
  if (typeof document === 'undefined' || !frameA || !frameB) return 0;
  try {
    const loadSmallLuma = async (src: string): Promise<Float32Array> => {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('frame_decode_failed'));
        el.src = src;
      });
      const w = 48;
      const h = 36;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return new Float32Array(w * h);
      ctx.drawImage(img, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      const luma = new Float32Array(w * h);
      for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
        luma[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      return luma;
    };

    const [a, b] = await Promise.all([loadSmallLuma(frameA), loadSmallLuma(frameB)]);
    let diffSum = 0;
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i += 1) {
      diffSum += Math.abs(a[i] - b[i]);
    }
    return Number((diffSum / Math.max(1, len)).toFixed(2));
  } catch {
    return 0;
  }
}

export interface KycOcrAnalysisResponse {
  ocrAvailable: boolean;
  isRealEgyptianId: boolean;
  extractedName: string;
  extractedNationalId: string;
  nameMatched: boolean;
  nameMatchRatio: number;
  nationalIdMatched: boolean;
  faceMatchScore: number;
  autoApproved: boolean;
  recommendedStatus: 'verified' | 'pending_review';
  reasonAr: string;
  reasonEn: string;
}

export async function analyzeKycWithServerOcr(params: {
  idFrontDataUrl?: string;
  selfieDataUrl?: string;
  inputName: string;
  nationalIdNumber: string;
  usedLiveCamera: boolean;
}): Promise<KycOcrAnalysisResponse> {
  try {
    const res = await fetch('/api/kyc/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idFrontDataUrl: params.idFrontDataUrl,
        selfieDataUrl: params.selfieDataUrl,
        inputName: params.inputName,
        nationalIdNumber: params.nationalIdNumber,
        usedLiveCamera: params.usedLiveCamera,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as KycOcrAnalysisResponse;
      return data;
    }
  } catch {
    // Graceful fallback when API is unreachable
  }

  return {
    ocrAvailable: false,
    isRealEgyptianId: false,
    extractedName: '',
    extractedNationalId: '',
    nameMatched: false,
    nameMatchRatio: 0,
    nationalIdMatched: false,
    faceMatchScore: params.usedLiveCamera ? 78 : 65,
    autoApproved: false,
    recommendedStatus: 'pending_review',
    reasonAr:
      'تم استلام البطاقة وصورة التحقق بنجاح، ونظراً لتعذر مطابقة الاسم آلياً مع البطاقة الآن تم توجيه طلبك إلى المراجعة اليدوية من إدارة المنصة (pending_review).',
    reasonEn:
      'Documents uploaded successfully. Automatic OCR name matching was unavailable, so your request is queued for admin review (pending_review).',
  };
}
