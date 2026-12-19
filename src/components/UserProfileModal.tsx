import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  User,
  ShieldCheck,
  ShieldAlert,
  Wallet,
  Building,
  FileText,
  Phone,
  Mail,
  Calendar,
  LogOut,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCw,
  Camera,
  Upload,
  CreditCard,
  Lock,
  PlusCircle,
  Check,
  Zap,
  Eye,
  Copy,
  FileCheck,
  Receipt,
  Image as ImageIcon,
  Clock,
  BadgeCheck,
  ExternalLink,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { UserAccountData } from './AuthModal';
import {
  analyzeKycWithServerOcr,
  computeCameraMotionDelta,
  inspectIdCardImageQuality,
  inspectSelfieDataUrlQuality,
  validateEgyptianNationalIdStrict,
} from '../lib/kycVerification';
import {
  TenantWalletRecord,
  LandlordVerificationRecord,
  normalizeNumericInput,
  PaymentMethodType,
  VALIDATION_LIMITS,
  computeProfileCompletionPct,
} from '../lib/validation';
import { isPlatformAdminEmail } from '../lib/firebase';
import {
  supabase,
  updateSupabaseKycStatus,
  uploadSupabaseDataUrl,
  uploadSupabaseFile,
  upsertSupabaseProfile,
} from '../lib/supabase';

export interface UserProfileModalProps {
  isOpen: boolean;
  userData: UserAccountData | null;
  wallet: TenantWalletRecord;
  landlordVerification: LandlordVerificationRecord | null;
  onClose: () => void;
  onDepositWallet: (
    amountEgp: number,
    method: PaymentMethodType,
    reference: string,
    receiptScreenshotUrl?: string
  ) => Promise<void>;
  onApproveDeposit?: (txId: string) => Promise<void>;
  onSignOut: () => void;
  onUpdateUserData?: (updated: UserAccountData) => void;
  isBlueVerified?: boolean;
  initialTab?: 'profile' | 'kyc';
  onOpenFullKycPage?: () => void;
  onOpenPublicProfile?: () => void;
}

