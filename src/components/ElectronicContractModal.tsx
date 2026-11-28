import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  Lock,
  PenTool,
  Plus,
  Printer,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApartmentRecord,
  BookingRecord,
  CATEGORY_SINGULAR_LABELS,
  ElectronicContractRecord,
  ElectronicContractStatus,
  FURNISHING_LABELS,
  formatEgp,
  generatePaymentReferenceCode,
} from '../lib/validation';
import {
  fetchSupabaseElectronicContract,
  upsertSupabaseElectronicContract,
} from '../lib/supabase';
import { useI18n } from '../lib/i18n';
import { EjarLogo, BRAND_LOGO_SRC } from './EjarLogo';

interface ElectronicContractModalProps {
  booking: BookingRecord;
  apartment?: ApartmentRecord | null;
  currentUserId: string;
  currentUserName: string;
  currentUserPhone?: string;
  currentUserNationalId?: string;
  userRoleInBooking: 'tenant' | 'landlord';
  onClose: () => void;
}

const DEFAULT_ADDITIONAL_CLAUSES = [
  'يلتزم المستأجر بسداد فواتير استهلاك الكهرباء والمياه والغاز والإنترنت طوال مدة الإقامة ما لم يُتفق كتابةً على غير ذلك.',
  'يلتزم المؤجر بتسليم الوحدة بالحالة الموصوفة في الإعلان ومرافقه صالحة للاستخدام عند استلام المفتاح.',
];

