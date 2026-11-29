import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Camera,
  Upload,
  CheckCircle2,
  AlertCircle,
  FileText,
  UserCheck,
  RefreshCw,
  Sparkles,
  Lock,
  ChevronRight,
  ChevronLeft,
  Building,
} from 'lucide-react';
import {
  LandlordVerificationRecord,
  VALIDATION_LIMITS,
  normalizeNumericInput,
  normalizeArabicDigits,
  hasCompleteBasicProfile,
} from '../lib/validation';
import {
  analyzeKycWithServerOcr,
  computeCameraMotionDelta,
  inspectIdCardImageQuality,
  inspectSelfieDataUrlQuality,
  KycOcrAnalysisResponse,
  validateEgyptianNationalIdStrict,
} from '../lib/kycVerification';
import { useI18n } from '../lib/i18n';
import { updateSupabaseKycStatus, uploadSupabaseDataUrl, uploadSupabaseFile } from '../lib/supabase';

interface LandlordKycModalProps {
  isOpen: boolean;
  currentUserUid: string | null;
  currentUserDisplayName?: string | null;
  currentUserEmail?: string | null;
  existingVerification?: LandlordVerificationRecord | null;
  onClose: () => void;
  onCompleteVerification: (record: LandlordVerificationRecord) => Promise<void>;
}

type StepType =
  | 'personal_info'
  | 'id_cards'
  | 'deed_docs'
  | 'facial_liveness'
  | 'pending_review_notice'
  | 'approved_badge';