// Validation logic for real Egyptian National ID (Anti-Fake)
function validateEgyptianNationalId(id: string): {
  isValid: boolean;
  birthDate?: string;
  governorate?: string;
  gender?: 'male' | 'female';
  error?: string;
} {
  const clean = id.trim();
  if (clean.length !== 14 || !/^\d{14}$/.test(clean)) {
    return { isValid: false, error: 'الرقم القومي يجب أن يتكون من 14 رقماً بالضبط' };
  }

  const centuryDigit = parseInt(clean[0], 10);
  if (centuryDigit !== 2 && centuryDigit !== 3) {
    return { isValid: false, error: 'الرقم الأول يجب أن يكون 2 (مواليد 1900-1999) أو 3 (مواليد 2000 فما فوق)' };
  }

  const century = centuryDigit === 2 ? 1900 : 2000;
  const year = century + parseInt(clean.substring(1, 3), 10);
  const month = parseInt(clean.substring(3, 5), 10);
  const day = parseInt(clean.substring(5, 7), 10);

  if (month < 1 || month > 12) {
    return { isValid: false, error: 'شهر الميلاد في الرقم القومي غير صحيح' };
  }
  if (day < 1 || day > 31) {
    return { isValid: false, error: 'يوم الميلاد في الرقم القومي غير صحيح' };
  }

  const currentYear = new Date().getFullYear();
  if (year > currentYear || currentYear - year < 16) {
    return { isValid: false, error: 'يجب أن يكون صاحب الحساب 16 عاماً على الأقل' };
  }

  const govCode = clean.substring(7, 9);
  const govMap: Record<string, string> = {
    '01': 'القاهرة',
    '02': 'الإسكندرية',
    '03': 'بورسعيد',
    '04': 'السويس',
    '11': 'دمياط',
    '12': 'الدقهلية',
    '13': 'الشرقية',
    '14': 'القليوبية',
    '15': 'كفر الشيخ',
    '16': 'الغربية',
    '17': 'المنوفية',
    '18': 'البحيرة',
    '19': 'الإسماعيلية',
    '21': 'الجيزة',
    '22': 'بني سويف',
    '23': 'الفيوم',
    '24': 'المنيا',
    '25': 'أسيوط',
    '26': 'سوهاج',
    '27': 'قنا',
    '28': 'أسوان',
    '29': 'الأقصر',
    '31': 'البحر الأحمر',
    '32': 'الوادي الجديد',
    '33': 'مطروح',
    '34': 'شمال سيناء',
    '35': 'جنوب سيناء',
  };

  const governorate = govMap[govCode];
  if (!governorate) {
    return { isValid: false, error: 'كود المحافظة في الرقم القومي غير صحيح (رقم غير مصري)' };
  }

  const genderDigit = parseInt(clean[12], 10);
  const gender = genderDigit % 2 === 1 ? 'male' : 'female';

  return {
    isValid: true,
    birthDate: `${day}/${month}/${year}`,
    governorate,
    gender,
  };
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  userData,
  wallet,
  landlordVerification,
  onClose,
  onDepositWallet,
  onApproveDeposit,
  onSignOut,
  onUpdateUserData,
  isBlueVerified = false,
  initialTab = 'profile',
  onOpenFullKycPage,
  onOpenPublicProfile,
}) => {
  const { lang, t, formatTimeAgo, formatNumber } = useI18n();

  // Active Sub-tab inside user profile (only Profile & Identity Verification)
  const [activeTab, setActiveTab] = useState<'profile' | 'kyc'>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'profile');
    }
  }, [isOpen, initialTab]);

  // Basic Profile Edit
  const [isEditing, setIsEditing] = useState(false);
  const [editedName, setEditedName] = useState(userData?.displayName || '');
  const [editedPhone, setEditedPhone] = useState(userData?.phone || '');
  const [profilePhoto, setProfilePhoto] = useState<string>(
    userData?.photoUrl || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(userData?.displayName || 'user')}`
  );
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoUploadMessage, setPhotoUploadMessage] = useState<string | null>(null);

  // Phone Direct Save State (Egyptian mobile)
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneSuccessMsg, setPhoneSuccessMsg] = useState<string | null>(null);
  const [isSavingPhone, setIsSavingPhone] = useState<boolean>(false);
  const isPhoneVerified = VALIDATION_LIMITS.EGYPT_PHONE_PATTERN.test(
    String(userData?.phone || editedPhone || '').trim()
  );

  // National ID & Unified Live Camera KYC State
  const [nationalIdText, setNationalIdText] = useState<string>(
    userData?.nationalIdNumber || landlordVerification?.nationalIdNumber || ''
  );
  const [idFrontPhoto, setIdFrontPhoto] = useState<string | null>(
    userData?.nationalIdFrontUrl || landlordVerification?.nationalIdFrontUrl || null
  );
  const [idBackPhoto, setIdBackPhoto] = useState<string | null>(
    userData?.nationalIdBackUrl || landlordVerification?.nationalIdBackUrl || null
  );
  const [idFrontPreviewDataUrl, setIdFrontPreviewDataUrl] = useState<string | undefined>(undefined);
  const [isUploadingKycPhoto, setIsUploadingKycPhoto] = useState<boolean>(false);
  const [kycUploadError, setKycUploadError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [capturedSelfie, setCapturedSelfie] = useState<string | null>(
    userData?.selfiePhotoUrl || landlordVerification?.selfiePhotoUrl || null
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [livenessStage, setLivenessStage] = useState<'idle' | 'center' | 'right' | 'left' | 'done'>('idle');
  const [isScanningMatch, setIsScanningMatch] = useState<boolean>(false);
  const [isSubmittingKyc, setIsSubmittingKyc] = useState<boolean>(false);
  const [kycSubmitMessage, setKycSubmitMessage] = useState<string | null>(null);

  const rawKycStatus = userData?.kycStatus || landlordVerification?.status || 'unverified';
  const kycStatus: 'verified' | 'pending_review' | 'rejected' | 'unverified' =
    isBlueVerified || rawKycStatus === 'verified'
      ? 'verified'
      : rawKycStatus === 'pending_review'
        ? 'pending_review'
        : rawKycStatus === 'rejected'
          ? 'rejected'
          : 'unverified';
  const isIdVerified = kycStatus === 'verified';
  const isLivenessVerified = Boolean(
    userData?.facialLivenessVerified ||
      (userData?.facialMatchScore && userData.facialMatchScore > 0) ||
      (landlordVerification?.facialMatchScore && landlordVerification.facialMatchScore > 0)
  );
  const livenessScore = userData?.facialMatchScore || landlordVerification?.facialMatchScore || 0;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const frontIdInputRef = useRef<HTMLInputElement>(null);
  const backIdInputRef = useRef<HTMLInputElement>(null);

  const stopKycCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'kyc') {
      stopKycCamera();
    }
    return () => {
      stopKycCamera();
    };
  }, [isOpen, activeTab]);

  // Sync props when opened or updated via Realtime
  useEffect(() => {
    if (userData) {
      setEditedName(userData.displayName);
      setEditedPhone(userData.phone);
      if (userData.photoUrl) setProfilePhoto(userData.photoUrl);
      if (userData.nationalIdNumber || landlordVerification?.nationalIdNumber) {
        setNationalIdText(userData.nationalIdNumber || landlordVerification?.nationalIdNumber || '');
      }
      if (userData.nationalIdFrontUrl || landlordVerification?.nationalIdFrontUrl) {
        setIdFrontPhoto(userData.nationalIdFrontUrl || landlordVerification?.nationalIdFrontUrl || null);
      }
      if (userData.nationalIdBackUrl || landlordVerification?.nationalIdBackUrl) {
        setIdBackPhoto(userData.nationalIdBackUrl || landlordVerification?.nationalIdBackUrl || null);
      }
      if (userData.selfiePhotoUrl || landlordVerification?.selfiePhotoUrl) {
        setCapturedSelfie(userData.selfiePhotoUrl || landlordVerification?.selfiePhotoUrl || null);
      }
    }
  }, [userData, landlordVerification]);

  if (!isOpen || !userData) return null;

  const isLandlord = userData.role === 'landlord';
  const isPlatformAdmin = Boolean(userData.isAdmin || isPlatformAdminEmail(userData.email));

  // Check if user has uploaded a custom personal profile photo
  const hasCustomPhoto = Boolean(
    (profilePhoto && !profilePhoto.includes('dicebear.com/7.x/initials')) ||
    (userData.photoUrl && !userData.photoUrl.includes('dicebear.com/7.x/initials'))
  );

  // Unified Profile Completion Percentage (shared with top header)
  const completionItems = [
    {
      id: 'info',
      label: t('الاسم والبيانات الأساسية', 'Basic Name & Info'),
      weight: 20,
      done: isPlatformAdmin || editedName.trim().length >= 3,
    },
    {
      id: 'photo',
      label: t('صورة البروفايل الشخصية', 'Profile Picture'),
      weight: 20,
      done: isPlatformAdmin || hasCustomPhoto,
    },
    {
      id: 'phone',
      label: t('رقم الموبايل المصري الصحيح', 'Valid Egyptian Mobile Number'),
      weight: 20,
      done: isPlatformAdmin || isPhoneVerified,
    },
    {
      id: 'nid',
      label: t('بطاقة الرقم القومي المصرية (14 رقم)', 'Egyptian National ID (14 digits)'),
      weight: 20,
      done: isPlatformAdmin || (isIdVerified && Boolean(idFrontPhoto)),
    },
    {
      id: 'liveness',
      label: t('التصوير الحي ومطابقة الوجه بالكاميرا', 'Live Camera Facial Check'),
      weight: 20,
      done: isPlatformAdmin || isLivenessVerified,
    },
  ];

  const completionPercentage = computeProfileCompletionPct({
    displayName: editedName,
    email: userData.email,
    phone: editedPhone || userData.phone,
    photoUrl: profilePhoto,
    nationalIdFrontUrl: idFrontPhoto || userData.nationalIdFrontUrl,
    isIdVerified,
    isLandlordVerified: userData.isLandlordVerified,
    isTenantVerified: userData.isTenantVerified,
    kycStatus: userData.kycStatus || landlordVerification?.status,
    facialLivenessVerified: userData.facialLivenessVerified,
    facialMatchScore: livenessScore,
    isAdmin: isPlatformAdmin,
  });

  // Real-time Egyptian National ID validation
  const idValidationResult = validateEgyptianNationalId(nationalIdText);

  // Handle Upload Profile Photo to Supabase Storage (bucket: avatars)
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userData) return;
    setIsUploadingPhoto(true);
    setPhotoUploadMessage(null);
    try {
      const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
      const cleanUid = userData.uid.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = `${cleanUid}_${Date.now()}.${ext}`;
      const { publicUrl } = await uploadSupabaseFile('avatars', filePath, file, {
        maxWidth: 600,
        maxHeight: 600,
        quality: 0.82,
      });

      const updated: UserAccountData = { ...userData, photoUrl: publicUrl };

      // Persist publicUrl to Supabase Database (profiles table)
      await upsertSupabaseProfile(updated);

      // Sync with Supabase Auth metadata (best-effort for custom-auth sessions)
      try {
        await supabase.auth.updateUser({
          data: {
            avatar_url: publicUrl,
            photo_url: publicUrl,
          },
        });
      } catch (authErr) {
        console.warn('[Supabase Auth avatar metadata sync skipped]:', authErr);
      }

      setProfilePhoto(publicUrl);
      onUpdateUserData?.(updated);
      try {
        localStorage.setItem('ejar_custom_user', JSON.stringify(updated));
        localStorage.setItem('ejar_custom_photo', publicUrl);
        if (userData.uid) localStorage.setItem(`ejar_photo_${userData.uid}`, publicUrl);
        if (userData.email) localStorage.setItem(`ejar_photo_${userData.email.toLowerCase()}`, publicUrl);
      } catch {}

      setPhotoUploadMessage(
        t('تم رفع الصورة الشخصية وحفظ الرابط في قاعدة البيانات بنجاح ✓', 'Profile photo uploaded & saved to database ✓')
      );
    } catch (err) {
      console.error('[UserProfileModal] Avatar upload failed:', err);
      setPhotoUploadMessage(
        err instanceof Error
          ? err.message
          : t('حدث خطأ أثناء رفع الصورة إلى Supabase Storage', 'Failed to upload avatar to Supabase Storage')
      );
    } finally {
      setIsUploadingPhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  // Handle ID Front & Back Photo Upload to Supabase Storage (bucket: kyc-documents) with strict quality check
  const handleIdFrontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userData) return;
    setIsUploadingKycPhoto(true);
    setKycUploadError(null);
    try {
      const quality = await inspectIdCardImageQuality(file);
      if (!quality.ok) {
        setKycUploadError(quality.errorAr || t('صورة وجه البطاقة غير واضحة أو غير صالحة.', 'ID front image is invalid or unclear.'));
        return;
      }
      if (quality.previewDataUrl) {
        setIdFrontPreviewDataUrl(quality.previewDataUrl);
      }
      const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
      const cleanUid = userData.uid.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = `kyc/${cleanUid}_id_front_${Date.now()}.${ext}`;
      const { publicUrl } = await uploadSupabaseFile('kyc-documents', filePath, file);
      setIdFrontPhoto(publicUrl);
      await updateSupabaseKycStatus(userData.uid, { nationalIdFrontUrl: publicUrl });
    } catch (err) {
      console.error('[UserProfileModal] KYC ID Front upload failed:', err);
      setKycUploadError(
        err instanceof Error
          ? err.message
          : t('فشل رفع صورة وجه البطاقة إلى التخزين السحابي', 'Failed to upload ID front to cloud storage')
      );
    } finally {
      setIsUploadingKycPhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleIdBackUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userData) return;
    setIsUploadingKycPhoto(true);
    setKycUploadError(null);
    try {
      const quality = await inspectIdCardImageQuality(file);
      if (!quality.ok) {
        setKycUploadError(quality.errorAr || t('صورة ظهر البطاقة غير واضحة أو غير صالحة.', 'ID back image is invalid or unclear.'));
        return;
      }
      const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
      const cleanUid = userData.uid.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = `kyc/${cleanUid}_id_back_${Date.now()}.${ext}`;
      const { publicUrl } = await uploadSupabaseFile('kyc-documents', filePath, file);
      setIdBackPhoto(publicUrl);
      await updateSupabaseKycStatus(userData.uid, { nationalIdBackUrl: publicUrl });
    } catch (err) {
      console.error('[UserProfileModal] KYC ID Back upload failed:', err);
      setKycUploadError(
        err instanceof Error
          ? err.message
          : t('فشل رفع صورة ظهر البطاقة إلى التخزين السحابي', 'Failed to upload ID back to cloud storage')
      );
    } finally {
      setIsUploadingKycPhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSaveBasicInfo = async () => {
    if (!editedName.trim()) return;
    const cleanPhone = normalizeNumericInput(editedPhone).trim();
    if (cleanPhone && !VALIDATION_LIMITS.EGYPT_PHONE_PATTERN.test(cleanPhone)) {
      setPhoneError(t('رقم الموبايل يجب أن يتكون من 11 رقماً ويبدأ بـ 010 أو 011 أو 012 أو 015', 'Egyptian mobile must be 11 digits starting with 010/011/012/015'));
      return;
    }
    setPhoneError(null);
    const updated: UserAccountData = {
      ...userData,
      displayName: editedName.trim(),
      phone: cleanPhone,
      photoUrl: profilePhoto,
    };
    onUpdateUserData?.(updated);
    await upsertSupabaseProfile(updated).catch(() => undefined);
    setIsEditing(false);
  };

  const startKycCamera = async () => {
    setCameraError(null);
    try {
      stopKycCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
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
        t('تعذر فتح الكاميرا. يرجى السماح بصلاحية الكاميرا في المتصفح ثم المحاولة مجدداً.', 'Could not access camera. Please allow camera permission and try again.')
      );
      setIsCameraActive(false);
    }
  };

  const captureVideoFrame = (): string | null => {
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

  const handleCaptureLiveSelfie = () => {
    setCameraError(null);
    if (!videoRef.current || !canvasRef.current || !isCameraActive) {
      setCameraError(t('يرجى تشغيل الكاميرا الحية أولاً قبل التقاط الصورة.', 'Please start the live camera first.'));
      return;
    }
    setIsScanningMatch(true);
    setLivenessStage('center');
    const centerFrame = captureVideoFrame();

    setTimeout(() => {
      setLivenessStage('right');
      const rightFrame = captureVideoFrame();
      setTimeout(() => {
        setLivenessStage('left');
        setTimeout(async () => {
          const finalFrame = captureVideoFrame();
          if (!finalFrame || !centerFrame || !rightFrame) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(t('تعذر التقاط الصورة من الكاميرا. يرجى المحاولة مرة أخرى.', 'Failed to capture camera frame.'));
            return;
          }
          const quality = await inspectSelfieDataUrlQuality(finalFrame);
          if (!quality.ok) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(quality.errorAr || t('الصورة الملتقطة غير واضحة أو معتمة.', 'Captured photo is unclear or dark.'));
            return;
          }
          const d1 = await computeCameraMotionDelta(centerFrame, rightFrame);
          const d2 = await computeCameraMotionDelta(rightFrame, finalFrame);
          if (Math.max(d1, d2) < 1.2) {
            setIsScanningMatch(false);
            setLivenessStage('idle');
            setCameraError(t('لم يُرصد تحرك حقيقي أمام الكاميرا. يرجى تحريك رأسك يميناً ويساراً أثناء الالتقاط.', 'No live movement detected. Please move your head gently while capturing.'));
            return;
          }
          setLivenessStage('done');
          setCapturedSelfie(finalFrame);
          setIsScanningMatch(false);
          stopKycCamera();
        }, 900);
      }, 900);
    }, 900);
  };

  const handleSubmitUnifiedKyc = async () => {
    setKycUploadError(null);
    setKycSubmitMessage(null);

    const strictCheck = validateEgyptianNationalIdStrict(nationalIdText);
    if (!strictCheck.valid || !idValidationResult.isValid) {
      setKycUploadError(strictCheck.errorAr || idValidationResult.error || t('يرجى إدخال الرقم القومي المصري الصحيح (14 رقماً).', 'Invalid 14-digit National ID.'));
      return;
    }
    if (!idFrontPhoto || !idBackPhoto) {
      setKycUploadError(t('يرجى رفع صورتي وجه وظهر البطاقة أولاً.', 'Please upload both front and back ID photos first.'));
      return;
    }
    if (!capturedSelfie) {
      setKycUploadError(t('يرجى التقاط صورة الوجه بالكاميرا الحية أولاً.', 'Please capture your live camera photo first.'));
      return;
    }

    const withTimeout = <T,>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(timeoutMessage)), ms)),
      ]);

    setIsSubmittingKyc(true);
    try {
      let uploadedSelfieUrl = capturedSelfie;
      if (capturedSelfie.startsWith('data:')) {
        const cleanUid = userData.uid.replace(/[^a-zA-Z0-9_-]/g, '_');
        const { publicUrl } = await withTimeout(
          uploadSupabaseDataUrl('kyc-documents', `kyc/${cleanUid}_selfie_${Date.now()}.jpg`, capturedSelfie),
          15000,
          t('انتهت مهلة رفع صورة الوجه. تأكد من الإنترنت وحاول مجدداً.', 'Selfie upload timed out.')
        );
        uploadedSelfieUrl = publicUrl;
        setCapturedSelfie(publicUrl);
      }

      const analysis = await withTimeout(
        analyzeKycWithServerOcr({
          idFrontDataUrl: idFrontPreviewDataUrl,
          selfieDataUrl: capturedSelfie.startsWith('data:') ? capturedSelfie : undefined,
          inputName: (editedName || userData.displayName).trim(),
          nationalIdNumber: strictCheck.normalized,
          usedLiveCamera: true,
        }),
        12000,
        t('تعذر التحقق الآلي السريع، تم تحويل الطلب للمراجعة اليدوية.', 'Auto check timed out; routed to manual review.')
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
        reasonAr: 'تم استلام مستنداتك وصورة الكاميرا الحية — طلبك قيد المراجعة الإدارية الآن.',
        reasonEn: 'Documents received and queued for admin review.',
      }));

      const nextStatus: 'verified' | 'pending_review' =
        analysis.autoApproved && hasCustomPhoto && isPhoneVerified ? 'verified' : 'pending_review';
      const reviewNote = nextStatus === 'verified' ? '' : analysis.reasonAr;

      await withTimeout(
        updateSupabaseKycStatus(userData.uid, {
          isLandlordVerified: nextStatus === 'verified' && userData.role === 'landlord',
          isTenantVerified: nextStatus === 'verified',
          nationalIdNumber: strictCheck.normalized,
          nationalIdFrontUrl: idFrontPhoto,
          nationalIdBackUrl: idBackPhoto,
          selfiePhotoUrl: uploadedSelfieUrl,
          kycStatus: nextStatus,
          kycReviewNote: reviewNote,
          facialLivenessVerified: true,
          facialMatchScore: analysis.faceMatchScore || 0,
        }),
        12000,
        t('انتهت مهلة حفظ طلب التوثيق.', 'Saving verification timed out.')
      );

      const updated: UserAccountData = {
        ...userData,
        nationalIdNumber: strictCheck.normalized,
        nationalIdFrontUrl: idFrontPhoto,
        nationalIdBackUrl: idBackPhoto,
        selfiePhotoUrl: uploadedSelfieUrl,
        kycStatus: nextStatus,
        kycReviewNote: reviewNote,
        isLandlordVerified: nextStatus === 'verified' && userData.role === 'landlord',
        isTenantVerified: nextStatus === 'verified',
        facialLivenessVerified: true,
        facialMatchScore: analysis.faceMatchScore || 0,
      };
      onUpdateUserData?.(updated);
      try {
        localStorage.setItem('ejar_custom_user', JSON.stringify(updated));
      } catch {}

      setKycSubmitMessage(
        nextStatus === 'verified'
          ? t('تم اعتماد توثيق حسابك رسمياً بنجاح ✓', 'Your identity verification is officially approved ✓')
          : t('تم إرسال طلب التوثيق للمراجعة الإدارية بنجاح ✓', 'Verification request submitted for admin review ✓')
      );
    } catch (err) {
      setKycUploadError(
        err instanceof Error ? err.message : t('تعذر إرسال طلب التوثيق. يرجى المحاولة مجدداً.', 'Failed to submit verification.')
      );
    } finally {
      setIsSubmittingKyc(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-4 sm:my-6">
        {/* Cover Header */}
        <div className="min-h-[124px] bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 relative px-5 pt-4 pb-16 sm:pb-14 flex flex-col justify-between text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-blue-100 px-3 py-1 bg-white/10 rounded-full border border-white/15">
              {t('إدارة الحساب والتوثيق', 'Account & Verification Hub')}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 mt-2">
            <span className="text-[11px] text-blue-200 font-mono truncate">
              ID: {userData.uid.slice(0, 10)}
            </span>
            <div className="flex items-center gap-1.5 text-xs text-amber-300 font-bold shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isLandlord
                  ? t('حساب مالك عقار', 'Landlord Account')
                  : isBlueVerified
                    ? t('حساب مستأجر موثق', 'Verified Tenant')
                    : t('حساب مستأجر', 'Tenant Account')}
              </span>
            </div>
          </div>
        </div>

        {/* Profile Head Strip: Avatar, Role, & Progress */}
        <div className="px-6 pt-0 pb-4 relative border-b border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 mb-4">
            {/* Avatar with Camera Overlay */}
            <div className="flex items-end gap-3.5 min-w-0">
              <div className="relative group shrink-0">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border-4 border-white shadow-xl overflow-hidden bg-slate-100">
                  <img
                    src={profilePhoto}
                    alt={userData.displayName}
                    className="w-full h-full object-cover"
                  />
                </div>
                {/* Camera upload button */}
                <button
                  type="button"
                  disabled={isUploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  title={t('تغيير ورفع صورة البروفايل', 'Upload Profile Picture')}
                  className="absolute bottom-1 right-1 rtl:right-auto rtl:left-1 w-8 h-8 rounded-full bg-blue-700 hover:bg-blue-800 text-white flex items-center justify-center border-2 border-white shadow-md transition-transform group-hover:scale-110 disabled:opacity-50"
                >
                  {isUploadingPhoto ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />

                {(isBlueVerified || isPlatformAdmin) && (
                  <div
                    title={t('حساب موثق رسمياً بالعلامة الزرقاء', 'Officially Blue-Badge Verified Account')}
                    className="absolute -top-2 -right-2 rtl:-right-auto rtl:-left-2 w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center border-2 border-white shadow-md"
                  >
                    <BadgeCheck className="w-4 h-4 text-white" />
                  </div>
                )}
              </div>

              <div className="min-w-0 pt-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 break-words leading-snug">
                    {userData.displayName}
                  </h3>
                  {(isBlueVerified || isPlatformAdmin) && (
                    <span title={t('حساب موثق بالعلامة الزرقاء', 'Blue Verified Account')}>
                      <BadgeCheck className="w-5 h-5 fill-blue-500 text-white drop-shadow-sm shrink-0" />
                    </span>
                  )}
                  {onOpenPublicProfile && (
                    <button
                      type="button"
                      onClick={onOpenPublicProfile}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2 py-0.5 rounded-lg transition-colors"
                      title={t('معاينة صفحتي الشخصية العامة كما يراها الآخرون والتقييمات', 'View public profile')}
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{t('بروفايلي العام والتقييمات', 'Public Profile')}</span>
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{userData.email}</p>
                <div className="flex items-center gap-2 mt-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      isLandlord
                        ? 'bg-amber-50 text-amber-900 border-amber-200'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    }`}
                  >
                    {isLandlord ? <Building className="w-3 h-3 text-amber-600" /> : <User className="w-3 h-3 text-emerald-600" />}
                    <span>{isLandlord ? t('مالك عقارات', 'Property Landlord') : t('مستأجر', 'Tenant')}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Profile Completion Dynamic Percentage Widget */}
            <div className="p-3 rounded-2xl bg-gradient-to-br from-slate-50 to-blue-50/50 border border-slate-200 sm:min-w-[200px] space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-slate-700">{t('نسبة اكتمال الحساب', 'Profile Completion')}</span>
                <span className={`font-mono text-sm ${isBlueVerified || isPlatformAdmin ? 'text-emerald-700' : 'text-blue-700'}`}>
                  {completionPercentage}%
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-700 rounded-full ${
                    isBlueVerified || isPlatformAdmin
                      ? 'bg-emerald-600'
                      : completionPercentage >= 75
                      ? 'bg-blue-600'
                      : 'bg-amber-500'
                  }`}
                  style={{ width: `${completionPercentage}%` }}
                />
              </div>
              <p className="text-[10px] font-semibold">
                {isBlueVerified || isPlatformAdmin ? (
                  <span className="text-emerald-700">{t('حساب موثق ومكتمل ✓', 'Verified & Complete ✓')}</span>
                ) : kycStatus === 'pending_review' ? (
                  <span className="text-amber-700">{t('طلبك قيد المراجعة الإدارية', 'Pending Admin Review')}</span>
                ) : kycStatus === 'rejected' ? (
                  <span className="text-rose-700">{t('طلب التوثيق مرفوض — يرجى المراجعة', 'Verification Rejected')}</span>
                ) : (
                  <span className="text-slate-500">{t('حساب غير موثق — أكمل خطوات إثبات الهوية', 'Unverified — complete identity steps')}</span>
                )}
              </p>
            </div>
          </div>

          {/* Internal Hub Navigation Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2">
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`flex-1 py-2 px-3 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'profile'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>{t('ملفي الشخصي وبياناتي', 'My Profile & Info')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('kyc')}
              className={`flex-1 py-2 px-3 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'kyc'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {isPlatformAdmin
                  ? t('التحقق الإداري الرسمي', 'Official Admin Verification')
                  : t('توثيق الهوية والبطاقة', 'Identity Verification')}
              </span>
              {(isIdVerified || isPlatformAdmin) && <Check className="w-3 h-3 text-emerald-400" />}
            </button>
          </div>
        </div>

        {/* Tab 1: Profile & Basic Info */}
        {activeTab === 'profile' && (
          <div className="p-6 space-y-5 max-h-[55vh] overflow-y-auto no-scrollbar">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <span className="text-xs font-bold text-slate-800">
                  {t('البيانات الأساسية وتفاصيل الحساب', 'Basic Info & Profile Details')}
                </span>
                {!isEditing ? (
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="px-3 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white"
                  >
                    {t('تعديل البيانات', 'Edit')}
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900"
                    >
                      {t('إلغاء', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveBasicInfo}
                      className="px-3.5 py-1 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                    >
                      {t('حفظ', 'Save')}
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {t('الاسم بالكامل', 'Full Name')}
                  </label>
                  {!isEditing ? (
                    <div className="text-xs font-bold text-slate-900">{userData.displayName}</div>
                  ) : (
                    <input
                      type="text"
                      value={editedName}
                      onChange={(e) => setEditedName(e.target.value)}
                      className="w-full h-9 px-3 text-xs rounded-xl border border-slate-300 bg-white"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {t('البريد الإلكتروني', 'Email Address')}
                  </label>
                  <div className="text-xs font-mono text-slate-800">{userData.email}</div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {t('رقم الهاتف المحمول', 'Phone Number')}
                  </label>
                  {!isEditing ? (
                    <div className="text-xs font-mono font-bold text-slate-900">
                      <span>{userData.phone || t('غير مسجل', 'Not set')}</span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={11}
                        placeholder="01012345678"
                        value={editedPhone}
                        onChange={(e) => {
                          setEditedPhone(normalizeNumericInput(e.target.value));
                          setPhoneError(null);
                        }}
                        className="w-full h-9 px-3 text-xs font-mono rounded-xl border border-slate-300 bg-white"
                      />
                      {phoneError && (
                        <p className="text-[11px] font-semibold text-rose-700">{phoneError}</p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {t('نوع الحساب بالمنصة', 'Account Role')}
                  </label>
                  <div className="text-xs font-bold text-slate-900">
                    {isLandlord
                      ? t('مالك عقارات ومؤجر', 'Landlord')
                      : isBlueVerified
                        ? t('مستأجر موثق', 'Verified Tenant')
                        : t('مستأجر', 'Tenant')}
                  </div>
                </div>
              </div>
            </div>

            {/* Verification checklist progress inside profile (5 Pillars - 20% each) */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-800 block">
                {t('مراحل اكتمال الملف والتوثيق الرسمي (5 متطلبات - 20% لكل منها):', 'Official Verification Progress (5 Pillars - 20% each):')}
              </span>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden bg-white">
                {/* 1. Basic Info */}
                <div className="p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${editedName.trim().length >= 3 ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="font-semibold text-slate-800">{t('1. الاسم والبيانات الأساسية', '1. Basic Name & Info')}</span>
                  </div>
                  {editedName.trim().length >= 3 ? (
                    <span className="font-mono text-emerald-700 font-bold text-[11px]">20% ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      {t('إكمال الاسم', 'Add Name')}
                    </button>
                  )}
                </div>

                {/* 2. Profile Photo */}
                <div className="p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${hasCustomPhoto ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="font-semibold text-slate-800">{t('2. رفع صورة البروفايل الشخصية', '2. Profile Picture')}</span>
                  </div>
                  {hasCustomPhoto ? (
                    <span className="font-mono text-emerald-700 font-bold text-[11px]">20% ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      {t('رفع الصورة الآن', 'Upload Photo')}
                    </button>
                  )}
                </div>

                {/* 3. Mobile Number */}
                <div className="p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${isPhoneVerified ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="font-semibold text-slate-800">{t('3. رقم الموبايل المصري الصحيح', '3. Valid Egyptian Mobile Number')}</span>
                  </div>
                  {isPhoneVerified ? (
                    <span className="font-mono text-emerald-700 font-bold text-[11px]">20% ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      {t('إضافة الموبايل', 'Add Mobile')}
                    </button>
                  )}
                </div>

                {/* 4. Real National ID */}
                <div className="p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${isIdVerified && idFrontPhoto ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="font-semibold text-slate-800">{t('4. بطاقة الرقم القومي المصرية الأصلية (Anti-Fake)', '4. Official Egyptian National ID')}</span>
                  </div>
                  {isIdVerified && idFrontPhoto ? (
                    <span className="font-mono text-emerald-700 font-bold text-[11px]">20% ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('kyc')}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      {t('إضافة البطاقة', 'Verify ID')}
                    </button>
                  )}
                </div>

                {/* 5. Biometric Facial Liveness */}
                <div className="p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${isLivenessVerified ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span className="font-semibold text-slate-800">{t('5. الفحص البيومتري لحيوية الوجه (Facial Liveness)', '5. Facial Liveness Check')}</span>
                  </div>
                  {isLivenessVerified ? (
                    <span className="font-mono text-emerald-700 font-bold text-[11px]">20% ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('kyc')}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      {t('فحص الوجه', 'Start Liveness')}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onSignOut();
              }}
              className="w-full py-2.5 px-4 text-xs font-bold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{t('تسجيل الخروج من الحساب', 'Sign Out')}</span>
            </button>
          </div>
        )}

        {/* Tab 2: Identity & Card Verification (or Official Admin Verification) */}
        {activeTab === 'kyc' && isPlatformAdmin && (
          <div className="p-6 space-y-4">
            <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 space-y-2.5">
              <div className="flex items-center gap-2.5 text-blue-900 font-bold text-sm">
                <BadgeCheck className="w-5 h-5 text-blue-600" />
                <span>{t('حساب إدارة المنصة الرسمي موثق تلقائياً', 'Official Platform Admin Account Verified')}</span>
              </div>
              <p className="text-xs text-blue-800 leading-relaxed">
                {t(
                  'حساب إدارة ومالك المنصة الرسمي موثّق بطبيعة دوره الإداري في منصة إيجار ولا يتطلب رفع بطاقة شخصية أو تصوير سيلفي. يقتصر دور هذا الحساب على الإدارة والمراجعة واعتماد التوثيق وإعدادات المنصة.',
                  'The official Platform Admin account is verified by its administrative role and does not require personal ID or selfie uploads.'
                )}
              </p>
            </div>
          </div>
        )}

        {activeTab === 'kyc' && !isPlatformAdmin && (
          <div className="p-6 space-y-5 max-h-[55vh] overflow-y-auto no-scrollbar">
            {/* Real Truthful Verification Status Banner */}
            {kycStatus === 'verified' ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-start gap-2.5">
                <BadgeCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm font-bold">{t('حسابك موثق ومعتمد رسمياً ✓', 'Account Officially Verified ✓')}</strong>
                  <span className="text-emerald-800">{t('تم اعتماد بياناتك وبطاقة الرقم القومي والتصوير الحي من إدارة المنصة.', 'Your National ID and live camera check have been approved.')}</span>
                </div>
              </div>
            ) : kycStatus === 'pending_review' ? (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm font-bold">{t('طلبك قيد المراجعة الإدارية', 'Verification Request Under Review')}</strong>
                  <span className="text-amber-800">{userData.kycReviewNote || landlordVerification?.rejectionReason || t('يتم مراجعة مستنداتك وصورة الوجه من فريق الإدارة وسنُشعرك فور الاعتماد.', 'Your documents are being reviewed by the admin team.')}</span>
                </div>
              </div>
            ) : kycStatus === 'rejected' ? (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <strong className="block text-sm font-bold">{t('تم رفض طلب التوثيق', 'Verification Request Rejected')}</strong>
                  <p className="text-rose-800">
                    {t('السبب:', 'Reason:')} {userData.kycReviewNote || landlordVerification?.rejectionReason || t('يرجى التأكد من وضوح صور البطاقة ومطابقة البيانات وإعادة التقديم.', 'Please check document clarity and resubmit.')}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-800 text-xs flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm font-bold">{t('حساب غير موثق — أكمل خطوات إثبات الهوية', 'Account Unverified — Complete Identity Steps')}</strong>
                  <span className="text-slate-600">{t('أدخل الرقم القومي، ارفع وجه وظهر البطاقة، ثم التقط صورة وجهك بالكاميرا الحية واضغط إرسال للمراجعة.', 'Enter your 14-digit National ID, upload front & back ID photos, capture a live selfie, and submit for review.')}</span>
                </div>
              </div>
            )}

            {/* Step 1: 14-Digit Egyptian National ID */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center gap-2 font-bold text-xs text-slate-900">
                <FileText className="w-4 h-4 text-blue-700" />
                <span>{t('1. إدخال الرقم القومي المصري (14 رقماً)', '1. Egyptian National ID (14 digits)')}</span>
              </div>

              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={14}
                  inputMode="numeric"
                  value={nationalIdText}
                  onChange={(e) => setNationalIdText(normalizeNumericInput(e.target.value))}
                  placeholder="29508140102948"
                  className="w-full h-10 px-3.5 text-xs font-mono font-bold tracking-wider rounded-xl border border-slate-300 bg-white"
                />

                {nationalIdText.length > 0 && (
                  <div className="pt-1">
                    {idValidationResult.isValid ? (
                      <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                        <span>{t('تاريخ الميلاد:', 'DOB:')} <strong>{idValidationResult.birthDate}</strong></span>
                        <span>{t('المحافظة:', 'Gov:')} <strong>{idValidationResult.governorate}</strong></span>
                        <span>{t('النوع:', 'Gender:')} <strong>{idValidationResult.gender === 'male' ? t('ذكر', 'Male') : t('أنثى', 'Female')}</strong></span>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{idValidationResult.error}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Step 2: Front & Back ID Card Photos */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center gap-2 font-bold text-xs text-slate-900">
                <Upload className="w-4 h-4 text-blue-700" />
                <span>{t('2. رفع / تصوير وجه البطاقة وظهر البطاقة', '2. Upload Front & Back ID Photos')}</span>
              </div>

              <input ref={frontIdInputRef} type="file" accept="image/*" onChange={handleIdFrontUpload} className="hidden" />
              <input ref={backIdInputRef} type="file" accept="image/*" onChange={handleIdBackUpload} className="hidden" />

              <div className="grid grid-cols-2 gap-2">
                <div
                  onClick={() => !isUploadingKycPhoto && frontIdInputRef.current?.click()}
                  className="p-3 rounded-xl border border-dashed border-slate-300 hover:border-blue-500 bg-white cursor-pointer text-center space-y-1 transition-colors"
                >
                  <Upload className="w-4 h-4 mx-auto text-blue-700" />
                  <span className="text-[11px] font-bold text-slate-800 block">
                    {isUploadingKycPhoto
                      ? t('جاري الرفع...', 'Uploading...')
                      : idFrontPhoto
                        ? t('وجه البطاقة (تم الرفع) ✓', 'Front ID Uploaded ✓')
                        : t('رفع وجه البطاقة', 'Upload Front ID')}
                  </span>
                </div>

                <div
                  onClick={() => !isUploadingKycPhoto && backIdInputRef.current?.click()}
                  className="p-3 rounded-xl border border-dashed border-slate-300 hover:border-blue-500 bg-white cursor-pointer text-center space-y-1 transition-colors"
                >
                  <Upload className="w-4 h-4 mx-auto text-blue-700" />
                  <span className="text-[11px] font-bold text-slate-800 block">
                    {isUploadingKycPhoto
                      ? t('جاري الرفع...', 'Uploading...')
                      : idBackPhoto
                        ? t('ظهر البطاقة (تم الرفع) ✓', 'Back ID Uploaded ✓')
                        : t('رفع ظهر البطاقة', 'Upload Back ID')}
                  </span>
                </div>
              </div>
            </div>

            {/* Step 3: Live Camera Selfie Capture */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-xs text-slate-900">
                  <Camera className="w-4 h-4 text-blue-700" />
                  <span>{t('3. التقاط صورة الوجه بالكاميرا الحية', '3. Live Camera Face Capture')}</span>
                </div>
                {capturedSelfie && (
                  <button
                    type="button"
                    onClick={() => {
                      setCapturedSelfie(null);
                      setLivenessStage('idle');
                      void startKycCamera();
                    }}
                    className="text-[11px] font-bold text-blue-700 hover:underline"
                  >
                    {t('إعادة الالتقاط', 'Retake')}
                  </button>
                )}
              </div>

              {cameraError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{cameraError}</span>
                </div>
              )}

              {capturedSelfie ? (
                <div className="flex items-center gap-3 bg-white p-2.5 rounded-xl border border-slate-200">
                  <img src={capturedSelfie} alt="Selfie" className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
                  <div className="text-xs space-y-0.5">
                    <span className="font-bold text-emerald-700 block">{t('تم التقاط صورة الوجه بنجاح ✓', 'Live selfie captured ✓')}</span>
                    <span className="text-[11px] text-slate-500 block">{t('جاهز للإرسال مع صور البطاقة للمراجعة.', 'Ready to submit with ID photos.')}</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {isCameraActive ? (
                    <div className="space-y-2">
                      <div className="relative rounded-xl overflow-hidden bg-black aspect-video border border-slate-300">
                        <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                        {isScanningMatch && (
                          <div className="absolute inset-x-0 bottom-2 text-center">
                            <span className="px-3 py-1 rounded-full bg-slate-900/80 text-white text-xs font-bold">
                              {livenessStage === 'center' && t('انظر للأمام...', 'Look straight...')}
                              {livenessStage === 'right' && t('حرّك رأسك قليلاً لليمين...', 'Turn slightly right...')}
                              {livenessStage === 'left' && t('حرّك رأسك قليلاً لليسار...', 'Turn slightly left...')}
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isScanningMatch}
                        onClick={handleCaptureLiveSelfie}
                        className="w-full py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{isScanningMatch ? t('جاري الالتقاط والتحقق...', 'Capturing...') : t('التقاط صورة الوجه الآن', 'Capture Live Photo')}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startKycCamera()}
                      className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{t('تشغيل الكاميرا الحية', 'Start Live Camera')}</span>
                    </button>
                  )}
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              )}
            </div>

            {kycUploadError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{kycUploadError}</span>
              </div>
            )}

            {kycSubmitMessage && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>{kycSubmitMessage}</span>
              </div>
            )}

            {/* Single Clear Submit Button */}
            <button
              type="button"
              disabled={isSubmittingKyc || isUploadingKycPhoto}
              onClick={() => void handleSubmitUnifiedKyc()}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              {isSubmittingKyc ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('جاري الإرسال...', 'Submitting...')}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {kycStatus === 'rejected'
                      ? t('إعادة إرسال طلب التوثيق للمراجعة', 'Resubmit Verification for Review')
                      : t('إرسال طلب التوثيق للمراجعة', 'Submit Verification for Review')}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