const DEFAULT_PENALTY_CLAUSES = [
  'في حال تأخر المستأجر عن سداد الإيجار الشهري لأكثر من 7 أيام من تاريخ الاستحقاق، يحق للمؤجر توجيه إنذار رسمي أو تطبيق غرامة تأخير متفق عليها أو فسخ التعاقد.',
  'في حال إخلال أي طرف ببنود هذا العقد أو إلحاق تلف جسيم بالوحدة بخلاف الاستهلاك الطبيعي، يلتزم الطرف المخل بالتعويض المالي العادل وفق المعاينة المثبتة.',
];

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const ElectronicContractModal: React.FC<ElectronicContractModalProps> = ({
  booking,
  apartment,
  currentUserId,
  currentUserName,
  currentUserPhone,
  currentUserNationalId,
  userRoleInBooking,
  onClose,
}) => {
  const { t, formatNumber } = useI18n();

  const initialDraft = useMemo<ElectronicContractRecord>(() => {
    const unitSpecs = apartment
      ? `${apartment.areaSqm || 0} م² · ${apartment.bedrooms || 0} غرف · ${apartment.bathrooms || 0} حمام · ${apartment.furnishing ? FURNISHING_LABELS[apartment.furnishing] : ''}`
      : `${booking.category ? CATEGORY_SINGULAR_LABELS[booking.category] : 'وحدة سكنية'} — ${booking.governorate} (${booking.district || ''})`;

    const rentEgp = booking.monthlyRentEgp || booking.unitPriceEgp || booking.totalRentEgp || 0;
    const onlinePaid = booking.escrowAmountEgp || booking.platformCommissionEgp || 0;
    const remainingEgp =
      booking.landlordNetEgp || Math.max(0, rentEgp - Math.round(onlinePaid / 2));

    let unitTemplate: {
      additionalClauses?: string[];
      penaltyClauses?: string[];
      exactAddress?: string;
      landlordName?: string;
      landlordPhone?: string;
      landlordNationalId?: string;
      landlordSignedName?: string;
      landlordSignedAtMs?: number;
    } | null = null;
    try {
      const rawTpl = localStorage.getItem(`ejar_unit_contract_template_${booking.apartmentId}`);
      if (rawTpl) unitTemplate = JSON.parse(rawTpl);
    } catch {
      // Ignore storage read errors
    }

    return {
      id: `ctr_${booking.id}`,
      bookingId: booking.id,
      contractReference: booking.paymentReference
        ? `CTR-${booking.paymentReference}`
        : generatePaymentReferenceCode('CTR'),
      apartmentId: booking.apartmentId,
      apartmentTitle: booking.apartmentTitle,
      category: booking.category ?? 'family_apartment',
      governorate: booking.governorate,
      district: booking.district ?? '',
      exactAddress: unitTemplate?.exactAddress || `${booking.governorate} - ${booking.district || ''}`,
      unitSpecsSummary: unitSpecs,
      tenantId: booking.tenantId,
      tenantName: booking.tenantDisplayName || (userRoleInBooking === 'tenant' ? currentUserName : 'المستأجر'),
      tenantPhone: userRoleInBooking === 'tenant' ? currentUserPhone : undefined,
      tenantNationalId: userRoleInBooking === 'tenant' ? currentUserNationalId : undefined,
      landlordId: booking.landlordId,
      landlordName:
        unitTemplate?.landlordName ||
        booking.landlordDisplayName ||
        apartment?.ownerDisplayName ||
        (userRoleInBooking === 'landlord' ? currentUserName : 'المؤجر / المالك'),
      landlordPhone:
        unitTemplate?.landlordPhone ||
        apartment?.ownerPhone ||
        (userRoleInBooking === 'landlord' ? currentUserPhone : undefined),
      landlordNationalId:
        unitTemplate?.landlordNationalId ||
        (userRoleInBooking === 'landlord' ? currentUserNationalId : undefined),
      landlordSignedName: unitTemplate?.landlordSignedName,
      landlordSignedAtMs: unitTemplate?.landlordSignedAtMs,
      monthlyRentEgp: rentEgp,
      leaseMonths: booking.leaseMonths || booking.unitsCount || 1,
      rentalUnit: booking.rentalUnit ?? 'month',
      onlinePaidEgp: onlinePaid,
      landlordRemainingEgp: remainingEgp,
      startDateIso: new Date(booking.createdAtMs || Date.now()).toISOString().slice(0, 10),
      additionalClauses:
        unitTemplate?.additionalClauses && unitTemplate.additionalClauses.length > 0
          ? unitTemplate.additionalClauses
          : DEFAULT_ADDITIONAL_CLAUSES,
      penaltyClauses:
        unitTemplate?.penaltyClauses && unitTemplate.penaltyClauses.length > 0
          ? unitTemplate.penaltyClauses
          : DEFAULT_PENALTY_CLAUSES,
      status: unitTemplate?.landlordSignedAtMs ? 'pending_signatures' : 'draft',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  }, [apartment, booking, currentUserName, currentUserNationalId, currentUserPhone, userRoleInBooking]);

  const [contract, setContract] = useState<ElectronicContractRecord>(initialDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [signing, setSigning] = useState(false);
  const [newAdditionalClause, setNewAdditionalClause] = useState('');
  const [newPenaltyClause, setNewPenaltyClause] = useState('');
  const [signatureInputName, setSignatureInputName] = useState(currentUserName || '');
  const [agreedDisclaimer, setAgreedDisclaimer] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchSupabaseElectronicContract(booking.id)
      .then((existing) => {
        if (!active) return;
        if (existing) {
          setContract((prev) => ({
            ...prev,
            ...existing,
            tenantPhone:
              existing.tenantPhone || (userRoleInBooking === 'tenant' ? currentUserPhone : prev.tenantPhone),
            tenantNationalId:
              existing.tenantNationalId ||
              (userRoleInBooking === 'tenant' ? currentUserNationalId : prev.tenantNationalId),
            landlordPhone:
              existing.landlordPhone ||
              (userRoleInBooking === 'landlord' ? currentUserPhone : prev.landlordPhone),
            landlordNationalId:
              existing.landlordNationalId ||
              (userRoleInBooking === 'landlord' ? currentUserNationalId : prev.landlordNationalId),
          }));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [booking.id, currentUserNationalId, currentUserPhone, userRoleInBooking]);

  const isLocked = contract.status === 'signed_by_both';
  const hasCurrentUserSigned =
    userRoleInBooking === 'tenant'
      ? Boolean(contract.tenantSignedAtMs)
      : Boolean(contract.landlordSignedAtMs);

  /**
   * isPaidBooking — يتحقق من إتمام الدفع (escrow_paid أو completed).
   * قبل الدفع: نُظهر بنود العقد والمواصفات، لكن نحجب:
   *  - هاتف الطرف الآخر + رقمه القومي في الواجهة
   *  - قسم التوقيع النهائي
   * بعد الدفع: نُظهر كل شيء بالكامل.
   */
  const isPaidBooking =
    booking.status === 'escrow_paid' || booking.status === 'completed';

  /** نص بديل يُعرض بدلاً من البيانات المحجوبة */
  const MASKED_TEXT = t('🔒 تظهر بعد إتمام الدفع', '🔒 Revealed after payment');

  const computeStatus = (next: ElectronicContractRecord): ElectronicContractStatus => {
    if (next.tenantSignedAtMs && next.landlordSignedAtMs) return 'signed_by_both';
    if (next.tenantSignedAtMs || next.landlordSignedAtMs) return 'pending_signatures';
    return 'draft';
  };

  const handleSaveDraft = async () => {
    if (saving || isLocked) return;
    setSaving(true);
    setFeedback(null);
    try {
      const result = await upsertSupabaseElectronicContract(contract);
      setContract(result.contract);
      setFeedback({
        type: 'success',
        text: result.syncedToSupabase
          ? t('تم حفظ مسودة العقد والشروط في قاعدة البيانات بنجاح.', 'Contract draft & clauses saved to database.')
          : t('تم حفظ مسودة العقد محلياً بنجاح (جاهزة للتوقيع والطباعة).', 'Contract draft saved locally (ready to sign & print).'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: t('تعذر حفظ العقد حالياً، يرجى المحاولة مرة أخرى.', 'Could not save contract right now.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddClause = (kind: 'additional' | 'penalty') => {
    if (isLocked) return;
    const text = (kind === 'additional' ? newAdditionalClause : newPenaltyClause).trim();
    if (text.length < 5) {
      setFeedback({
        type: 'error',
        text: t('يرجى كتابة نص واضح للشرط (5 أحرف على الأقل).', 'Please enter at least 5 characters for the clause.'),
      });
      return;
    }
    setContract((prev) => ({
      ...prev,
      additionalClauses:
        kind === 'additional' ? [...prev.additionalClauses, text] : prev.additionalClauses,
      penaltyClauses: kind === 'penalty' ? [...prev.penaltyClauses, text] : prev.penaltyClauses,
    }));
    if (kind === 'additional') setNewAdditionalClause('');
    else setNewPenaltyClause('');
    setFeedback(null);
  };

  const handleRemoveClause = (kind: 'additional' | 'penalty', idx: number) => {
    if (isLocked) return;
    setContract((prev) => ({
      ...prev,
      additionalClauses:
        kind === 'additional'
          ? prev.additionalClauses.filter((_, i) => i !== idx)
          : prev.additionalClauses,
      penaltyClauses:
        kind === 'penalty' ? prev.penaltyClauses.filter((_, i) => i !== idx) : prev.penaltyClauses,
    }));
  };

  const handleSignContract = async () => {
    if (signing || hasCurrentUserSigned) return;
    if (!isPaidBooking) {
      setFeedback({
        type: 'error',
        text: t(
          'يجب إتمام الدفع أونلاين أولاً قبل التوقيع الإلكتروني على العقد.',
          'Payment must be completed online before signing the contract electronically.'
        ),
      });
      return;
    }
    const signerName = signatureInputName.trim();
    if (signerName.length < 3) {
      setFeedback({
        type: 'error',
        text: t('يرجى كتابة الاسم الثلاثي للتوقيع الإلكتروني.', 'Please enter your full name for electronic signature.'),
      });
      return;
    }
    if (!agreedDisclaimer) {
      setFeedback({
        type: 'error',
        text: t(
          'يرجى تأكيد الموافقة على بنود العقد والتنويه القانوني قبل التوقيع.',
          'Please confirm agreement to the contract terms and legal notice before signing.'
        ),
      });
      return;
    }

    setSigning(true);
    setFeedback(null);
    try {
      const nowMs = Date.now();
      const next: ElectronicContractRecord = {
        ...contract,
        tenantName:
          userRoleInBooking === 'tenant' ? signerName : contract.tenantName,
        landlordName:
          userRoleInBooking === 'landlord' ? signerName : contract.landlordName,
        tenantSignedAtMs:
          userRoleInBooking === 'tenant' ? nowMs : contract.tenantSignedAtMs,
        tenantSignedName:
          userRoleInBooking === 'tenant' ? signerName : contract.tenantSignedName,
        landlordSignedAtMs:
          userRoleInBooking === 'landlord' ? nowMs : contract.landlordSignedAtMs,
        landlordSignedName:
          userRoleInBooking === 'landlord' ? signerName : contract.landlordSignedName,
      };
      next.status = computeStatus(next);

      const result = await upsertSupabaseElectronicContract(next);
      setContract(result.contract);
      setFeedback({
        type: 'success',
        text:
          result.contract.status === 'signed_by_both'
            ? t(
                'تم اعتماد وتوقيع العقد إلكترونياً من الطرفين بنجاح! يمكنك الآن تصديره كملف PDF.',
                'Contract e-signed by both parties! You can now export it as PDF.'
              )
            : t(
                'تم تسجيل توقيعك الإلكتروني بنجاح — بانتظار توقيع الطرف الآخر.',
                'Your e-signature has been recorded — awaiting the other party.'
              ),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: t('حدث خطأ أثناء تسجيل التوقيع الإلكتروني.', 'Failed to record electronic signature.'),
      });
    } finally {
      setSigning(false);
    }
  };

  const handleExportPdf = () => {
    const statusText =
      contract.status === 'signed_by_both'
        ? 'موقّع ومعتمد من الطرفين إلكترونياً ✓'
        : contract.status === 'pending_signatures'
          ? 'بانتظار استكمال توقيع الطرف الآخر'
          : 'مسودة عقد إلكتروني';

    const formatTime = (ms?: number) =>
      ms
        ? new Date(ms).toLocaleString('ar-EG', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'لم يوقّع بعد';

    const durationText =
      contract.rentalUnit === 'day'
        ? `${contract.leaseMonths} ليلة`
        : `${contract.leaseMonths} شهر`;

    const maskedNoticeText = '🔒 محجوب — يظهر تلقائياً فور إتمام الدفع';
    const pdfLandlordPhone =
      userRoleInBooking === 'landlord' || isPaidBooking
        ? contract.landlordPhone || 'غير مدرج'
        : maskedNoticeText;
    const pdfLandlordNationalId =
      userRoleInBooking === 'landlord' || isPaidBooking
        ? contract.landlordNationalId || 'غير مدرج'
        : maskedNoticeText;
    const pdfTenantPhone =
      userRoleInBooking === 'tenant' || isPaidBooking
        ? contract.tenantPhone || 'غير مدرج'
        : maskedNoticeText;
    const pdfTenantNationalId =
      userRoleInBooking === 'tenant' || isPaidBooking
        ? contract.tenantNationalId || 'غير مدرج'
        : maskedNoticeText;
    const pdfExactAddress = isPaidBooking
      ? contract.exactAddress || `${contract.governorate} - ${contract.district}`
      : `${contract.governorate}${contract.district ? ` - ${contract.district}` : ''} (${maskedNoticeText})`;
    const pdfLandlordSig = isPaidBooking
      ? contract.landlordSignedName || 'لم يوقّع بعد'
      : maskedNoticeText;
    const pdfTenantSig = isPaidBooking
      ? contract.tenantSignedName || 'لم يوقّع بعد'
      : maskedNoticeText;

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>عقد إيجار إلكتروني - ${escapeHtml(contract.contractReference)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Cairo", "Segoe UI", Tahoma, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      line-height: 1.7;
      font-size: 13px;
    }
    .doc { max-width: 780px; margin: 0 auto; padding: 12px; }
    .header {
      border-bottom: 2px solid #1d4ed8;
      padding-bottom: 12px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .brand { font-size: 18px; font-weight: 800; color: #1d4ed8; }
    .sub { font-size: 11px; color: #475569; }
    .ref-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 12px;
      text-align: left;
      font-size: 11px;
    }
    .ref-code { font-family: monospace; font-weight: 800; font-size: 13px; color: #0f172a; }
    .notice {
      background: #fffbeb;
      border: 1px solid #fde68a;
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 11.5px;
      color: #78350f;
      margin-bottom: 14px;
    }
    .section {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    .section-title {
      font-size: 13.5px;
      font-weight: 800;
      color: #1e3a8a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 6px;
      margin: 0 0 8px 0;
    }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .field { font-size: 12px; }
    .label { color: #64748b; font-size: 11px; display: block; }
    .val { font-weight: 700; color: #0f172a; }
    ul { margin: 6px 0 0 0; padding-right: 18px; }
    li { margin-bottom: 4px; }
    .sig-box {
      background: #f8fafc;
      border: 1px dashed #94a3b8;
      border-radius: 8px;
      padding: 10px 12px;
    }
    .sig-ok { border-color: #10b981; background: #ecfdf5; }
    .footer-note {
      margin-top: 14px;
      text-align: center;
      font-size: 10.5px;
      color: #64748b;
    }
    @media print {
      .no-print { display: none !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="doc">
    <div class="header">
      <div style="display:flex; align-items:center; gap:10px;">
        <img src="${window.location.origin}${BRAND_LOGO_SRC}" alt="إيجار مصر" style="width:44px; height:44px; object-fit:contain; border-radius:8px; background:#ffffff; border:1px solid #e2e8f0; padding:2px;" />
        <div>
          <div class="brand">منصة إيجار مصر — عقد إيجار إلكتروني منظم</div>
          <div class="sub">حالة العقد: <strong>${escapeHtml(statusText)}</strong> · تاريخ التحرير: ${escapeHtml(contract.startDateIso)}</div>
        </div>
      </div>
      <div class="ref-box">
        <span class="label">الرقم المرجعي للعقد</span>
        <span class="ref-code">${escapeHtml(contract.contractReference)}</span>
      </div>
    </div>

    <div class="notice">
      <strong>تنويه قانوني شفاف:</strong> هذا العقد صادر إلكترونياً عبر منصة إيجار (مفتاح مصر) بصيغة منظمة لتوثيق بيانات الأطراف والوحدة والشروط المتفق عليها،
      ولا يغني عن أي إجراءات توثيق أو إثبات تاريخ رسمية لدى مصلحة الشهر العقاري والتوثيق إذا رغب الطرفان في ذلك.
    </div>

    <div class="section">
      <h3 class="section-title">أولاً: بيانات المؤجر (المالك) وتوقيعه</h3>
      <p style="margin:0 0 8px 0;">
        إنه في يوم <strong>${escapeHtml(contract.startDateIso)}</strong>، حُرر هذا العقد الإلكتروني المنظم بين المالك والمستأجر الموضحة بياناتهما:
      </p>
      <div class="grid-2">
        <div class="field">
          <span class="label">الطرف الأول (المؤجر / المالك)</span>
          <span class="val">${escapeHtml(contract.landlordName)}</span><br/>
          <span>الهاتف: ${escapeHtml(pdfLandlordPhone)}</span><br/>
          <span>الرقم القومي: ${escapeHtml(pdfLandlordNationalId)}</span>
        </div>
        <div class="sig-box ${isPaidBooking && contract.landlordSignedAtMs ? 'sig-ok' : ''}">
          <span class="label">توقيع / إمضاء المؤجر (المالك)</span>
          <span class="val">${escapeHtml(pdfLandlordSig)}</span><br/>
          <span style="font-size:11px; color:#475569;">وقت الاعتماد: ${escapeHtml(isPaidBooking ? formatTime(contract.landlordSignedAtMs) : 'بانتظار إتمام الدفع')}</span>
        </div>
      </div>
    </div>

    <div class="section">
      <h3 class="section-title">ثانياً: مواصفات الوحدة والقيمة الإيجارية والمدة</h3>
      <div class="grid-2">
        <div class="field">
          <span class="label">اسم الوحدة ونوعها</span>
          <span class="val">${escapeHtml(contract.apartmentTitle)} (${escapeHtml(CATEGORY_SINGULAR_LABELS[contract.category] || 'وحدة')})</span>
        </div>
        <div class="field">
          <span class="label">الموقع والعنوان</span>
          <span class="val">${escapeHtml(pdfExactAddress)}</span>
        </div>
      </div>
      <div class="field" style="margin-top:6px;">
        <span class="label">المواصفات الفنية الكاملة</span>
        <span class="val">${escapeHtml(contract.unitSpecsSummary)}</span>
      </div>
      <div class="grid-2" style="margin-top:8px; padding-top:8px; border-top:1px solid #e2e8f0;">
        <div class="field">
          <span class="label">قيمة الإيجار الشهري</span>
          <span class="val">${escapeHtml(formatEgp(contract.monthlyRentEgp))} ج.م</span>
        </div>
        <div class="field">
          <span class="label">مدة التعاقد المختارة</span>
          <span class="val">${escapeHtml(durationText)} (تبدأ من ${escapeHtml(contract.startDateIso)})</span>
        </div>
        <div class="field">
          <span class="label">المسدد أونلاين لتأكيد الحجز</span>
          <span class="val">${escapeHtml(formatEgp(contract.onlinePaidEgp))} ج.م</span>
        </div>
        <div class="field">
          <span class="label">المتبقي للمؤجر عند الاستلام</span>
          <span class="val">${escapeHtml(formatEgp(contract.landlordRemainingEgp))} ج.م</span>
        </div>
      </div>
    </div>

    <div class="section">
      <h3 class="section-title">ثالثاً: الشروط والأحكام الأساسية وشروط المالك والجزاءات</h3>
      <strong style="font-size:12px; color:#0f172a;">١. الشروط والأحكام الأساسية للمنصة:</strong>
      <ul>
        <li>يلتزم المؤجر بتمكين المستأجر من الانتفاع الكامل والهادئ بالعين المؤجرة طوال مدة العقد، وتسليمها مطابقةً للمواصفات المعلنة.</li>
        <li>يلتزم المستأجر بسداد القيمة الإيجارية في مواعيدها، والمحافظة على العين ومحتوياتها، وعدم إجراء تعديلات جوهرية أو تأجير من الباطن دون موافقة كتابية.</li>
      </ul>
      <strong style="font-size:12px; color:#0f172a; display:block; margin-top:8px;">٢. الشروط الإضافية المعتمدة من المالك:</strong>
      <ul>
        ${contract.additionalClauses.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
      </ul>
      <strong style="font-size:12px; color:#991b1b; display:block; margin-top:8px;">٣. بنود المخالفة والشروط الجزائية:</strong>
      <ul>
        ${contract.penaltyClauses.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
      </ul>
    </div>

    <div class="section">
      <h3 class="section-title">رابعاً: بيانات المستأجر وتوقيعه / إمضاؤه</h3>
      ${!isPaidBooking ? `<div class="notice" style="margin-bottom:8px;">التوقيع الإلكتروني النهائي محجوب مؤقتاً حتى إتمام الدفع أونلاين وتأكيد الحجز.</div>` : ''}
      <div class="grid-2">
        <div class="field">
          <span class="label">الطرف الثاني (المستأجر)</span>
          <span class="val">${escapeHtml(contract.tenantName)}</span><br/>
          <span>الهاتف: ${escapeHtml(pdfTenantPhone)}</span><br/>
          <span>الرقم القومي: ${escapeHtml(pdfTenantNationalId)}</span>
        </div>
        <div class="sig-box ${isPaidBooking && contract.tenantSignedAtMs ? 'sig-ok' : ''}">
          <span class="label">توقيع / إمضاء المستأجر</span>
          <span class="val">${escapeHtml(pdfTenantSig)}</span><br/>
          <span style="font-size:11px; color:#475569;">وقت التوقيع: ${escapeHtml(isPaidBooking ? formatTime(contract.tenantSignedAtMs) : 'بانتظار إتمام الدفع')}</span>
        </div>
      </div>
    </div>

    <div class="footer-note">
      تم إنشاء هذا المستند عبر منصة إيجار (مفتاح مصر) · المرجع: ${escapeHtml(contract.contractReference)} · معرّف الحجز: ${escapeHtml(contract.bookingId)}
    </div>
  </div>
  <script>
    window.onload = function () { setTimeout(function () { window.print(); }, 250); };
  </script>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=900,height=750');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
    } else {
      setFeedback({
        type: 'error',
        text: t(
          'يرجى السماح بفتح النوافذ المنبثقة (Popups) لتصدير وطباعة العقد كملف PDF.',
          'Please allow popups in your browser to export/print the PDF contract.'
        ),
      });
    }
  };

  const statusBadge =
    contract.status === 'signed_by_both'
      ? {
          cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          label: t('موقّع من الطرفين ✓', 'Signed by Both Parties ✓'),
        }
      : contract.status === 'pending_signatures'
        ? {
            cls: 'bg-amber-100 text-amber-950 border-amber-300',
            label: t('بانتظار توقيع الطرف الآخر ⏳', 'Pending Other Signature ⏳'),
          }
        : {
            cls: 'bg-slate-100 text-slate-800 border-slate-300',
            label: t('مسودة قابلة للتعديل', 'Editable Draft'),
          };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EjarLogo size="sm" showWordmark={false} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-blue-700">
                  <FileText className="w-4 h-4" />
                  <span>{t('العقد الإلكتروني المنظم', 'Electronic Lease Contract')}</span>
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-600">
                  {contract.contractReference}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate mt-0.5">
                {contract.apartmentTitle}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('تصدير / طباعة PDF', 'Export / Print PDF')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('إغلاق', 'Close')}
              className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Transparent Legal Disclaimer */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-start gap-2.5 text-amber-950">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-bold block mb-0.5">
                {t('تنويه قانوني شفاف:', 'Transparent Legal Notice:')}
              </strong>
              {t(
                'هذا العقد صادر إلكترونياً عبر منصة إيجار (مفتاح مصر) بصيغة منظمة لتوثيق الاتفاق والشروط والتوقيع الإلكتروني للطرفين، ولا يغني عن أي إجراءات توثيق أو إثبات تاريخ رسمية لدى الشهر العقاري إذا رغب الطرفان في ذلك.',
                'This electronic contract is issued via Ejar Egypt in a structured format to document party terms and e-signatures, and does not replace official notarization or date-registration at the Real Estate Registry if desired.'
              )}
            </p>
          </div>

          {feedback && (
            <div
              className={`rounded-xl p-3 border font-semibold ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-slate-500 font-semibold">
              {t('جاري تحميل بيانات العقد...', 'Loading contract details...')}
            </div>
          ) : (
            <>
              {/* 1. Top Section: Landlord Info & Signature */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  {t('أولاً: بيانات المالك (المؤجر) وتوقيعه', '1. Landlord Info & Signature')}
                </h3>

                {/* Pre-payment masking notice */}
                {!isPaidBooking && (
                  <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 text-[11px] font-semibold">
                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {t(
                        'بيانات التواصل الحساسة (رقم الهاتف والرقم القومي) والعنوان التفصيلي والتوقيع النهائي محجوبة حتى إتمام الدفع أونلاين — تظهر تلقائياً فور إتمام الحجز.',
                        'Sensitive contact data (phone & national ID), exact address, and final signature are hidden until online payment is completed — revealed automatically after booking.'
                      )}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-slate-50 rounded-xl p-3 space-y-2 border border-slate-200">
                    <span className="text-[11px] font-bold text-blue-700 block">
                      {t('الطرف الأول (المؤجر / المالك)', 'First Party (Landlord)')}
                    </span>
                    <div className="font-bold text-slate-900">{contract.landlordName}</div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {userRoleInBooking === 'landlord' ? (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={contract.landlordPhone || ''}
                          onChange={(e) =>
                            setContract((prev) => ({ ...prev, landlordPhone: e.target.value }))
                          }
                          placeholder={t('رقم الهاتف (اختياري)', 'Phone number (optional)')}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100"
                        />
                      ) : isPaidBooking ? (
                        <div className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-700">
                          {contract.landlordPhone || t('غير مدرج', 'Not provided')}
                        </div>
                      ) : (
                        <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs font-mono text-amber-800 select-none">
                          {MASKED_TEXT}
                        </div>
                      )}
                      {userRoleInBooking === 'landlord' ? (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={contract.landlordNationalId || ''}
                          onChange={(e) =>
                            setContract((prev) => ({ ...prev, landlordNationalId: e.target.value }))
                          }
                          placeholder={t('الرقم القومي (14 رقم)', 'National ID (14 digits)')}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100"
                        />
                      ) : isPaidBooking ? (
                        <div className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-700">
                          {contract.landlordNationalId || t('غير مدرج', 'Not provided')}
                        </div>
                      ) : (
                        <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs font-mono text-amber-800 select-none">
                          {MASKED_TEXT}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className={`rounded-xl p-3 border flex flex-col justify-between ${
                      isPaidBooking && contract.landlordSignedAtMs
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-slate-800">{t('توقيع / إمضاء المالك', 'Landlord Signature')}</span>
                        {isPaidBooking && contract.landlordSignedAtMs ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-500" />
                        )}
                      </div>
                      <div className="font-bold text-slate-900">
                        {!isPaidBooking
                          ? MASKED_TEXT
                          : contract.landlordSignedName || t('بانتظار التوقيع', 'Awaiting signature')}
                      </div>
                    </div>
                    {isPaidBooking && contract.landlordSignedAtMs && (
                      <div className="text-[11px] text-slate-600 mt-1">
                        {new Date(contract.landlordSignedAtMs).toLocaleString('ar-EG')}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 2. Unit & Financials */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  {t('ثانياً: وصف الوحدة والقيمة الإيجارية والمدة', '2. Unit Specs, Rent & Duration')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('الموقع والعنوان', 'Location')}</span>
                    {isPaidBooking ? (
                      <span className="font-bold text-slate-900">{contract.exactAddress}</span>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="font-bold text-slate-900 block">
                          {contract.governorate}
                          {contract.district ? ` - ${contract.district}` : ''}
                        </span>
                        <span className="inline-block text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5">
                          {t(
                            '🔒 العنوان التفصيلي محجوب — يظهر تلقائياً فور إتمام الدفع',
                            '🔒 Detailed address hidden — revealed automatically after payment'
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('المواصفات', 'Specifications')}</span>
                    <span className="font-bold text-slate-900">{contract.unitSpecsSummary}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('قيمة الإيجار الشهري', 'Monthly Rent')}</span>
                    <span className="font-mono font-extrabold text-slate-900">
                      {formatNumber(contract.monthlyRentEgp)} {t('ج.م', 'EGP')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('مدة العقد المختارة', 'Contract Duration')}</span>
                    <span className="font-bold text-slate-900">
                      {formatNumber(contract.leaseMonths)}{' '}
                      {contract.rentalUnit === 'day' ? t('ليلة', 'nights') : t('شهر', 'months')} ({t('بدءاً من', 'from')}{' '}
                      {contract.startDateIso})
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('المسدد أونلاين', 'Paid Online')}</span>
                    <span className="font-mono font-bold text-blue-700">
                      {formatNumber(contract.onlinePaidEgp)} {t('ج.م', 'EGP')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">{t('المتبقي للمالك عند الاستلام', 'Due on Handover')}</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {formatNumber(contract.landlordRemainingEgp)} {t('ج.م', 'EGP')}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. Editable Additional Clauses & Penalty Clauses */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {t('ثالثاً: الشروط الإضافية وبنود المخالفة', '3. Additional & Penalty Clauses')}
                  </h3>
                  {isLocked ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                      <Lock className="w-3.5 h-3.5" />
                      {t('مقفول بعد توقيع الطرفين', 'Locked after both signatures')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveDraft()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ التعديلات', 'Save Draft')}</span>
                    </button>
                  )}
                </div>

                {/* Additional Clauses */}
                <div className="space-y-2">
                  <span className="font-bold text-slate-800 block">
                    {t('الشروط الإضافية:', 'Additional Terms:')}
                  </span>
                  <ul className="space-y-1.5">
                    {contract.additionalClauses.map((clause, idx) => (
                      <li
                        key={`add_${idx}`}
                        className="flex items-start justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5"
                      >
                        <span className="leading-relaxed text-slate-800">
                          {idx + 1}. {clause}
                        </span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => handleRemoveClause('additional', idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                            title={t('حذف الشرط', 'Remove')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!isLocked && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newAdditionalClause}
                        onChange={(e) => setNewAdditionalClause(e.target.value)}
                        placeholder={t('أضف شرطاً إضافياً جديداً...', 'Add a new additional clause...')}
                        className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddClause('additional')}
                        className="inline-flex items-center gap-1 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('إضافة', 'Add')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Penalty Clauses */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <span className="font-bold text-slate-800 block">
                    {t('بنود المخالفة والجزاءات:', 'Violation & Penalty Clauses:')}
                  </span>
                  <ul className="space-y-1.5">
                    {contract.penaltyClauses.map((clause, idx) => (
                      <li
                        key={`pen_${idx}`}
                        className="flex items-start justify-between gap-2 bg-rose-50/50 border border-rose-200/80 rounded-xl p-2.5"
                      >
                        <span className="leading-relaxed text-slate-800">
                          {idx + 1}. {clause}
                        </span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => handleRemoveClause('penalty', idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                            title={t('حذف البند', 'Remove')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!isLocked && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newPenaltyClause}
                        onChange={(e) => setNewPenaltyClause(e.target.value)}
                        placeholder={t('أضف بند مخالفة أو شرط جزائي...', 'Add a penalty/violation clause...')}
                        className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddClause('penalty')}
                        className="inline-flex items-center gap-1 px-3 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-xl font-bold shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('إضافة', 'Add')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Bottom Section: Tenant Data & Electronic Signature */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-2 flex items-center gap-2">
                  <PenTool className="w-4 h-4 text-blue-700" />
                  <span>{t('رابعاً: بيانات المستأجر والتوقيع الإلكتروني واعتماد العقد', '4. Tenant Info & Electronic Signature')}</span>
                </h3>

                {/* Tenant Data Card */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-slate-50 rounded-xl p-3 space-y-2 border border-slate-200">
                    <span className="text-[11px] font-bold text-emerald-700 block">
                      {t('الطرف الثاني (المستأجر)', 'Second Party (Tenant)')}
                    </span>
                    <div className="font-bold text-slate-900">{contract.tenantName}</div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {userRoleInBooking === 'tenant' ? (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={contract.tenantPhone || ''}
                          onChange={(e) =>
                            setContract((prev) => ({ ...prev, tenantPhone: e.target.value }))
                          }
                          placeholder={t('رقم الهاتف المصري', 'Phone number')}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100"
                        />
                      ) : isPaidBooking ? (
                        <div className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-700">
                          {contract.tenantPhone || t('غير مدرج', 'Not provided')}
                        </div>
                      ) : (
                        <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs font-mono text-amber-800 select-none">
                          {MASKED_TEXT}
                        </div>
                      )}
                      {userRoleInBooking === 'tenant' ? (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={contract.tenantNationalId || ''}
                          onChange={(e) =>
                            setContract((prev) => ({ ...prev, tenantNationalId: e.target.value }))
                          }
                          placeholder={t('الرقم القومي (14 رقم)', 'National ID (14 digits)')}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100"
                        />
                      ) : isPaidBooking ? (
                        <div className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-700">
                          {contract.tenantNationalId || t('غير مدرج', 'Not provided')}
                        </div>
                      ) : (
                        <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs font-mono text-amber-800 select-none">
                          {MASKED_TEXT}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className={`rounded-xl p-3 border flex flex-col justify-between ${
                      isPaidBooking && contract.tenantSignedAtMs
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-slate-800">{t('توقيع / إمضاء المستأجر', 'Tenant Signature')}</span>
                        {isPaidBooking && contract.tenantSignedAtMs ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-500" />
                        )}
                      </div>
                      <div className="font-bold text-slate-900">
                        {!isPaidBooking
                          ? MASKED_TEXT
                          : contract.tenantSignedName || t('بانتظار التوقيع', 'Awaiting signature')}
                      </div>
                    </div>
                    {isPaidBooking && contract.tenantSignedAtMs && (
                      <div className="text-[11px] text-slate-600 mt-1">
                        {new Date(contract.tenantSignedAtMs).toLocaleString('ar-EG')}
                      </div>
                    )}
                  </div>
                </div>

                {!isPaidBooking ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-amber-950">
                    <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-extrabold text-xs">
                        {t(
                          'التوقيع الإلكتروني النهائي محجوب قبل إتمام الدفع',
                          'Final E-Signature Locked Until Payment'
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed text-amber-900">
                        {t(
                          'يمكنك مراجعة بنود العقد والشروط ومواصفات الوحدة الآن. يتاح التوقيع الإلكتروني النهائي وتظهر بيانات التواصل الكاملة والعنوان التفصيلي تلقائياً فور إتمام الدفع أونلاين وتأكيد الحجز.',
                          'You can review all contract clauses and unit specs now. Final e-signature, full contact details, and exact address are unlocked automatically once online payment is completed.'
                        )}
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {!hasCurrentUserSigned && (
                      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 space-y-3">
                        <div>
                          <label className="block font-bold text-slate-900 mb-1">
                            {userRoleInBooking === 'tenant'
                              ? t('التوقيع الإلكتروني للمستأجر (اكتب اسمك الكامل):', 'Tenant E-Signature (Full Name):')
                              : t('التوقيع الإلكتروني للمؤجر (اكتب اسمك الكامل):', 'Landlord E-Signature (Full Name):')}
                          </label>
                          <input
                            type="text"
                            value={signatureInputName}
                            onChange={(e) => setSignatureInputName(e.target.value)}
                            placeholder={t('الاسم الكامل كما يظهر في العقد', 'Full name as shown on contract')}
                            className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>

                        <label className="flex items-start gap-2 cursor-pointer text-slate-800">
                          <input
                            type="checkbox"
                            checked={agreedDisclaimer}
                            onChange={(e) => setAgreedDisclaimer(e.target.checked)}
                            className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                          />
                          <span className="leading-relaxed">
                            {t(
                              'أقر بمراجعتي وموافقتي الكاملة على جميع بنود هذا العقد الإلكتروني والشروط الإضافية وبنود المخالفة والتنويه القانوني الموضح أعلاه.',
                              'I confirm that I have reviewed and agreed to all contract clauses, additional/penalty terms, and the legal notice above.'
                            )}
                          </span>
                        </label>

                        <button
                          type="button"
                          disabled={signing}
                          onClick={() => void handleSignContract()}
                          className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition-colors"
                        >
                          <FileCheck2 className="w-4 h-4" />
                          <span>
                            {signing
                              ? t('جاري تسجيل التوقيع...', 'Recording signature...')
                              : t('اعتماد وتوقيع العقد إلكترونياً الآن', 'Approve & E-Sign Contract Now')}
                          </span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