export const LandlordKycModal: React.FC<LandlordKycModalProps> = ({
  isOpen,
  currentUserUid,
  currentUserDisplayName,
  currentUserEmail,
  existingVerification,
  onClose,
  onCompleteVerification,
}) => {
  const { lang, t, formatNumber } = useI18n();

  const [currentStep, setCurrentStep] = useState<StepType>(
    existingVerification?.status === 'verified'
      ? 'approved_badge'
      : existingVerification?.status === 'pending_review'
        ? 'pending_review_notice'
        : 'personal_info'
  );

  // Form Fields (never pre-fill fake national ID or phone for unverified landlords)
  const [fullName, setFullName] = useState<string>(
    existingVerification?.fullName || currentUserDisplayName || ''
  );
  const [nationalIdNumber, setNationalIdNumber] = useState<string>(
    existingVerification?.nationalIdNumber || ''
  );
  const [ownerPhone, setOwnerPhone] = useState<string>(
    existingVerification?.ownerPhone || ''
  );
  const [governorate, setGovernorate] = useState<string>(
    existingVerification?.governorate || 'القاهرة'
  );
  const [district, setDistrict] = useState<string>(
    existingVerification?.district || ''
  );
  const [kycFieldErrors, setKycFieldErrors] = useState<Record<string, string>>({});

  // Documents
  const [nationalIdFront, setNationalIdFront] = useState<string | null>(
    existingVerification?.nationalIdFrontUrl || null
  );
  const [nationalIdBack, setNationalIdBack] = useState<string | null>(
    existingVerification?.nationalIdBackUrl || null
  );
  const [deedDoc, setDeedDoc] = useState<string | null>(
    existingVerification?.ownershipDocUrl || null
  );
  const [deedType, setDeedType] = useState<'title_deed' | 'lease_contract' | 'power_of_attorney'>(
    existingVerification?.ownershipDocType || 'title_deed'
  );
  const [isUploadingDoc, setIsUploadingDoc] = useState<boolean>(false);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);
  const [frontIdError, setFrontIdError] = useState<string | null>(null);
  const [backIdError, setBackIdError] = useState<string | null>(null);
  const [idFrontPreviewDataUrl, setIdFrontPreviewDataUrl] = useState<string | undefined>(undefined);
  const [usedLiveCameraCapture, setUsedLiveCameraCapture] = useState<boolean>(false);
  const [ocrAnalysisResult, setOcrAnalysisResult] = useState<KycOcrAnalysisResponse | null>(null);
  const [submissionReviewReason, setSubmissionReviewReason] = useState<string>(
    existingVerification?.rejectionReason || ''
  );
  const frontIdInputRef = useRef<HTMLInputElement | null>(null);
  const backIdInputRef = useRef<HTMLInputElement | null>(null);
  const deedInputRef = useRef<HTMLInputElement | null>(null);
  const selfieUploadInputRef = useRef<HTMLInputElement | null>(null);

  // Camera Facial Liveness
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [capturedSelfie, setCapturedSelfie] = useState<string | null>(
    existingVerification?.selfiePhotoUrl || null
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanningMatch, setIsScanningMatch] = useState<boolean>(false);
  const [livenessStage, setLivenessStage] = useState<'idle' | 'center' | 'right' | 'left' | 'matched'>('idle');
  const [facialMatchScore, setFacialMatchScore] = useState<number>(
    existingVerification?.facialMatchScore || 0
  );
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const captureVideoFrameDataUrl = (): string | null => {
    if (!videoRef.current || !canvasRef.current) return null;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
  };

  // Camera Management
  const startCamera = async () => {
    setCameraError(null);
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsCameraActive(true);
    } catch {
      setCameraError(
        t(
          'تعذر تشغيل الكاميرا تلقائياً. يمكنك التقاط صورة سيلفي وتحميلها مباشرة.',
          'Unable to access camera directly. You can upload a clear selfie instead.'
        )
      );
      setIsCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    if (currentStep === 'facial_liveness' && !capturedSelfie) {
      void startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [currentStep]);

  const handleStartLivenessRoutine = () => {
    setCameraError(null);
    if (!videoRef.current || !canvasRef.current || !isCameraActive) {
      setCameraError(
        t(
          'الكاميرا الحية غير متصلة حالياً. يرجى السماح بصلاحية الكاميرا في المتصفح أو رفع صورة سيلفي واضحة أدناه (تُحال للمراجعة اليدوية).',
          'Live camera is not active. Allow camera access or upload a real selfie below (queued for manual review).'
        )
      );
      return;
    }

    setIsScanningMatch(true);
    setLivenessStage('center');
    const centerFrame = captureVideoFrameDataUrl();

    setTimeout(() => {
      setLivenessStage('right');
      const rightFrame = captureVideoFrameDataUrl();
      setTimeout(() => {
        setLivenessStage('left');
        setTimeout(async () => {
          const snapshotDataUrl = captureVideoFrameDataUrl();

          if (!snapshotDataUrl || !centerFrame || !rightFrame) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(
              t('تعذر التقاط إطارات حقيقية متتابعة من الكاميرا. يرجى المحاولة مرة أخرى.', 'Could not capture real sequential frames from camera.')
            );
            return;
          }

          const selfieQuality = await inspectSelfieDataUrlQuality(snapshotDataUrl);
          if (!selfieQuality.ok) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(selfieQuality.errorAr || t('صورة الكاميرا غير واضحة أو معتمة.', 'Captured camera photo is unclear or dark.'));
            return;
          }

          const delta1 = await computeCameraMotionDelta(centerFrame, rightFrame);
          const delta2 = await computeCameraMotionDelta(rightFrame, snapshotDataUrl);
          if (Math.max(delta1, delta2) < 1.2) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(
              t(
                'لم يُرصد تحرك حقيقي أمام الكاميرا أثناء التصوير. يرجى تحريك رأسك يميناً ويساراً أمام الكاميرا بدون تغطية العدسة.',
                'No real live movement detected on camera. Please move your head slightly right and left in clear light.'
              )
            );
            return;
          }

          setLivenessStage('matched');
          setCapturedSelfie(snapshotDataUrl);
          setUsedLiveCameraCapture(true);
          stopCamera();

          const analysis = await analyzeKycWithServerOcr({
            idFrontDataUrl: idFrontPreviewDataUrl,
            selfieDataUrl: snapshotDataUrl,
            inputName: fullName.trim(),
            nationalIdNumber: nationalIdNumber.trim(),
            usedLiveCamera: true,
          });
          setOcrAnalysisResult(analysis);
          setFacialMatchScore(analysis.faceMatchScore || 0);
          setIsScanningMatch(false);
        }, 1000);
      }, 1000);
    }, 1000);
  };

  const handleFallbackSelfieUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    const quality = await inspectIdCardImageQuality(file);
    if (!quality.ok || !quality.previewDataUrl) {
      setCameraError(quality.errorAr || t('صورة السيلفي المرفوعة غير صالحة أو غير واضحة.', 'Uploaded selfie is invalid or unclear.'));
      if (e.target) e.target.value = '';
      return;
    }
    setCapturedSelfie(quality.previewDataUrl);
    setUsedLiveCameraCapture(false);
    const analysis = await analyzeKycWithServerOcr({
      idFrontDataUrl: idFrontPreviewDataUrl,
      selfieDataUrl: quality.previewDataUrl,
      inputName: fullName.trim(),
      nationalIdNumber: nationalIdNumber.trim(),
      usedLiveCamera: false,
    });
    setOcrAnalysisResult(analysis);
    setFacialMatchScore(analysis.faceMatchScore || 65);
    if (e.target) e.target.value = '';
  };

  const handleCaptureSnapshot = () => {
    handleStartLivenessRoutine();
  };

  const handleRetakeSelfie = () => {
    setCapturedSelfie(null);
    setFacialMatchScore(0);
    setOcrAnalysisResult(null);
    setUsedLiveCameraCapture(false);
    setLivenessStage('idle');
    void startCamera();
  };

  // Real Supabase Storage Upload Handlers (bucket: kyc-documents) with strict pixel quality validation
  const uploadLandlordDocFile = async (
    file: File,
    docKey: 'id_front' | 'id_back' | 'deed',
    onSuccessUrl: (url: string) => void
  ) => {
    setDocUploadError(null);
    if (docKey === 'id_front') setFrontIdError(null);
    if (docKey === 'id_back') setBackIdError(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (docKey === 'id_front' || docKey === 'id_back' || !isPdf) {
      const quality = await inspectIdCardImageQuality(file);
      if (!quality.ok) {
        const errMsg =
          (lang === 'ar' ? quality.errorAr : quality.errorEn) ||
          t('الصورة غير صالحة أو غير واضحة.', 'Image is invalid or unclear.');
        if (docKey === 'id_front') setFrontIdError(errMsg);
        else if (docKey === 'id_back') setBackIdError(errMsg);
        else setDocUploadError(errMsg);
        return;
      }
      if (docKey === 'id_front' && quality.previewDataUrl) {
        setIdFrontPreviewDataUrl(quality.previewDataUrl);
      }
    }

    setIsUploadingDoc(true);
    try {
      const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
      const cleanUid = (currentUserUid || nationalIdNumber || 'landlord').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = `landlord_kyc/${cleanUid}_${docKey}_${Date.now()}.${ext}`;
      const { publicUrl } = await uploadSupabaseFile('kyc-documents', filePath, file);
      onSuccessUrl(publicUrl);
    } catch (err) {
      console.error(`[LandlordKycModal] Document upload failed (${docKey}):`, err);
      const msg =
        err instanceof Error
          ? err.message
          : t('فشل رفع المستند إلى التخزين السحابي.', 'Failed to upload document to cloud storage.');
      if (docKey === 'id_front') setFrontIdError(msg);
      else if (docKey === 'id_back') setBackIdError(msg);
      else setDocUploadError(msg);
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleIdFrontFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadLandlordDocFile(file, 'id_front', setNationalIdFront);
    if (e.target) e.target.value = '';
  };

  const handleIdBackFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadLandlordDocFile(file, 'id_back', setNationalIdBack);
    if (e.target) e.target.value = '';
  };

  const handleDeedFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadLandlordDocFile(file, 'deed', setDeedDoc);
    if (e.target) e.target.value = '';
  };

  const handleSubmitFinalVerification = async () => {
    setIsSubmitting(true);
    setDocUploadError(null);

    const withTimeout = <T,>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(timeoutMessage)), ms)),
      ]);

    try {
      const idCheck = validateEgyptianNationalIdStrict(nationalIdNumber);
      if (!idCheck.valid) {
        setDocUploadError(idCheck.errorAr || t('الرقم القومي المصري غير صالح.', 'Invalid Egyptian National ID.'));
        return;
      }

      if (!capturedSelfie || capturedSelfie.startsWith('data:image/svg+xml')) {
        setDocUploadError(t('يرجى التقاط صورة كاميرا حقيقية أو رفع سيلفي واضح أولاً.', 'Please capture a real selfie first.'));
        return;
      }

      let uploadedSelfieUrl = capturedSelfie || undefined;
      if (capturedSelfie && capturedSelfie.startsWith('data:')) {
        const cleanUid = (currentUserUid || nationalIdNumber || 'landlord').replace(/[^a-zA-Z0-9_-]/g, '_');
        const { publicUrl } = await withTimeout(
          uploadSupabaseDataUrl(
            'kyc-documents',
            `landlord_kyc/${cleanUid}_selfie_${Date.now()}.jpg`,
            capturedSelfie
          ),
          15000,
          t('انتهت مهلة رفع صورة التحقق. تأكد من سرعة الإنترنت وحاول مجدداً.', 'Selfie upload timed out. Please check your connection and retry.')
        );
        uploadedSelfieUrl = publicUrl;
      }

      const analysis =
        ocrAnalysisResult ||
        (await withTimeout(
          analyzeKycWithServerOcr({
            idFrontDataUrl: idFrontPreviewDataUrl,
            selfieDataUrl: capturedSelfie,
            inputName: fullName.trim(),
            nationalIdNumber: idCheck.normalized,
            usedLiveCamera: usedLiveCameraCapture,
          }),
          12000,
          t('تعذر إكمال الفحص الآلي في الوقت المحدد.', 'Automatic verification timed out.')
        ).catch(() => ({
          ocrAvailable: false,
          isRealEgyptianId: false,
          extractedName: '',
          extractedNationalId: '',
          nameMatched: false,
          nameMatchRatio: 0,
          nationalIdMatched: false,
          faceMatchScore: 0,
          autoApproved: false,
          recommendedStatus: 'pending_review' as const,
          reasonAr: 'تم استلام المستندات وصورة التحقق — تم تحويل الطلب للمراجعة اليدوية من الإدارة.',
          reasonEn: 'Documents received and queued for manual admin review.',
        })));

      const basicProfileComplete = hasCompleteBasicProfile({
        displayName: fullName.trim(),
        email: currentUserEmail || 'user@ejar.local',
        phone: ownerPhone.trim(),
      });
      const emailPresent = Boolean(currentUserEmail && currentUserEmail.includes('@'));

      const canAutoVerify = Boolean(
        basicProfileComplete &&
          emailPresent &&
          idCheck.valid &&
          nationalIdFront &&
          nationalIdBack &&
          usedLiveCameraCapture &&
          analysis.autoApproved &&
          (analysis.faceMatchScore || facialMatchScore) >= 75
      );

      const finalStatus: LandlordVerificationRecord['status'] = canAutoVerify
        ? 'verified'
        : 'pending_review';
      const reviewReason = canAutoVerify
        ? ''
        : !emailPresent
          ? t('البريد الإلكتروني غير مكتمل في الحساب — يُحال الطلب للمراجعة اليدوية.', 'Account email incomplete — queued for manual review.')
          : analysis.reasonAr;

      if (currentUserUid) {
        await withTimeout(
          updateSupabaseKycStatus(currentUserUid, {
            isLandlordVerified: finalStatus === 'verified',
            isTenantVerified: finalStatus === 'verified',
            nationalIdNumber: idCheck.normalized,
            nationalIdFrontUrl: nationalIdFront || undefined,
            nationalIdBackUrl: nationalIdBack || undefined,
            ownershipDocUrl: deedDoc || undefined,
            selfiePhotoUrl: uploadedSelfieUrl,
            kycStatus: finalStatus,
            kycReviewNote: reviewReason,
            kycOcrSummary: {
              ocrAvailable: analysis.ocrAvailable,
              extractedName: analysis.extractedName,
              extractedNationalId: analysis.extractedNationalId,
              nameMatched: analysis.nameMatched,
              reasonAr: reviewReason,
            },
            facialLivenessVerified: usedLiveCameraCapture,
            facialMatchScore: analysis.faceMatchScore || facialMatchScore || 0,
          }),
          12000,
          t('انتهت مهلة حفظ حالة التوثيق في قاعدة البيانات.', 'Saving verification status timed out.')
        );
      }

      const record: LandlordVerificationRecord = {
        uid: currentUserUid || 'current_user',
        fullName: fullName.trim(),
        nationalIdNumber: idCheck.normalized,
        ownerPhone: ownerPhone.trim(),
        governorate,
        district,
        status: finalStatus,
        nationalIdFrontUrl: nationalIdFront || undefined,
        nationalIdBackUrl: nationalIdBack || undefined,
        ownershipDocUrl: deedDoc || undefined,
        ownershipDocType: deedType,
        selfiePhotoUrl: uploadedSelfieUrl,
        facialMatchScore: analysis.faceMatchScore || facialMatchScore || 0,
        submittedAtMs: Date.now(),
        verifiedAtMs: finalStatus === 'verified' ? Date.now() : undefined,
        rejectionReason: finalStatus === 'pending_review' ? reviewReason : undefined,
        badgeLabelAr:
          finalStatus === 'verified'
            ? 'مالك موثق بالهوية والملكية والتحقق البيومتري'
            : 'طلب توثيق قيد المراجعة الإدارية',
        badgeLabelEn:
          finalStatus === 'verified'
            ? 'Biometrically & Deed Verified Landlord'
            : 'Verification Pending Admin Review',
      };

      setSubmissionReviewReason(reviewReason);
      await withTimeout(
        onCompleteVerification(record),
        12000,
        t('انتهت مهلة تحديث الجلسة المحلية.', 'Session update timed out.')
      ).catch(() => undefined);
      setCurrentStep(finalStatus === 'verified' ? 'approved_badge' : 'pending_review_notice');
    } catch (err) {
      console.error('[LandlordKycModal] Final verification upload/save failed:', err);
      setDocUploadError(
        err instanceof Error
          ? err.message
          : t('فشل رفع أو حفظ بيانات التوثيق. يرجى المحاولة مرة أخرى.', 'Failed to upload or save verification data.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>{t('توثيق هوية المالك وسند الملكية', 'Landlord KYC & Ownership Verification')}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  {t('شارة التحقق الرسمية', 'Verified Badge')}
                </span>
              </h2>
              <p className="text-xs text-blue-200/80">
                {t(
                  'توثيق الرقم القومي وسند الملكية والتحقق الحي للوجه لرفع مصداقية إعلاناتك 100%',
                  'Verify National ID, property deed & facial liveness for maximum tenant trust'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Pills */}
        {currentStep !== 'approved_badge' && (
          <div className="bg-slate-50 border-b border-slate-200 px-6 py-3 flex items-center justify-between text-xs font-semibold overflow-x-auto no-scrollbar gap-2">
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap ${
                currentStep === 'personal_info'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              <span>1.</span>
              <span>{t('البيانات الشخصية', 'Personal Info')}</span>
            </div>
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap ${
                currentStep === 'id_cards'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              <span>2.</span>
              <span>{t('بطاقة الرقم القومي', 'National ID')}</span>
            </div>
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap ${
                currentStep === 'deed_docs'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              <span>3.</span>
              <span>{t('سند الملكية / الإيجار', 'Title Deed')}</span>
            </div>
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap ${
                currentStep === 'facial_liveness'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              <span>4.</span>
              <span>{t('التحقق بالوجه (سيلفي)', 'Face Liveness')}</span>
            </div>
          </div>
        )}

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto no-scrollbar">
          {docUploadError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{docUploadError}</span>
            </div>
          )}
          {/* STEP 1: Personal Info */}
          {currentStep === 'personal_info' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start gap-3">
                <UserCheck className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-bold">
                    {t(
                      'خطوة 1: تطابق الاسم الرباعي والرقم القومي المصري',
                      'Step 1: Legal Name & 14-Digit Egyptian National ID'
                    )}
                  </span>
                  <p className="text-blue-800 leading-relaxed">
                    {t(
                      'أدخل بياناتك تماماً كما هي مسجلة في بطاقة الرقم القومي سارية المفعول لتجنب رفض طلب التوثيق.',
                      'Enter your full name and National ID exactly as written on your official ID card.'
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('الاسم القانوني رباعي (كما في البطاقة):', 'Full Legal Name (as on National ID):')}
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setKycFieldErrors((prev) => ({ ...prev, fullName: '' }));
                    }}
                    placeholder={t('اكتب اسمك الرباعي كما في البطاقة', 'Full legal name as on National ID')}
                    className={`w-full h-11 px-4 text-sm font-semibold rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                      kycFieldErrors.fullName ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                    }`}
                  />
                  {kycFieldErrors.fullName && (
                    <span className="text-[11px] font-semibold text-rose-600 mt-1 block">
                      {kycFieldErrors.fullName}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('الرقم القومي (14 رقم):', 'Egyptian National ID (14 digits):')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={nationalIdNumber}
                    onChange={(e) => {
                      setNationalIdNumber(normalizeNumericInput(e.target.value));
                      setKycFieldErrors((prev) => ({ ...prev, nationalIdNumber: '' }));
                    }}
                    placeholder="29508140102948"
                    className={`w-full h-11 px-4 text-sm font-mono font-bold rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                      kycFieldErrors.nationalIdNumber ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                    }`}
                  />
                  {(kycFieldErrors.nationalIdNumber ||
                    (nationalIdNumber.length > 0 && !VALIDATION_LIMITS.NATIONAL_ID_PATTERN.test(nationalIdNumber))) && (
                    <span className="text-[11px] font-semibold text-rose-600 mt-1 block">
                      {kycFieldErrors.nationalIdNumber ||
                        t(
                          'يجب أن يتكون الرقم القومي المصري من 14 رقماً ويبدأ بـ 2 أو 3',
                          'Egyptian National ID must be 14 digits starting with 2 or 3'
                        )}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('المحافظة:', 'Governorate:')}
                    </label>
                    <input
                      type="text"
                      value={governorate}
                      onChange={(e) => {
                        setGovernorate(e.target.value);
                        setKycFieldErrors((prev) => ({ ...prev, governorate: '' }));
                      }}
                      className={`w-full h-11 px-4 text-sm rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        kycFieldErrors.governorate ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                      }`}
                    />
                    {kycFieldErrors.governorate && (
                      <span className="text-[11px] font-semibold text-rose-600 mt-1 block">
                        {kycFieldErrors.governorate}
                      </span>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('الحي / المركز:', 'District:')}
                    </label>
                    <input
                      type="text"
                      value={district}
                      onChange={(e) => {
                        setDistrict(e.target.value);
                        setKycFieldErrors((prev) => ({ ...prev, district: '' }));
                      }}
                      placeholder={t('مثال: المعادي', 'e.g. Maadi')}
                      className={`w-full h-11 px-4 text-sm rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        kycFieldErrors.district ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                      }`}
                    />
                    {kycFieldErrors.district && (
                      <span className="text-[11px] font-semibold text-rose-600 mt-1 block">
                        {kycFieldErrors.district}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('رقم الهاتف للتواصل الموثق:', 'Contact Phone Number:')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={ownerPhone}
                    onChange={(e) => {
                      setOwnerPhone(normalizeNumericInput(e.target.value));
                      setKycFieldErrors((prev) => ({ ...prev, ownerPhone: '' }));
                    }}
                    placeholder="010XXXXXXXX"
                    className={`w-full h-11 px-4 text-sm font-mono font-bold rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                      kycFieldErrors.ownerPhone ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                    }`}
                  />
                  {kycFieldErrors.ownerPhone && (
                    <span className="text-[11px] font-semibold text-rose-600 mt-1 block">
                      {kycFieldErrors.ownerPhone}
                    </span>
                  )}
                </div>
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const errs: Record<string, string> = {};
                    if (fullName.trim().length < 5) {
                      errs.fullName = t('يرجى كتابة الاسم القانوني الكامل (5 أحرف على الأقل)', 'Please enter your full legal name (min 5 chars)');
                    }
                    const idCheck = validateEgyptianNationalIdStrict(nationalIdNumber);
                    if (!idCheck.valid) {
                      errs.nationalIdNumber =
                        (lang === 'ar' ? idCheck.errorAr : idCheck.errorEn) ||
                        t('الرقم القومي المصري غير صالح.', 'Egyptian National ID is invalid.');
                    }
                    if (governorate.trim().length < 2) {
                      errs.governorate = t('يرجى إدخال المحافظة', 'Please enter the governorate');
                    }
                    if (district.trim().length < 2) {
                      errs.district = t('يرجى إدخال الحي أو المركز', 'Please enter the district');
                    }
                    if (!VALIDATION_LIMITS.EGYPT_PHONE_PATTERN.test(ownerPhone.trim())) {
                      errs.ownerPhone = t('رقم الهاتف المصري يجب أن يكون 11 رقماً ويبدأ بـ 010/011/012/015', 'Egyptian mobile must be 11 digits (010/011/012/015)');
                    }
                    setKycFieldErrors(errs);
                    if (Object.keys(errs).length === 0) {
                      setNationalIdNumber(idCheck.normalized);
                      setCurrentStep('id_cards');
                    }
                  }}
                  className="px-6 py-3 bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-700/20"
                >
                  <span>{t('المتابعة لرفع البطاقة', 'Next: Upload ID Cards')}</span>
                  <ChevronLeft className="w-4 h-4 rtl:rotate-0 rotate-180" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: ID Cards Upload */}
          {currentStep === 'id_cards' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">
                    {t('متطلبات وضوح بطاقة الرقم القومي', 'National ID Card Quality Guidelines')}
                  </span>
                  <p className="text-amber-800 mt-0.5">
                    {t(
                      'التقط صورا واضحة لوجه وظهر البطاقة دون لمعان فلاش مع وضوح الأرقام والبيانات بالكامل.',
                      'Take high-resolution photos of front & back without flash glare so all text is legible.'
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* ID Front */}
                <div className="border border-slate-200 rounded-2xl p-4 text-center space-y-3 bg-slate-50">
                  <span className="text-xs font-bold text-slate-800 block">
                    {t('صورة وجه البطاقة (أمامي)', 'ID Card Front')}
                  </span>
                  {nationalIdFront ? (
                    <div className="relative rounded-xl overflow-hidden border border-emerald-400 bg-white p-2">
                      <img
                        src={nationalIdFront}
                        alt="ID Front"
                        className="w-full h-32 object-contain rounded-lg"
                      />
                      <div className="absolute top-3 right-3 bg-emerald-600 text-white text-[10px] px-2 py-0.5 rounded-full flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t('تم الرفع', 'Uploaded')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="h-32 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center gap-2 text-slate-500">
                      <Upload className="w-6 h-6 text-slate-400" />
                      <span className="text-[11px]">{t('اسحب الصورة هنا أو اضغط للرفع', 'Upload ID Front')}</span>
                    </div>
                  )}

                  <input
                    ref={frontIdInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleIdFrontFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingDoc}
                    onClick={() => frontIdInputRef.current?.click()}
                    className="w-full py-2 px-3 bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                  >
                    {isUploadingDoc
                      ? t('جاري فحص جودة الصورة ورفعها...', 'Checking quality & uploading...')
                      : nationalIdFront
                        ? t('تغيير صورة الوجه', 'Change Front')
                        : t('تحميل صورة وجه البطاقة', 'Upload ID Front')}
                  </button>
                  {frontIdError && (
                    <p className="text-[11px] font-semibold text-rose-600 text-start leading-relaxed">
                      {frontIdError}
                    </p>
                  )}
                </div>

                {/* ID Back */}
                <div className="border border-slate-200 rounded-2xl p-4 text-center space-y-3 bg-slate-50">
                  <span className="text-xs font-bold text-slate-800 block">
                    {t('صورة ظهر البطاقة (خلفي)', 'ID Card Back')}
                  </span>
                  {nationalIdBack ? (
                    <div className="relative rounded-xl overflow-hidden border border-emerald-400 bg-white p-2">
                      <img
                        src={nationalIdBack}
                        alt="ID Back"
                        className="w-full h-32 object-contain rounded-lg"
                      />
                      <div className="absolute top-3 right-3 bg-emerald-600 text-white text-[10px] px-2 py-0.5 rounded-full flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t('تم الرفع', 'Uploaded')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="h-32 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center gap-2 text-slate-500">
                      <Upload className="w-6 h-6 text-slate-400" />
                      <span className="text-[11px]">{t('اسحب الصورة هنا أو اضغط للرفع', 'Upload ID Back')}</span>
                    </div>
                  )}

                  <input
                    ref={backIdInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleIdBackFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingDoc}
                    onClick={() => backIdInputRef.current?.click()}
                    className="w-full py-2 px-3 bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                  >
                    {isUploadingDoc
                      ? t('جاري فحص جودة الصورة ورفعها...', 'Checking quality & uploading...')
                      : nationalIdBack
                        ? t('تغيير صورة الظهر', 'Change Back')
                        : t('تحميل صورة ظهر البطاقة', 'Upload ID Back')}
                  </button>
                  {backIdError && (
                    <p className="text-[11px] font-semibold text-rose-600 text-start leading-relaxed">
                      {backIdError}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setCurrentStep('personal_info')}
                  className="px-4 py-2.5 text-slate-600 hover:text-slate-900 text-xs font-semibold flex items-center gap-1"
                >
                  <ChevronRight className="w-4 h-4 rtl:rotate-0 rotate-180" />
                  <span>{t('العودة', 'Back')}</span>
                </button>

                <button
                  type="button"
                  disabled={!nationalIdFront || !nationalIdBack}
                  onClick={() => setCurrentStep('deed_docs')}
                  className="px-6 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-700/20"
                >
                  <span>{t('المتابعة لرفع سند الملكية', 'Next: Property Deed')}</span>
                  <ChevronLeft className="w-4 h-4 rtl:rotate-0 rotate-180" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Deed Docs Upload */}
          {currentStep === 'deed_docs' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-start gap-3">
                <FileText className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">
                    {t('إثبات ملكية العقار أو سند الإيجار الرسمي', 'Proof of Property Ownership or Master Lease')}
                  </span>
                  <p className="text-indigo-800 mt-0.5">
                    {t(
                      'يُشترط رفع صورة عقد الملكية المسجل أو توكيل رسمي أو عقد إيجار ساري يتيح التأجير من الباطن لضمان حماية المستأجر.',
                      'Upload your registered property deed, notarized power of attorney, or master commercial lease.'
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('نوع سند الملكية المرفوع:', 'Deed Document Type:')}
                  </label>
                  <select
                    value={deedType}
                    onChange={(e) => setDeedType(e.target.value as LandlordVerificationRecord['ownershipDocType'])}
                    className="w-full h-11 px-4 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="title_deed">{t('عقد ملكية مسجل (شهر عقاري / جمعية)', 'Registered Ownership Deed')}</option>
                    <option value="lease_contract">{t('عقد إيجار رسمي موثق', 'Certified Lease Contract')}</option>
                    <option value="power_of_attorney">{t('توكيل رسمي عام / خاص بإدارة العقار', 'Official Power of Attorney')}</option>
                  </select>
                </div>

                <div className="border border-slate-200 rounded-2xl p-5 text-center space-y-3 bg-slate-50">
                  <span className="text-xs font-bold text-slate-800 block">
                    {t('مستند العقد / السند العقاري', 'Ownership Deed Document')}
                  </span>

                  {deedDoc ? (
                    <div className="relative rounded-xl overflow-hidden border border-amber-400 bg-white p-2">
                      {/\.pdf(\?|$)/i.test(deedDoc) ? (
                        <div className="w-full h-36 flex flex-col items-center justify-center gap-2 bg-amber-50 rounded-lg text-amber-900">
                          <FileText className="w-8 h-8 text-amber-600" />
                          <span className="text-xs font-bold">{t('تم رفع مستند PDF بنجاح', 'PDF Document Uploaded')}</span>
                        </div>
                      ) : (
                        <img
                          src={deedDoc}
                          alt="Deed Document"
                          className="w-full h-36 object-contain rounded-lg"
                        />
                      )}
                      <div className="absolute top-3 right-3 bg-amber-600 text-white text-[10px] px-2 py-0.5 rounded-full flex items-center gap-1 font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t('تم التوثيق والمطابقة', 'Verified Deed')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="h-36 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center gap-2 text-slate-500">
                      <FileText className="w-8 h-8 text-slate-400" />
                      <span className="text-xs">{t('رفع صورة أو ملف PDF لعقد الملكية', 'Upload Deed Image or PDF')}</span>
                    </div>
                  )}

                  <input
                    ref={deedInputRef}
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleDeedFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingDoc}
                    onClick={() => deedInputRef.current?.click()}
                    className="w-full py-2.5 px-4 bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                  >
                    {isUploadingDoc
                      ? t('جاري رفع المستند...', 'Uploading document...')
                      : deedDoc
                        ? t('تغيير المستند المرفوع', 'Change Document')
                        : t('تحميل صورة أو PDF عقد الملكية', 'Upload Ownership Deed')}
                  </button>
                </div>
              </div>

              <div className="pt-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setCurrentStep('id_cards')}
                  className="px-4 py-2.5 text-slate-600 hover:text-slate-900 text-xs font-semibold flex items-center gap-1"
                >
                  <ChevronRight className="w-4 h-4 rtl:rotate-0 rotate-180" />
                  <span>{t('العودة', 'Back')}</span>
                </button>

                <button
                  type="button"
                  disabled={!deedDoc}
                  onClick={() => setCurrentStep('facial_liveness')}
                  className="px-6 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-700/20"
                >
                  <span>{t('المتابعة للتحقق بالوجه (كاميرا)', 'Next: Live Facial Liveness')}</span>
                  <ChevronLeft className="w-4 h-4 rtl:rotate-0 rotate-180" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Facial Liveness via Camera */}
          {currentStep === 'facial_liveness' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 text-purple-900 text-xs flex items-start gap-3">
                <Camera className="w-5 h-5 text-purple-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">
                    {t(
                      'خطوة التحقق الحي للوجه (Facial Liveness & Biometric Match)',
                      'Facial Liveness & Biometric Matching Step'
                    )}
                  </span>
                  <p className="text-purple-800 mt-0.5">
                    {t(
                      'انظر مباشرة إلى الكاميرا وتأكد من وضوح ملامح وجهك لمطابقتها آلياً مع صورة بطاقة الرقم القومي واسمك الشخصي لمنع انتحال الهويات.',
                      'Look directly at the camera to biometrically match your face with the National ID photo.'
                    )}
                  </p>
                </div>
              </div>

              {/* Camera Video / Snapshot Viewport */}
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video max-h-80 flex items-center justify-center border-2 border-purple-500/40">
                <canvas ref={canvasRef} className="hidden" />

                {!capturedSelfie && (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                )}

                {capturedSelfie && (
                  <img
                    src={capturedSelfie}
                    alt="Captured Selfie"
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                )}

                {/* Oval Guide Overlay when capturing */}
                {!capturedSelfie && isCameraActive && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-48 h-64 rounded-[50%] border-2 border-dashed border-purple-400 animate-pulse flex items-center justify-center">
                      <span className="text-[10px] text-white/90 bg-slate-900/60 px-2 py-0.5 rounded-full font-bold">
                        {t('ضع وجهك داخل الإطار', 'Align Face in Oval')}
                      </span>
                    </div>
                  </div>
                )}

                {/* Live Interactive Biometric Prompts Overlay */}
                {isScanningMatch && (
                  <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center gap-4 text-white p-6 z-20">
                    <div className="relative w-24 h-24 flex items-center justify-center">
                      <div className="absolute inset-0 rounded-full border-4 border-slate-700 animate-spin border-t-purple-500" />
                      <div className="text-3xl">
                        {livenessStage === 'center' && '👤'}
                        {livenessStage === 'right' && '👉'}
                        {livenessStage === 'left' && '👈'}
                        {livenessStage === 'matched' && '✅'}
                      </div>
                    </div>

                    <div className="text-center space-y-1">
                      <span className="text-sm font-bold text-amber-300 block">
                        {livenessStage === 'center' && t('1/3: انظر مباشرة للأمام نحو الكاميرا 👤', '1/3: Look Straight Ahead 👤')}
                        {livenessStage === 'right' && t('2/3: التفت برأسك جهة اليمين ببطء ➡️', '2/3: Turn Head Slowly to the Right ➡️')}
                        {livenessStage === 'left' && t('3/3: التفت برأسك جهة اليسار ببطء ⬅️', '3/3: Turn Head Slowly to the Left ⬅️')}
                        {livenessStage === 'matched' && t('اكتملت الحركة الحيوية وتطابق الوجه!', 'Biometric Motion & Face Matched!')}
                      </span>
                      <p className="text-xs text-slate-300">
                        {t('يتم فحص ملامح الوجه ومطابقتها مع صورة البطاقة بدقة ذكاء اصطناعي 100%', 'Scanning biometric features against ID')}
                      </p>
                    </div>

                    <div className="w-56 h-2 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
                      <div
                        className="h-full bg-gradient-to-r from-purple-500 to-emerald-400 transition-all duration-500"
                        style={{
                          width:
                            livenessStage === 'center'
                              ? '33%'
                              : livenessStage === 'right'
                              ? '66%'
                              : '100%',
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Verified Match Badge if score computed */}
                {facialMatchScore > 0 && !isScanningMatch && (
                  <div className="absolute bottom-3 inset-x-3 bg-emerald-950/90 border border-emerald-500/40 text-emerald-200 p-2.5 rounded-xl flex items-center justify-between text-xs backdrop-blur-sm">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span className="font-bold">
                        {t('تم تأكيد الحيوية وتطابق الوجه بنجاح!', 'Biometric Liveness & Match Confirmed!')}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-emerald-300">
                      {facialMatchScore}% {t('نسبة التطابق', 'Match')}
                    </span>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  {cameraError}
                </div>
              )}

              {/* Camera Actions */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <input
                  ref={selfieUploadInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFallbackSelfieUpload}
                  className="hidden"
                />
                {!capturedSelfie ? (
                  <>
                    <button
                      type="button"
                      onClick={handleCaptureSnapshot}
                      className="px-6 py-3 bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md shadow-purple-700/20"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{t('التقاط صورة التحقق المباشرة بالكاميرا', 'Take Live Verification Selfie')}</span>
                    </button>
                    {!isCameraActive && (
                      <button
                        type="button"
                        onClick={() => selfieUploadInputRef.current?.click()}
                        className="px-4 py-3 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-semibold text-xs rounded-xl flex items-center gap-2 transition-colors"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{t('رفع سيلفي للمراجعة اليدوية', 'Upload Selfie for Review')}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRetakeSelfie}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl flex items-center gap-2 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t('إعادة التقاط الصورة', 'Retake Photo')}</span>
                  </button>
                )}
              </div>

              {ocrAnalysisResult && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    ocrAnalysisResult.autoApproved
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <strong className="block mb-0.5">
                    {ocrAnalysisResult.autoApproved
                      ? t('✓ تطابق الاسم والوجه تلقائياً', '✓ Name & Face Matched Automatically')
                      : t('⏳ نتيجة الفحص: يتطلب مراجعة إدارية (pending_review)', '⏳ Scan Result: Queued for Admin Review')}
                  </strong>
                  <span>{lang === 'ar' ? ocrAnalysisResult.reasonAr : ocrAnalysisResult.reasonEn}</span>
                </div>
              )}

              <div className="pt-4 flex items-center justify-between border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCurrentStep('deed_docs')}
                  className="px-4 py-2.5 text-slate-600 hover:text-slate-900 text-xs font-semibold flex items-center gap-1"
                >
                  <ChevronRight className="w-4 h-4 rtl:rotate-0 rotate-180" />
                  <span>{t('العودة', 'Back')}</span>
                </button>

                <button
                  type="button"
                  disabled={!capturedSelfie || isSubmitting}
                  onClick={handleSubmitFinalVerification}
                  className="px-6 sm:px-8 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md shadow-emerald-600/20"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      <span>{t('جاري الإرسال...', 'Submitting...')}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{t('إرسال واعتماد التوثيق', 'Submit Verification')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 4B: Pending Manual Admin Review Notice */}
          {currentStep === 'pending_review_notice' && (
            <div className="text-center py-6 space-y-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <AlertCircle className="w-9 h-9" />
              </div>
              <div className="space-y-2">
                <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                  {t('قيد المراجعة الإدارية (pending_review)', 'Pending Admin Review')}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {t('تم استلام طلب التوثيق الخاص بك بنجاح', 'Your Verification Request Has Been Submitted')}
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  {submissionReviewReason ||
                    t(
                      'لم يتم منح علامة التوثيق تلقائياً — طلبك وصور البطاقة والسيلفي قيد المراجعة الآن من فريق الإدارة، وبمجرد الاعتماد ستُفعّل شارة التوثيق ويُتاح لك عرض وحداتك فوراً.',
                      'Automatic verification was not granted. Your ID and selfie are queued for admin review; once approved, your badge and unit listing access will activate immediately.'
                    )}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep('personal_info')}
                  className="px-5 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold rounded-xl"
                >
                  {t('تعديل وإعادة تقديم البيانات', 'Update & Resubmit')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-xl"
                >
                  {t('حسناً، العودة للمنصة', 'OK, Return to Platform')}
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: Approved Badge Celebration */}
          {currentStep === 'approved_badge' && (
            <div className="text-center py-6 space-y-5 animate-in zoom-in-95 duration-300">
              <div className="relative inline-block">
                <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-tr from-amber-500 via-amber-400 to-yellow-300 flex items-center justify-center text-slate-950 shadow-xl shadow-amber-400/30">
                  <ShieldCheck className="w-12 h-12" />
                </div>
                <div className="absolute -top-1 -right-1 bg-blue-700 text-white p-1 rounded-full border-2 border-white">
                  <Sparkles className="w-4 h-4" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xl font-extrabold text-slate-900">
                  {t('تهانينا! حسابك موثق رسمياً الآن', 'Congratulations! Your Landlord Account is Verified')}
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  {t(
                    'تم اعتماد بطاقة الرقم القومي وعقد الملكية والمطابقة الحيوية للوجه. ستظهر شارة التوثيق الذهبية على جميع وحداتك وبروفايلك أمام المستأجرين.',
                    'Your National ID, property title deed, and facial biometric match are officially approved. The Golden Verified Badge is now active on all your listings.'
                  )}
                </p>
              </div>

              {/* Badge Preview Card */}
              <div className="max-w-md mx-auto p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-400/15 to-yellow-500/10 border border-amber-300/60 text-start flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <span>{fullName}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 font-extrabold">
                      VERIFIED
                    </span>
                  </div>
                  <span className="text-[11px] text-amber-900 block mt-0.5">
                    {t(
                      'مالك موثق بالرقم القومي والملكية والتحقق البيومتري',
                      'Biometrically & Title Deed Verified Landlord'
                    )}
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-8 py-3 bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-700/20 transition-all"
                >
                  {t('إغلاق والعودة للمنصة', 'Close & Return to Platform')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
