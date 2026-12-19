import React, { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Globe,
  Map as MapIcon,
  PlusCircle,
  FileText,
  Shield,
  LogOut,
  LogIn,
  AlertTriangle,
  RefreshCw,
  Copy,
  Check,
  Ban,
  Megaphone,
  Wallet,
  ShieldCheck,
  Sparkles,
  BadgeCheck,
  Bell,
} from 'lucide-react';
import {
  auth,
  CloudConnectionDiag,
  db,
  FIREBASE_PROJECT_NUMBER,
  googleProvider,
  handleSnapshotError,
  isTokenServiceDisabledError,
  logFirestoreDiagnostic,
  OperationType,
  PLATFORM_ADMIN_EMAIL,
  isPlatformAdminEmail,
  setVerifiedAdminSessionEmail,
  probePublicFirestoreConnection,
  publicDb,
  TOKEN_SERVICE_CONSOLE_URL,
  validateAuthenticatedSession,
} from './lib/firebase';
import {
  AdminActivityLogRecord,
  ApartmentRecord,
  BannedUserRecord,
  BookingDemandSignalRecord,
  BookingRecord,
  ChatThreadRecord,
  DEFAULT_PLATFORM_SETTINGS,
  FavoriteRecord,
  NotificationRecord,
  NotificationStatusType,
  NotificationRelatedEntityType,
  PaymentMethodType,
  PlatformSettingsRecord,
  RentalRequestRecord,
  ReviewRecord,
  SHOWCASE_APARTMENTS,
  SHOWCASE_REVIEWS,
  TenantVerificationRecord,
  TenantWalletRecord,
  WalletTransactionRecord,
  LandlordVerificationRecord,
  bookingToDemandSignalRecord,
  buildBookingDemandSignalWritePayload,
  buildFavoriteDocId,
  buildNotificationId,
  computeTextSha256,
  formatEgp,
  getCategoryCommissionPct,
  normalizeAdminActivityLogRecord,
  normalizeApartmentRecord,
  normalizeBannedUserRecord,
  normalizeBookingDemandSignalRecord,
  normalizeBookingRecord,
  normalizeChatThreadRecord,
  normalizeNotificationRecord,
  normalizePlatformSettings,
  normalizeRentalRequestRecord,
  normalizeWalletRecord,
  computeProfileCompletionPct,
  hasCompleteBasicProfile,
  isUserFullyVerifiedForBadge,
} from './lib/validation';
import { useI18n } from './lib/i18n';
import { EjarLogo } from './components/EjarLogo';
import { EgyptMapExplorer } from './components/EgyptMapExplorer';
import { AuthModal, UserAccountData } from './components/AuthModal';
import type { TenantVerificationData } from './components/TenantVerificationModal';
import type { KycVerificationData } from './components/KycVerificationPage';
import type { PublicProfileUser } from './components/PublicProfilePage';
import type { PolicyType } from './components/LegalPolicyModal';

const ListApartmentWizard = lazy(() =>
  import('./components/ListApartmentWizard').then((m) => ({ default: m.ListApartmentWizard }))
);
const ApartmentDetailModal = lazy(() =>
  import('./components/ApartmentDetailModal').then((m) => ({ default: m.ApartmentDetailModal }))
);
const EscrowCheckoutModal = lazy(() =>
  import('./components/EscrowCheckoutModal').then((m) => ({ default: m.EscrowCheckoutModal }))
);
const MyContractsView = lazy(() =>
  import('./components/MyContractsView').then((m) => ({ default: m.MyContractsView }))
);
const PlatformAdminConsole = lazy(() =>
  import('./components/PlatformAdminConsole').then((m) => ({ default: m.PlatformAdminConsole }))
);
const TenantReviewModal = lazy(() =>
  import('./components/TenantReviewModal').then((m) => ({ default: m.TenantReviewModal }))
);
const TenantLandlordChatModal = lazy(() =>
  import('./components/TenantLandlordChatModal').then((m) => ({ default: m.TenantLandlordChatModal }))
);
const TenantWalletModal = lazy(() =>
  import('./components/TenantWalletModal').then((m) => ({ default: m.TenantWalletModal }))
);
const LandlordKycModal = lazy(() =>
  import('./components/LandlordKycModal').then((m) => ({ default: m.LandlordKycModal }))
);
const UserProfileModal = lazy(() =>
  import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal }))
);
const TenantVerificationModal = lazy(() =>
  import('./components/TenantVerificationModal').then((m) => ({ default: m.TenantVerificationModal }))
);
const KycVerificationPage = lazy(() =>
  import('./components/KycVerificationPage').then((m) => ({ default: m.KycVerificationPage }))
);
const PublicProfilePage = lazy(() =>
  import('./components/PublicProfilePage').then((m) => ({ default: m.PublicProfilePage }))
);
const NotificationsInboxModal = lazy(() =>
  import('./components/NotificationsInboxModal').then((m) => ({ default: m.NotificationsInboxModal }))
);
const LegalPolicyModal = lazy(() =>
  import('./components/LegalPolicyModal').then((m) => ({ default: m.LegalPolicyModal }))
);
import {
  supabase,
  fetchSupabaseApartments,
  autoSeedSupabaseApartments,
  fetchSupabaseBookings,
  fetchSupabaseWallet,
  recordSupabaseDeposit,
  approveSupabaseDeposit,
  lockSupabaseEscrow,
  updateSupabaseKycStatus,
  upsertSupabaseProfile,
  getSupabaseProfile,
  getSupabaseProfileByEmail,
  mapSupabaseProfileRow,
  fetchSupabasePlatformSettings,
  fetchPublicVerifiedUserIds,
  globalSettingsChannel,
  checkSupabaseConnection,
  fetchSupabaseBannedUsers,
  banSupabaseUser,
  setAdminSessionToken,
  SupabaseHealth,
  emptyWallet,
} from './lib/supabase';

type AppTab = 'explore' | 'list_unit' | 'my_contracts' | 'admin' | 'kyc';

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

class FirestoreErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; stack?: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', stack: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error',
      stack: error?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[FirestoreErrorBoundary caught error]:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-2xl w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              حدث خطأ أثناء مزامنة البيانات / Data Sync Error
            </h2>
            <p className="text-xs font-mono text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3 break-all">
              {this.state.message}
            </p>
            {this.state.stack && (
              <pre className="text-[11px] font-mono text-slate-600 bg-slate-100 p-3 rounded-lg overflow-x-auto max-h-60 whitespace-pre-wrap">
                {this.state.stack}
              </pre>
            )}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '', stack: '' })}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                إعادة المحاولة / Retry
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.reload();
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg border border-slate-300 transition-colors"
              >
                إعادة تحميل الصفحة / Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function buildShowcaseSeedPayload(
  item: ApartmentRecord,
  ownerUid: string,
  settings: PlatformSettingsRecord
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ownerId: ownerUid,
    ownerDisplayName: item.ownerDisplayName,
    category: item.category,
    billingMode: item.billingMode,
    dailyRateEgp: item.dailyRateEgp,
    monthlyRentEgp: item.monthlyRentEgp,
    studentBedsCount: item.studentBedsCount,
    studentPricePerBedEgp: item.studentPricePerBedEgp,
    title: item.title,
    description: item.description,
    governorate: item.governorate,
    district: item.district,
    lat: item.lat,
    lng: item.lng,
    bedrooms: item.bedrooms,
    bathrooms: item.bathrooms,
    areaSqm: item.areaSqm,
    furnishing: item.furnishing,
    imageKey: item.imageKey,
    verificationStatus: 'verified',
    availabilityStatus: 'available',
    commissionRatePct: getCategoryCommissionPct(item.category, settings),
    mandateAccepted: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof item.houseApartmentsCount === 'number' && item.houseApartmentsCount > 0) {
    payload.houseApartmentsCount = item.houseApartmentsCount;
  }
  if (typeof item.houseFloorsCount === 'number' && item.houseFloorsCount > 0) {
    payload.houseFloorsCount = item.houseFloorsCount;
  }
  if (typeof item.houseHasGardenOrRoof === 'boolean') {
    payload.houseHasGardenOrRoof = item.houseHasGardenOrRoof;
  }
  if (typeof item.houseHasPrivateGarage === 'boolean') {
    payload.houseHasPrivateGarage = item.houseHasPrivateGarage;
  }
  if (item.houseSpecsSummary) {
    payload.houseSpecsSummary = item.houseSpecsSummary.slice(0, 240);
  }
  if (item.baseCurrency) payload.baseCurrency = item.baseCurrency;
  if (typeof item.baseMonthlyPrice === 'number') payload.baseMonthlyPrice = item.baseMonthlyPrice;
  if (typeof item.baseDailyPrice === 'number') payload.baseDailyPrice = item.baseDailyPrice;
  if (typeof item.baseStudentBedPrice === 'number') {
    payload.baseStudentBedPrice = item.baseStudentBedPrice;
  }
  if (typeof item.hasVirtualTour === 'boolean') payload.hasVirtualTour = item.hasVirtualTour;
  if (item.panorama360Key) payload.panorama360Key = item.panorama360Key;
  if (item.virtualTourUrl) payload.virtualTourUrl = item.virtualTourUrl;

  return payload;
}

export function App() {
  const [isPasswordRecoveryOpen, setIsPasswordRecoveryOpen] = useState(false);
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoverySaving, setRecoverySaving] = useState(false);

  const [pendingGoogleProfile, setPendingGoogleProfile] = useState<UserAccountData | null>(null);
  const [pendingName, setPendingName] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');
  const [pendingRole, setPendingRole] = useState<'tenant' | 'landlord'>('tenant');
  const [pendingProfileError, setPendingProfileError] = useState<string | null>(null);
  const [pendingProfileSaving, setPendingProfileSaving] = useState(false);
  const { lang, isRtl, toggleLang, t, formatNumber } = useI18n();

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [sessionTokenReady, setSessionTokenReady] = useState(false);
  const [sessionExpiresAtMs, setSessionExpiresAtMs] = useState<number | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('explore');

  const [cloudDiag, setCloudDiag] = useState<CloudConnectionDiag>({
    status: 'nominal',
    detail: null,
    checkedAtMs: Date.now(),
  });
  const [diagDismissed, setDiagDismissed] = useState(false);
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [copiedConsoleUrl, setCopiedConsoleUrl] = useState(false);

  const [platformSettings, setPlatformSettings] = useState<PlatformSettingsRecord>(() => {
    try {
      const raw = localStorage.getItem('meftah_platform_settings') || localStorage.getItem('ejar_platform_settings');
      if (raw) return normalizePlatformSettings(JSON.parse(raw) as Record<string, unknown>);
    } catch {}
    return DEFAULT_PLATFORM_SETTINGS;
  });
  const commissionRatePct = platformSettings.commissionRatePct;

  const [verifiedDbApartments, setVerifiedDbApartments] = useState<ApartmentRecord[]>([]);
  const [myDbApartments, setMyDbApartments] = useState<ApartmentRecord[]>([]);
  const [publishedDbReviews, setPublishedDbReviews] = useState<ReviewRecord[]>([]);
  const [publicBannedUsers, setPublicBannedUsers] = useState<BannedUserRecord[]>([]);
  const [publicDemandSignals, setPublicDemandSignals] = useState<BookingDemandSignalRecord[]>([]);

  const [myTenantBookings, setMyTenantBookings] = useState<BookingRecord[]>([]);
  const [myLandlordBookings, setMyLandlordBookings] = useState<BookingRecord[]>([]);
  const [myTenantRequests, setMyTenantRequests] = useState<RentalRequestRecord[]>([]);
  const [myLandlordRequests, setMyLandlordRequests] = useState<RentalRequestRecord[]>([]);
  const [myNotifications, setMyNotifications] = useState<NotificationRecord[]>([]);
  const [myFavorites, setMyFavorites] = useState<FavoriteRecord[]>([]);
  const [myTenantVerification, setMyTenantVerification] =
    useState<TenantVerificationRecord | null>(null);
  const [myBanRecord, setMyBanRecord] = useState<BannedUserRecord | null>(null);
  const [legalModalOpen, setLegalModalOpen] = useState<PolicyType | null>(null);
  const [supabaseBannedUsers, setSupabaseBannedUsers] = useState<BannedUserRecord[]>([]);

  useEffect(() => {
    void fetchSupabaseBannedUsers().then(setSupabaseBannedUsers).catch(() => undefined);
    const onBansUpdate = (e: Event) => {
      const ce = e as CustomEvent<BannedUserRecord[]>;
      if (Array.isArray(ce.detail)) {
        setSupabaseBannedUsers(ce.detail);
      } else {
        void fetchSupabaseBannedUsers().then(setSupabaseBannedUsers).catch(() => undefined);
      }
    };
    window.addEventListener('ejar_bans_updated', onBansUpdate);
    return () => window.removeEventListener('ejar_bans_updated', onBansUpdate);
  }, []);
  const [ownerWarnings, setOwnerWarnings] = useState<
    Array<{
      id: string;
      ownerId: string;
      apartmentId: string;
      apartmentTitle: string;
      reason: string;
      createdAtMs: number;
    }>
  >(() => {
    try {
      const raw = localStorage.getItem('ejar_owner_warnings');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncWarnings = () => {
      try {
        const raw = localStorage.getItem('ejar_owner_warnings');
        setOwnerWarnings(raw ? JSON.parse(raw) : []);
      } catch {}
    };
    window.addEventListener('ejar_warnings_updated', syncWarnings);
    return () => window.removeEventListener('ejar_warnings_updated', syncWarnings);
  }, []);

  // Handle Paymob redirect callback query params (?payment_status=success|failed)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const status = params.get('payment_status');
      const order = params.get('order');
      if (status === 'success') {
        setToastBanner(
          order
            ? `تم تأكيد عملية الدفع عبر Paymob بنجاح (مرجع الطلب: ${order}) ✓`
            : 'تم تأكيد عملية الدفع عبر Paymob بنجاح ✓'
        );
      } else if (status === 'failed') {
        setToastBanner(
          'تعذر إتمام الدفع عبر Paymob أو تم إلغاء العملية — لم يتم خصم أي مبلغ، ويمكنك المحاولة مجدداً.'
        );
      }
      if (status) {
        params.delete('payment_status');
        params.delete('order');
        params.delete('tx');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {}
  }, []);
  const [myTenantChatThreads, setMyTenantChatThreads] = useState<ChatThreadRecord[]>([]);
  const [myLandlordChatThreads, setMyLandlordChatThreads] = useState<ChatThreadRecord[]>([]);

  const [allAdminApartments, setAllAdminApartments] = useState<ApartmentRecord[]>([]);
  const [allAdminBookings, setAllAdminBookings] = useState<BookingRecord[]>([]);
  const [allAdminRentalRequests, setAllAdminRentalRequests] = useState<RentalRequestRecord[]>([]);
  const [allAdminReviews, setAllAdminReviews] = useState<ReviewRecord[]>([]);
  const [allAdminTenantVerifications, setAllAdminTenantVerifications] = useState<
    TenantVerificationRecord[]
  >([]);
  const [allAdminBannedUsers, setAllAdminBannedUsers] = useState<BannedUserRecord[]>([]);
  const [allAdminActivityLogs, setAllAdminActivityLogs] = useState<AdminActivityLogRecord[]>([]);
  const [allAdminChatThreads, setAllAdminChatThreads] = useState<ChatThreadRecord[]>([]);

  const [rentedDeletedIds, setRentedDeletedIds] = useState<Set<string>>(new Set());
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);

  const [selectedApartment, setSelectedApartment] = useState<ApartmentRecord | null>(null);
  const [checkoutApartment, setCheckoutApartment] = useState<ApartmentRecord | null>(null);
  const [activeCheckoutRequest, setActiveCheckoutRequest] =
    useState<RentalRequestRecord | null>(null);
  const [reviewModalBooking, setReviewModalBooking] = useState<BookingRecord | null>(null);
  const [chatModalTarget, setChatModalTarget] = useState<{
    apartment: ApartmentRecord | null;
    thread: ChatThreadRecord | null;
  } | null>(null);
  const [toastBanner, setToastBanner] = useState<string | null>(null);
  const [supabaseNotice, setSupabaseNotice] = useState<string | null>(null);
  const [supabaseLive, setSupabaseLive] = useState(false);
  const [lastRefreshedAtMs, setLastRefreshedAtMs] = useState<number>(() => Date.now());

  const adminAutoSeedRef = useRef(false);
  const backfilledSignalIdsRef = useRef<Set<string>>(new Set());
  const alertedPriceKeysRef = useRef<Set<string>>(new Set());

  const [userAccountData, setUserAccountData] = useState<UserAccountData | null>(() => {
    try {
      const stored = localStorage.getItem('ejar_custom_user');
      const savedPhoto = localStorage.getItem('ejar_custom_photo');
      if (stored) {
        const parsed = JSON.parse(stored) as UserAccountData;
        if (savedPhoto && (!parsed.photoUrl || parsed.photoUrl.includes('dicebear.com/7.x/initials'))) {
          parsed.photoUrl = savedPhoto;
        }
        return parsed;
      }
    } catch {}
    return null;
  });

  // Restore & sync Supabase Auth session across refresh/tab switch
  useEffect(() => {
    async function syncUserSession() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const u = session.user;
          let localUser: UserAccountData | null = null;
          try {
            const raw = localStorage.getItem('ejar_custom_user');
            if (raw) {
              const parsed = JSON.parse(raw) as UserAccountData;
              if (
                parsed.uid === u.id ||
                (u.email && parsed.email?.toLowerCase() === u.email.toLowerCase())
              ) {
                localUser = parsed;
              }
            }
          } catch {}

          let dbProfile: UserAccountData | null = null;
          try {
            dbProfile =
              (await getSupabaseProfile(u.id)) ||
              (u.email ? await getSupabaseProfileByEmail(u.email) : null);
          } catch {}

          const savedLocalPhoto =
            (u.email ? localStorage.getItem(`ejar_photo_${u.email.toLowerCase()}`) : null) ||
            localStorage.getItem(`ejar_photo_${u.id}`);

          const customPhoto =
            (dbProfile?.photoUrl && !dbProfile.photoUrl.includes('dicebear.com/7.x/initials'))
              ? dbProfile.photoUrl
              : (localUser?.photoUrl && !localUser.photoUrl.includes('dicebear.com/7.x/initials'))
              ? localUser.photoUrl
              : savedLocalPhoto || u.user_metadata?.avatar_url || u.user_metadata?.photo_url;

          const defaultPhoto = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
            dbProfile?.displayName || localUser?.displayName || u.user_metadata?.full_name || u.email || 'user'
          )}&backgroundColor=0d9488,0284c7,059669`;

          const restored: UserAccountData = {
            uid: u.id,
            displayName: dbProfile?.displayName || localUser?.displayName || u.user_metadata?.full_name || u.email?.split('@')[0] || 'مستخدم إيجار',
            email: u.email || dbProfile?.email || localUser?.email || '',
            phone: dbProfile?.phone || localUser?.phone || u.user_metadata?.phone || '',
            role: (dbProfile?.role || localUser?.role || (u.user_metadata?.role as 'landlord' | 'tenant') || 'tenant'),
            photoUrl: customPhoto || defaultPhoto,
            isLandlordVerified: dbProfile?.isLandlordVerified ?? localUser?.isLandlordVerified ?? false,
            isTenantVerified: dbProfile?.isTenantVerified ?? localUser?.isTenantVerified ?? false,
            kycStatus: dbProfile?.kycStatus ?? localUser?.kycStatus,
            kycReviewNote: dbProfile?.kycReviewNote ?? localUser?.kycReviewNote,
            nationalIdNumber: dbProfile?.nationalIdNumber ?? localUser?.nationalIdNumber,
            nationalIdFrontUrl: dbProfile?.nationalIdFrontUrl ?? localUser?.nationalIdFrontUrl,
            nationalIdBackUrl: dbProfile?.nationalIdBackUrl ?? localUser?.nationalIdBackUrl,
            ownershipDocUrl: dbProfile?.ownershipDocUrl ?? localUser?.ownershipDocUrl,
            selfiePhotoUrl: dbProfile?.selfiePhotoUrl ?? localUser?.selfiePhotoUrl,
            facialLivenessVerified: dbProfile?.facialLivenessVerified ?? localUser?.facialLivenessVerified,
            facialMatchScore: dbProfile?.facialMatchScore ?? localUser?.facialMatchScore,
            createdAtMs: dbProfile?.createdAtMs || localUser?.createdAtMs || Date.now(),
          };

          if (
            dbProfile &&
            (dbProfile.kycStatus && dbProfile.kycStatus !== 'unverified' ||
              dbProfile.nationalIdNumber ||
              dbProfile.nationalIdFrontUrl)
          ) {
            const derivedStatus: LandlordVerificationRecord['status'] =
              dbProfile.kycStatus === 'verified'
                ? 'verified'
                : dbProfile.kycStatus === 'rejected'
                  ? 'rejected'
                  : dbProfile.kycStatus === 'pending_review'
                    ? 'pending_review'
                    : dbProfile.isLandlordVerified
                      ? 'verified'
                      : 'pending_review';
            setMyLandlordVerification((prev) => ({
              uid: restored.uid,
              fullName: restored.displayName,
              nationalIdNumber: dbProfile.nationalIdNumber || prev?.nationalIdNumber || '',
              ownerPhone: restored.phone || prev?.ownerPhone || '',
              governorate: prev?.governorate || 'القاهرة',
              district: prev?.district || '',
              status: derivedStatus,
              nationalIdFrontUrl: dbProfile.nationalIdFrontUrl || prev?.nationalIdFrontUrl,
              nationalIdBackUrl: dbProfile.nationalIdBackUrl || prev?.nationalIdBackUrl,
              ownershipDocUrl: dbProfile.ownershipDocUrl || prev?.ownershipDocUrl,
              ownershipDocType: prev?.ownershipDocType || 'title_deed',
              selfiePhotoUrl: dbProfile.selfiePhotoUrl || prev?.selfiePhotoUrl,
              facialMatchScore: dbProfile.facialMatchScore || prev?.facialMatchScore || 0,
              submittedAtMs: prev?.submittedAtMs || Date.now(),
              verifiedAtMs: derivedStatus === 'verified' ? prev?.verifiedAtMs || Date.now() : undefined,
              rejectionReason: dbProfile.kycReviewNote || prev?.rejectionReason,
              badgeLabelAr:
                derivedStatus === 'verified'
                  ? 'مالك موثق بالهوية والملكية والتحقق البيومتري'
                  : derivedStatus === 'rejected'
                    ? 'طلب التوثيق مرفوض — يرجى المراجعة'
                    : 'طلب التوثيق قيد المراجعة الإدارية',
              badgeLabelEn:
                derivedStatus === 'verified'
                  ? 'Biometrically & Deed Verified Landlord'
                  : derivedStatus === 'rejected'
                    ? 'Verification Rejected'
                    : 'Verification Pending Review',
            }));
          }

          if (!dbProfile && !restored.phone) {
            setPendingGoogleProfile(restored);
            setPendingName(restored.displayName || '');
            setPendingPhone('');
            setPendingRole('tenant');
            setPendingProfileError(null);
          } else {
            setPendingGoogleProfile(null);
            setUserAccountData(restored);
            try {
              localStorage.setItem('ejar_custom_user', JSON.stringify(restored));
            } catch {}
          }
        }
      } catch (err) {
        console.warn('[SyncUserSession Error]:', err);
      }
    }

    syncUserSession();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecoveryOpen(true);
      }
      if (session?.user && event === 'SIGNED_IN') {
        const u = session.user;
        let dbProfile: UserAccountData | null = null;
        try {
          dbProfile =
            (await getSupabaseProfile(u.id)) ||
            (u.email ? await getSupabaseProfileByEmail(u.email) : null);
        } catch {}

        let localUser: UserAccountData | null = null;
        try {
          const raw = localStorage.getItem('ejar_custom_user');
          if (raw) {
            const parsed = JSON.parse(raw) as UserAccountData;
            if (
              parsed.uid === u.id ||
              (u.email && parsed.email?.toLowerCase() === u.email.toLowerCase())
            ) {
              localUser = parsed;
            }
          }
        } catch {}

        const savedLocalPhoto =
          (u.email ? localStorage.getItem(`ejar_photo_${u.email.toLowerCase()}`) : null) ||
          localStorage.getItem(`ejar_photo_${u.id}`);

        const customPhoto =
          (dbProfile?.photoUrl && !dbProfile.photoUrl.includes('dicebear.com/7.x/initials'))
            ? dbProfile.photoUrl
            : (localUser?.photoUrl && !localUser.photoUrl.includes('dicebear.com/7.x/initials'))
            ? localUser.photoUrl
            : savedLocalPhoto || u.user_metadata?.avatar_url || u.user_metadata?.photo_url;

        const defaultPhoto = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
          dbProfile?.displayName || localUser?.displayName || u.user_metadata?.full_name || u.email || 'user'
        )}&backgroundColor=0d9488,0284c7,059669`;

        const restored: UserAccountData = {
          uid: u.id,
          displayName: dbProfile?.displayName || localUser?.displayName || u.user_metadata?.full_name || u.email?.split('@')[0] || 'مستخدم إيجار',
          email: u.email || dbProfile?.email || localUser?.email || '',
          phone: dbProfile?.phone || localUser?.phone || u.user_metadata?.phone || '',
          role: (dbProfile?.role || localUser?.role || (u.user_metadata?.role as 'landlord' | 'tenant') || 'tenant'),
          photoUrl: customPhoto || defaultPhoto,
          isLandlordVerified: dbProfile?.isLandlordVerified ?? localUser?.isLandlordVerified ?? false,
          isTenantVerified: dbProfile?.isTenantVerified ?? localUser?.isTenantVerified ?? false,
          kycStatus: dbProfile?.kycStatus ?? localUser?.kycStatus,
          kycReviewNote: dbProfile?.kycReviewNote ?? localUser?.kycReviewNote,
          nationalIdNumber: dbProfile?.nationalIdNumber ?? localUser?.nationalIdNumber,
          nationalIdFrontUrl: dbProfile?.nationalIdFrontUrl ?? localUser?.nationalIdFrontUrl,
          nationalIdBackUrl: dbProfile?.nationalIdBackUrl ?? localUser?.nationalIdBackUrl,
          ownershipDocUrl: dbProfile?.ownershipDocUrl ?? localUser?.ownershipDocUrl,
          selfiePhotoUrl: dbProfile?.selfiePhotoUrl ?? localUser?.selfiePhotoUrl,
          facialLivenessVerified: dbProfile?.facialLivenessVerified ?? localUser?.facialLivenessVerified,
          facialMatchScore: dbProfile?.facialMatchScore ?? localUser?.facialMatchScore,
          createdAtMs: dbProfile?.createdAtMs || localUser?.createdAtMs || Date.now(),
        };

        if (!dbProfile && !restored.phone) {
          setPendingGoogleProfile(restored);
          setPendingName(restored.displayName || '');
          setPendingPhone('');
          setPendingRole('tenant');
          setPendingProfileError(null);
        } else {
          setPendingGoogleProfile(null);
          setUserAccountData(restored);
          try {
            localStorage.setItem('ejar_custom_user', JSON.stringify(restored));
          } catch {}
        }
      } else if (event === 'SIGNED_OUT') {
        setUserAccountData(null);
        try {
          localStorage.removeItem('ejar_custom_user');
        } catch {}
      }
    });

    return () => {
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const isAdmin = Boolean(
    userAccountData?.isAdmin === true ||
    (currentUser?.email && isPlatformAdminEmail(currentUser.email)) ||
    (userAccountData?.email && isPlatformAdminEmail(userAccountData.email))
  );

  const effectiveUser = useMemo(() => {
    if (currentUser) return currentUser;
    if (userAccountData) {
      return {
        uid: userAccountData.uid,
        email: userAccountData.email,
        displayName: userAccountData.displayName,
        phoneNumber: userAccountData.phone,
        photoURL: userAccountData.photoUrl || null,
      } as unknown as User;
    }
    return null;
  }, [currentUser, userAccountData]);

  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isLandlordKycModalOpen, setIsLandlordKycModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'kyc'>('profile');
  const [isTenantVerificationModalOpen, setIsTenantVerificationModalOpen] = useState(false);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);

  // Hydrate user notifications from offline/local storage when user changes
  useEffect(() => {
    const activeUid = effectiveUser?.uid;
    if (!activeUid) return;
    try {
      const key = `ejar_notifications_${activeUid}`;
      const stored = JSON.parse(localStorage.getItem(key) || '[]') as NotificationRecord[];
      if (Array.isArray(stored) && stored.length > 0) {
        setMyNotifications((prev) => {
          const map = new Map<string, NotificationRecord>();
          stored.forEach((item) => map.set(item.id, item));
          prev.forEach((item) => map.set(item.id, item));
          return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
        });
      }
    } catch {}
  }, [effectiveUser?.uid]);

  const [myTenantVerificationData, setMyTenantVerificationData] = useState<TenantVerificationData | null>(null);

  const [myKycData, setMyKycData] = useState<KycVerificationData | null>(null);

  const [selectedProfileUser, setSelectedProfileUser] = useState<PublicProfileUser | UserAccountData | null>(null);

  const [myLandlordVerification, setMyLandlordVerification] =
    useState<LandlordVerificationRecord | null>(null);

  const [verifiedUserIds, setVerifiedUserIds] = useState<Set<string>>(() => new Set());

  const [wallet, setWallet] = useState<TenantWalletRecord>(() => emptyWallet('current_user'));

  // Automatically reset to explore if user is not admin and activeTab is admin
  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('explore');
    }
  }, [activeTab, isAdmin]);

  // Compute profile completion percentage dynamically using shared single source of truth
  const profileCompletionPct = useMemo(() => {
    return computeProfileCompletionPct({
      displayName: userAccountData?.displayName || currentUser?.displayName,
      email: userAccountData?.email || currentUser?.email,
      phone: userAccountData?.phone || myLandlordVerification?.ownerPhone,
      photoUrl: userAccountData?.photoUrl || currentUser?.photoURL,
      nationalIdFrontUrl:
        myLandlordVerification?.nationalIdFrontUrl ||
        userAccountData?.nationalIdFrontUrl ||
        myKycData?.idFrontPhotoUrl,
      isIdVerified: Boolean(
        myLandlordVerification?.status === 'verified' ||
          myKycData?.status === 'approved' ||
          userAccountData?.kycStatus === 'verified'
      ),
      isLandlordVerified: userAccountData?.isLandlordVerified,
      isTenantVerified: userAccountData?.isTenantVerified,
      kycStatus: userAccountData?.kycStatus || myLandlordVerification?.status || myKycData?.status,
      facialLivenessVerified: userAccountData?.facialLivenessVerified,
      facialMatchScore: myLandlordVerification?.facialMatchScore || myKycData?.facialMatchScore || userAccountData?.facialMatchScore,
      isAdmin,
    });
  }, [userAccountData, currentUser, myLandlordVerification, myKycData, isAdmin]);

  // Blue badge verified status: strictly requires basic profile (name, email, valid phone) + ID & live camera face match + official approval (or Platform Admin role)
  const isBlueVerified = useMemo(() => {
    const kycHasIdAndLiveness = Boolean(
      myKycData &&
        myKycData.idFrontPhotoUrl &&
        myKycData.idBackPhotoUrl &&
        myKycData.selfiePhotoUrl &&
        (myKycData.facialMatchScore ?? 0) >= 75
    );
    return isUserFullyVerifiedForBadge({
      displayName: userAccountData?.displayName || currentUser?.displayName,
      email: userAccountData?.email || currentUser?.email,
      phone: userAccountData?.phone,
      isLandlordVerified: userAccountData?.isLandlordVerified,
      isTenantVerified: userAccountData?.isTenantVerified,
      landlordVerification: myLandlordVerification,
      kycStatus: userAccountData?.kycStatus || myLandlordVerification?.status || myKycData?.status || null,
      hasKycIdAndLiveness: kycHasIdAndLiveness,
      tenantVerificationStatus: myTenantVerification?.verificationStatus,
      isAdmin,
    });
  }, [myKycData, myTenantVerification, userAccountData, currentUser, myLandlordVerification, isAdmin]);

  const showToast = useCallback((msg: string) => {
    setToastBanner(msg);
    window.setTimeout(() => {
      setToastBanner((prev) => (prev === msg ? null : prev));
    }, 5000);
  }, []);

  const pushInAppNotification = useCallback(
    async (payload: {
      recipientId: string;
      actorId?: string;
      actorDisplayName?: string;
      recipientRole?: 'tenant' | 'landlord';
      statusType: NotificationStatusType;
      relatedEntityType?: NotificationRelatedEntityType;
      relatedEntityId?: string;
      apartmentId?: string;
      apartmentTitle?: string;
      governorate?: string;
      amountEgp?: number;
      title: string;
      message: string;
      isRead?: boolean;
    }) => {
      const notifId = buildNotificationId('ntf');
      const now = Date.now();
      const newNotif: NotificationRecord = {
        id: notifId,
        recipientId: payload.recipientId,
        actorId: payload.actorId || 'system',
        actorDisplayName: payload.actorDisplayName || 'منصة إيجار مصر',
        recipientRole: payload.recipientRole || 'tenant',
        statusType: payload.statusType,
        relatedEntityType: payload.relatedEntityType || 'system',
        relatedEntityId: payload.relatedEntityId || '',
        apartmentId: payload.apartmentId || '',
        apartmentTitle: payload.apartmentTitle || '',
        governorate: payload.governorate || 'القاهرة',
        amountEgp: payload.amountEgp || 0,
        title: payload.title,
        message: payload.message,
        isRead: payload.isRead ?? false,
        createdAtMs: now,
        updatedAtMs: now,
      };

      setMyNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== notifId)]);

      try {
        const key = `ejar_notifications_${payload.recipientId}`;
        const stored = JSON.parse(localStorage.getItem(key) || '[]') as NotificationRecord[];
        localStorage.setItem(key, JSON.stringify([newNotif, ...stored.slice(0, 49)]));
      } catch {}

      if (sessionTokenReady && db) {
        try {
          await setDoc(doc(db, 'notifications', notifId), {
            ...newNotif,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch {}
      }
    },
    [sessionTokenReady]
  );

  const handleMarkNotificationRead = useCallback(
    async (notifId: string) => {
      setMyNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, isRead: true, updatedAtMs: Date.now() } : n))
      );
      const activeUid = effectiveUser?.uid;
      if (activeUid) {
        try {
          const key = `ejar_notifications_${activeUid}`;
          const stored = JSON.parse(localStorage.getItem(key) || '[]') as NotificationRecord[];
          localStorage.setItem(
            key,
            JSON.stringify(stored.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)))
          );
        } catch {}
      }
      if (sessionTokenReady && db) {
        try {
          await updateDoc(doc(db, 'notifications', notifId), {
            isRead: true,
            updatedAt: serverTimestamp(),
          });
        } catch {}
      }
    },
    [effectiveUser?.uid, sessionTokenReady]
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    setMyNotifications((prev) =>
      prev.map((n) => ({ ...n, isRead: true, updatedAtMs: Date.now() }))
    );
    const activeUid = effectiveUser?.uid;
    if (activeUid) {
      try {
        const key = `ejar_notifications_${activeUid}`;
        const stored = JSON.parse(localStorage.getItem(key) || '[]') as NotificationRecord[];
        localStorage.setItem(
          key,
          JSON.stringify(stored.map((n) => ({ ...n, isRead: true })))
        );
      } catch {}
    }
    if (sessionTokenReady && db) {
      try {
        const unread = myNotifications.filter((n) => !n.isRead);
        const batch = writeBatch(db);
        unread.forEach((n) => {
          batch.update(doc(db, 'notifications', n.id), {
            isRead: true,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch {}
    }
  }, [effectiveUser?.uid, myNotifications, sessionTokenReady]);

  const handleClearAllNotifications = useCallback(async () => {
    setMyNotifications([]);
    const activeUid = effectiveUser?.uid;
    if (activeUid) {
      try {
        localStorage.removeItem(`ejar_notifications_${activeUid}`);
      } catch {}
    }
  }, [effectiveUser?.uid]);

  const handleWalletDeposit = useCallback(
    async (
      amountEgp: number,
      method: PaymentMethodType,
      reference: string,
      receiptScreenshotUrl?: string
    ) => {
      if (!isBlueVerified) {
        showToast(
          t(
            'عفواً، لا يمكنك شحن المحفظة إلا بعد توثيق حسابك بالعلامة الزرقاء.',
            'You must be verified with the Blue Badge to deposit or top up your wallet.'
          )
        );
        setIsWalletModalOpen(false);
        setProfileModalTab('kyc');
        setIsProfileModalOpen(true);
        return;
      }
      const activeUid = userAccountData?.uid || currentUser?.uid;
      if (!activeUid) {
        showToast('سجّل الدخول أولاً حتى يُحفظ الإيداع في Supabase');
        return;
      }
      try {
        await recordSupabaseDeposit(activeUid, amountEgp, method, reference, receiptScreenshotUrl);
        setWallet(await fetchSupabaseWallet(activeUid));
        void pushInAppNotification({
          recipientId: activeUid,
          statusType: 'wallet_deposit',
          relatedEntityType: 'wallet',
          amountEgp,
          title: 'تم تسجيل إيداع بمحفظتك (قيد التأكيد)',
          message: `تم تسجيل طلب شحن المحفظة بمبلغ ${formatEgp(amountEgp)} ج.م برقم مرجعي (${reference}) عبر ${method}؛ سيتم إضافة المبلغ لرصيدك فور التأكيد.`,
        });
        if (receiptScreenshotUrl) {
          showToast(
            `تم حفظ إيصال التحويل في Supabase. سيُضاف مبلغ ${formatEgp(amountEgp)} بعد الاعتماد.`
          );
        } else {
          showToast(`تم إيداع ${formatEgp(amountEgp)} في محفظتك على Supabase`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر حفظ الإيداع في Supabase');
      }
    },
    [showToast, currentUser?.uid, userAccountData?.uid, isBlueVerified, t, pushInAppNotification]
  );

  const handleApproveDeposit = useCallback(
    async (txId: string) => {
      const activeUid = userAccountData?.uid || currentUser?.uid;
      const target = wallet.transactions.find((t) => t.id === txId);
      if (!activeUid || !target || target.status === 'confirmed') return;
      try {
        await approveSupabaseDeposit(txId, activeUid, target.amountEgp);
        setWallet(await fetchSupabaseWallet(activeUid));
        void pushInAppNotification({
          recipientId: activeUid,
          statusType: 'wallet_deposit',
          relatedEntityType: 'wallet',
          amountEgp: target.amountEgp,
          title: 'تم اعتماد شحن المحفظة بنجاح ✓',
          message: `تم تأكيد إيداع ${formatEgp(target.amountEgp)} ج.م وإضافتها إلى رصيدك المتاح في محفظة المنصة. يمكنك الآن استخدامها للحجز ودفع الضمان.`,
        });
        showToast('تم اعتماد الإيصال وإضافة المبلغ إلى الرصيد في Supabase');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر اعتماد الإيداع في Supabase');
      }
    },
    [showToast, wallet.transactions, currentUser?.uid, userAccountData?.uid, pushInAppNotification]
  );

  const handleWalletDeduct = useCallback(
    async (amountEgp: number, apartmentId: string, apartmentTitle: string) => {
      const activeUid = userAccountData?.uid || currentUser?.uid;
      if (!activeUid) {
        throw new Error('سجّل الدخول أولاً لخصم وديعة الضمان من المحفظة');
      }
      await lockSupabaseEscrow(activeUid, amountEgp, apartmentId, apartmentTitle);
      setWallet(await fetchSupabaseWallet(activeUid));
      void pushInAppNotification({
        recipientId: activeUid,
        statusType: 'payment_received',
        relatedEntityType: 'wallet',
        apartmentId,
        apartmentTitle,
        amountEgp,
        title: 'تم خصم قيمة الحجز بالضمان من محفظتك',
        message: `تم سداد ${formatEgp(amountEgp)} ج.م من رصيد محفظتك لحساب الضمان لوحدة «${apartmentTitle}».`,
      });
    },
    [currentUser?.uid, userAccountData?.uid, pushInAppNotification]
  );

  const handleCompleteLandlordKyc = useCallback(
    async (record: LandlordVerificationRecord) => {
      setMyLandlordVerification(record);
      const isApproved = record.status === 'verified';
      const activeUid = userAccountData?.uid || currentUser?.uid;
      if (userAccountData) {
        const nextUser: UserAccountData = {
          ...userAccountData,
          isLandlordVerified: isApproved,
          isTenantVerified: isApproved ? true : userAccountData.isTenantVerified,
          kycStatus: record.status,
          kycReviewNote: record.rejectionReason,
          nationalIdNumber: record.nationalIdNumber,
          nationalIdFrontUrl: record.nationalIdFrontUrl,
          nationalIdBackUrl: record.nationalIdBackUrl,
          ownershipDocUrl: record.ownershipDocUrl,
          selfiePhotoUrl: record.selfiePhotoUrl,
          facialLivenessVerified: Boolean(record.selfiePhotoUrl),
          facialMatchScore: record.facialMatchScore,
        };
        setUserAccountData(nextUser);
        try {
          localStorage.setItem('ejar_custom_user', JSON.stringify(nextUser));
        } catch {}
      }
      if (activeUid) {
        try {
          await updateSupabaseKycStatus(activeUid, {
            isLandlordVerified: isApproved,
            isTenantVerified: isApproved,
            kycStatus: record.status,
            kycReviewNote: record.rejectionReason || '',
            nationalIdNumber: record.nationalIdNumber,
            nationalIdFrontUrl: record.nationalIdFrontUrl,
            nationalIdBackUrl: record.nationalIdBackUrl,
            ownershipDocUrl: record.ownershipDocUrl,
            selfiePhotoUrl: record.selfiePhotoUrl,
            facialLivenessVerified: Boolean(record.selfiePhotoUrl),
            facialMatchScore: record.facialMatchScore,
          });
        } catch (sbErr) {
          console.error('[App] Failed to persist landlord KYC URLs to Supabase:', sbErr);
        }
      }
      if (currentUser && sessionTokenReady) {
        try {
          await setDoc(doc(db, 'landlordVerifications', currentUser.uid), {
            ...record,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          logFirestoreDiagnostic(err, OperationType.WRITE, `landlordVerifications/${currentUser.uid}`);
        }
      }
      showToast(
        isApproved
          ? 'تهانينا! تم اعتماد توثيق هويتك وسند الملكية ومنح الشارة الموثقة ✓'
          : 'تم استلام طلب التوثيق الخاص بك وهو الآن قيد المراجعة الإدارية (pending_review).'
      );
    },
    [currentUser, userAccountData, sessionTokenReady, showToast]
  );

  const handleTriggerAccountBan = useCallback(
    async (targetUid: string, reason: string, evidence: string) => {
      const nowMs = Date.now();
      const banRecord: BannedUserRecord = {
        userId: targetUid,
        displayName: effectiveUser?.displayName || currentUser?.displayName || 'مستخدم مخالف',
        reason: `[AI Guardian] ${reason}`,
        hideListings: true,
        bannedByUid: 'ai_guardian',
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      setMyBanRecord(banRecord);
      setSupabaseBannedUsers((prev) => [
        banRecord,
        ...prev.filter((item) => item.userId !== targetUid),
      ]);
      showToast(`🤖 قرار فوري من مراقب الذكاء الاصطناعي: تم حظر الحساب لمخالفة القوانين (${reason})`);
      void pushInAppNotification({
        recipientId: targetUid,
        statusType: 'account_ban',
        relatedEntityType: 'security',
        title: '⛔ قرار أمني فوري: تم حظر الحساب',
        message: `قام مراقب الذكاء الاصطناعي بتجميد حسابك وإخفاء إعلاناتك لمخالفة القوانين: ${reason}. يمكنك التواصل مع إدارة المنصة للاستفسار أو مراجعة الحظر.`,
      });
      try {
        await banSupabaseUser(banRecord);
      } catch {
        // Keep local/Firestore fallback
      }
      if (currentUser && sessionTokenReady) {
        try {
          await setDoc(doc(db, 'bannedUsers', targetUid), {
            ...banRecord,
            evidence,
            bannedAt: serverTimestamp(),
          });
        } catch (err) {
          logFirestoreDiagnostic(err, OperationType.WRITE, `bannedUsers/${targetUid}`);
        }
      }
    },
    [currentUser, effectiveUser?.displayName, sessionTokenReady, showToast]
  );

  const reportConnectivityIssue = useCallback((diag: CloudConnectionDiag) => {
    setCloudDiag(diag);
    setDiagDismissed(false);
  }, []);

  // Ensure iframe window acquires physical keyboard focus when tapping/clicking any form input
  useEffect(() => {
    const ensureFrameKeyboardFocus = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) {
        try {
          window.focus();
        } catch {
          // Ignore cross-origin frame focus restrictions
        }
      }
    };
    document.addEventListener('pointerdown', ensureFrameKeyboardFocus, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', ensureFrameKeyboardFocus);
    };
  }, []);

  // Authenticated Session Guard: validate token health before exposing user to Firestore `db`
  useEffect(() => {
    let active = true;
    let validationSeq = 0;

    const unsub = onAuthStateChanged(auth, (user) => {
      const seq = ++validationSeq;

      if (!user) {
        if (!active) return;
        setCurrentUser(null);
        setSessionTokenReady(false);
        setSessionExpiresAtMs(null);
        setAuthReady(true);
        return;
      }

      void validateAuthenticatedSession(user).then((res) => {
        if (!active || seq !== validationSeq) return;
        if (res.ok) {
          setCurrentUser(user);
          setSessionTokenReady(true);
          setSessionExpiresAtMs(res.expiresAtMs);
          setCloudDiag({
            status: 'nominal',
            detail: null,
            checkedAtMs: Date.now(),
          });
          setAuthReady(true);
        } else if (res.reason === 'expired_session_reauth_needed') {
          // Stale >60m session was evicted cleanly; fresh signInWithPopup works immediately
          setCurrentUser(null);
          setSessionTokenReady(false);
          setSessionExpiresAtMs(null);
          setCloudDiag({
            status: 'nominal',
            detail: null,
            checkedAtMs: Date.now(),
          });
          setAuthReady(true);
        } else {
          setCurrentUser(null);
          setSessionTokenReady(false);
          setSessionExpiresAtMs(null);
          setAuthReady(true);
          setDiagDismissed(false);
          setCloudDiag({
            status:
              res.reason === 'token_service_disabled'
                ? 'token_service_disabled'
                : 'offline_retrying',
            detail: res.message,
            checkedAtMs: Date.now(),
          });
        }
      });
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Graceful Session Renewal Guard: renew before 60-minute JWT expiry or cleanly prompt 1-click re-auth
  useEffect(() => {
    if (!currentUser || !sessionTokenReady || !sessionExpiresAtMs) return;

    const msUntilRenewal = Math.max(5_000, sessionExpiresAtMs - Date.now() - 60_000);
    const timer = window.setTimeout(async () => {
      try {
        await currentUser.getIdToken(true);
        const refreshed = await currentUser.getIdTokenResult(false);
        const nextExp = refreshed?.expirationTime
          ? new Date(refreshed.expirationTime).getTime()
          : Date.now() + 55 * 60 * 1000;
        setSessionExpiresAtMs(nextExp);
      } catch {
        // Token Service API cannot silently refresh; cleanly detach before expiry so Firestore never errors
        setSessionTokenReady(false);
        setCurrentUser(null);
        setSessionExpiresAtMs(null);
        await signOut(auth).catch(() => undefined);
        showToast(
          t(
            'انتهت مدة الجلسة الآمنة (60 دقيقة) — اضغط «تسجيل الدخول» لتجديد الجلسة بنقرة واحدة',
            'Your 60-minute secure session ended — click Sign In to renew immediately'
          )
        );
      }
    }, msUntilRenewal);

    return () => window.clearTimeout(timer);
  }, [currentUser, sessionTokenReady, sessionExpiresAtMs, showToast, t]);

  // Global Platform Settings Listener (Isolated on Unauthenticated `publicDb`)
  useEffect(() => {
    const configRef = doc(publicDb, 'platformSettings', 'config');
    const unsub = onSnapshot(
      configRef,
      (snap) => {
        setPlatformSettings(
          snap.exists()
            ? normalizePlatformSettings(snap.data() as Record<string, unknown>)
            : DEFAULT_PLATFORM_SETTINGS
        );
        setCloudDiag((prev) =>
          prev.status === 'offline_retrying'
            ? { status: 'nominal', detail: null, checkedAtMs: Date.now() }
            : prev
        );
      },
      (err) => {
        handleSnapshotError(
          err,
          OperationType.GET,
          'platformSettings/config',
          reportConnectivityIssue
        );
      }
    );
    return () => unsub();
  }, [reportConnectivityIssue]);

  // Live Sync for Platform Admin Settings & Listing Modifications
  useEffect(() => {
    const handleSettingsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<PlatformSettingsRecord>;
      if (customEvent.detail) {
        setPlatformSettings(
          normalizePlatformSettings(customEvent.detail as unknown as Record<string, unknown>)
        );
      }
    };

    const handleApartmentUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ id: string; deleted?: boolean; [key: string]: unknown }>;
      if (customEvent.detail) {
        const { id, deleted, ...patch } = customEvent.detail;
        if (deleted) {
          setAllAdminApartments((prev) => prev.filter((a) => a.id !== id));
          setVerifiedDbApartments((prev) => prev.filter((a) => a.id !== id));
          setMyDbApartments((prev) => prev.filter((a) => a.id !== id));
        } else {
          const applyPatch = (list: ApartmentRecord[]) => {
            const exists = list.some((a) => a.id === id);
            if (exists) {
              return list.map((a) => (a.id === id ? ({ ...a, ...patch } as ApartmentRecord) : a));
            }
            const showcase = SHOWCASE_APARTMENTS.find((s) => s.id === id);
            if (showcase) {
              return [{ ...showcase, ...patch, isPersistedInDb: true } as ApartmentRecord, ...list];
            }
            return list;
          };
          setAllAdminApartments(applyPatch);
          setVerifiedDbApartments(applyPatch);
          setMyDbApartments(applyPatch);
        }
      }
    };

    window.addEventListener('meftah_settings_update', handleSettingsUpdate);
    window.addEventListener('apartment_updated', handleApartmentUpdate);
    return () => {
      window.removeEventListener('meftah_settings_update', handleSettingsUpdate);
      window.removeEventListener('apartment_updated', handleApartmentUpdate);
    };
  }, []);

  // Public Verified Apartments, Published Reviews & Active Ban Filters (Isolated on `publicDb`)
  useEffect(() => {
    const aptsQuery = query(
      collection(publicDb, 'apartments'),
      where('verificationStatus', '==', 'verified')
    );
    const unsubApts = onSnapshot(
      aptsQuery,
      (snap) => {
        if (snap.docs.length > 0) {
          const list = snap.docs.map((d) =>
            normalizeApartmentRecord(d.data() as Record<string, unknown>, d.id, true)
          );
          setVerifiedDbApartments(list);
        }
      },
      (err) => {
        handleSnapshotError(err, OperationType.LIST, 'apartments', reportConnectivityIssue);
      }
    );

    const revsQuery = query(
      collection(publicDb, 'reviews'),
      where('visibilityStatus', '==', 'published')
    );
    const unsubRevs = onSnapshot(
      revsQuery,
      (snap) => {
        const list: ReviewRecord[] = snap.docs.map((d) => {
          const raw = d.data();
          const createdObj = raw.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: d.id,
            bookingId: String(raw.bookingId || d.id),
            apartmentId: String(raw.apartmentId || ''),
            apartmentTitle: String(raw.apartmentTitle || ''),
            governorate: String(raw.governorate || 'القاهرة'),
            landlordId: String(raw.landlordId || ''),
            landlordDisplayName: String(raw.landlordDisplayName || ''),
            tenantId: String(raw.tenantId || ''),
            tenantDisplayName: String(raw.tenantDisplayName || ''),
            rating: typeof raw.rating === 'number' ? raw.rating : 5,
            landlordRating: typeof raw.landlordRating === 'number' ? raw.landlordRating : 5,
            landlordVerdict: raw.landlordVerdict || 'trusted',
            comment: String(raw.comment || ''),
            visibilityStatus: raw.visibilityStatus || 'published',
            createdAtMs: createdObj?.toMillis?.() ?? Date.now(),
            isPersistedInDb: true,
          };
        });
        setPublishedDbReviews(list);
      },
      (err) => {
        handleSnapshotError(err, OperationType.LIST, 'reviews', reportConnectivityIssue);
      }
    );

    const bannedQuery = query(
      collection(publicDb, 'bannedUsers'),
      where('hideListings', '==', true)
    );
    const unsubBanned = onSnapshot(
      bannedQuery,
      (snap) => {
        setPublicBannedUsers(
          snap.docs.map((d) =>
            normalizeBannedUserRecord(d.data() as Record<string, unknown>, d.id)
          )
        );
      },
      (err) => {
        handleSnapshotError(err, OperationType.LIST, 'bannedUsers', reportConnectivityIssue);
      }
    );

    const demandQuery = query(
      collection(publicDb, 'bookingDemandSignals'),
      where('status', '==', 'completed')
    );
    const unsubDemand = onSnapshot(
      demandQuery,
      (snap) => {
        setPublicDemandSignals(
          snap.docs
            .map((d) =>
              normalizeBookingDemandSignalRecord(d.data() as Record<string, unknown>, d.id)
            )
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) => {
        handleSnapshotError(
          err,
          OperationType.LIST,
          'bookingDemandSignals',
          reportConnectivityIssue
        );
      }
    );

    return () => {
      unsubApts();
      unsubRevs();
      unsubBanned();
      unsubDemand();
    };
  }, [reportConnectivityIssue]);

  // Supabase Database Connection & Real-Time Sync (Live Backend)
  useEffect(() => {
    let isMounted = true;

    async function initSupabase() {
      try {
        const health = await checkSupabaseConnection();
        if (!isMounted) return;
        if (health.status === 'connected') {
          setSupabaseLive(true);
          setSupabaseNotice(null);
          await autoSeedSupabaseApartments();
          const supabaseApts = await fetchSupabaseApartments();
          if (isMounted) setVerifiedDbApartments(supabaseApts);
        } else {
          setSupabaseLive(false);
          setSupabaseNotice(health.message);
          const cached = await fetchSupabaseApartments();
          if (isMounted && cached.length > 0) setVerifiedDbApartments(cached);
        }
      } catch (err) {
        console.warn('[Supabase Sync] Background sync warning:', err);
      }
    }

    initSupabase();
    void fetchPublicVerifiedUserIds().then((ids) => {
      if (isMounted) setVerifiedUserIds(ids);
    });

    // Supabase Real-Time Channels for Apartments, Platform Settings & Public Verified Status
    const aptsChannel = supabase
      .channel('public:apartments')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'apartments' },
        async () => {
          const fresh = await fetchSupabaseApartments();
          if (isMounted && fresh) {
            setVerifiedDbApartments(fresh);
          }
        }
      )
      .subscribe();

    const publicProfilesVerifiedChannel = supabase
      .channel('public:profiles_verified_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        async () => {
          const ids = await fetchPublicVerifiedUserIds();
          if (isMounted) setVerifiedUserIds(ids);
        }
      )
      .subscribe();

    const settingsDbChannel = supabase
      .channel('public:platform_settings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: 'id=eq.__platform_settings__' },
        async () => {
          const freshSettings = await fetchSupabasePlatformSettings();
          if (isMounted && freshSettings) {
            setPlatformSettings(freshSettings);
          }
        }
      )
      .subscribe();

    globalSettingsChannel.on('broadcast', { event: 'settings_update' }, (msg) => {
      if (isMounted && msg?.payload) {
        setPlatformSettings(normalizePlatformSettings(msg.payload as Record<string, unknown>));
      }
    });

    return () => {
      isMounted = false;
      supabase.removeChannel(aptsChannel);
      supabase.removeChannel(publicProfilesVerifiedChannel);
      supabase.removeChannel(settingsDbChannel);
    };
  }, []);

  // Helper to apply live profile & KYC changes immediately across all app states
  const applyLiveProfileSync = useCallback(
    (freshProfile: UserAccountData, notifyKycChange = false) => {
      setUserAccountData((prev) => {
        if (notifyKycChange && prev && prev.kycStatus !== freshProfile.kycStatus) {
          if (freshProfile.kycStatus === 'verified') {
            showToast(
              t(
                'تم اعتماد توثيق حسابك رسمياً من الإدارة وتفعيل شارة التوثيق الزرقاء ✓',
                'Your identity verification has been officially approved by admin ✓'
              )
            );
          } else if (freshProfile.kycStatus === 'rejected') {
            showToast(
              t(
                `تم رفض طلب التوثيق: ${freshProfile.kycReviewNote || 'يرجى مراجعة البيانات والمستندات'}`,
                `Verification rejected: ${freshProfile.kycReviewNote || 'Please review your documents'}`
              )
            );
          }
        }
        return freshProfile;
      });
      try {
        localStorage.setItem('ejar_custom_user', JSON.stringify(freshProfile));
      } catch {}

      if (freshProfile.nationalIdNumber || (freshProfile.kycStatus && freshProfile.kycStatus !== 'unverified')) {
        const mappedStatus: LandlordVerificationRecord['status'] =
          freshProfile.kycStatus === 'verified'
            ? 'verified'
            : freshProfile.kycStatus === 'rejected'
              ? 'rejected'
              : 'pending_review';
        setMyLandlordVerification((prev) => ({
          ...(prev || {
            uid: freshProfile.uid,
            fullName: freshProfile.displayName,
            nationalIdNumber: freshProfile.nationalIdNumber || '',
            ownerPhone: freshProfile.phone || '',
            governorate: 'القاهرة',
            district: '',
            ownershipDocType: 'title_deed',
            facialMatchScore: freshProfile.facialMatchScore || 0,
            submittedAtMs: Date.now(),
            badgeLabelAr:
              mappedStatus === 'verified' ? 'مالك موثق بالهوية والملكية والتحقق البيومتري' : 'طلب توثيق قيد المراجعة',
            badgeLabelEn: mappedStatus === 'verified' ? 'Verified Landlord' : 'Pending Review',
          }),
          uid: freshProfile.uid,
          fullName: freshProfile.displayName,
          ownerPhone: freshProfile.phone || prev?.ownerPhone || '',
          nationalIdNumber: freshProfile.nationalIdNumber || prev?.nationalIdNumber || '',
          nationalIdFrontUrl: freshProfile.nationalIdFrontUrl || prev?.nationalIdFrontUrl,
          nationalIdBackUrl: freshProfile.nationalIdBackUrl || prev?.nationalIdBackUrl,
          ownershipDocUrl: freshProfile.ownershipDocUrl || prev?.ownershipDocUrl,
          selfiePhotoUrl: freshProfile.selfiePhotoUrl || prev?.selfiePhotoUrl,
          facialMatchScore: freshProfile.facialMatchScore ?? prev?.facialMatchScore ?? 0,
          status: mappedStatus,
          rejectionReason: freshProfile.kycReviewNote,
          verifiedAtMs: mappedStatus === 'verified' ? prev?.verifiedAtMs || Date.now() : undefined,
        }));
      }

      if (freshProfile.nationalIdNumber || freshProfile.selfiePhotoUrl) {
        const mappedKycStatus: KycVerificationData['status'] =
          freshProfile.kycStatus === 'verified'
            ? 'approved'
            : freshProfile.kycStatus === 'rejected'
              ? 'rejected'
              : 'pending_review';
        setMyKycData((prev) => ({
          ...(prev || {
            fullName: freshProfile.displayName,
            nationalId: freshProfile.nationalIdNumber || '',
            phone: freshProfile.phone || '',
            governorate: 'القاهرة',
            idFrontPhotoUrl: freshProfile.nationalIdFrontUrl || null,
            idBackPhotoUrl: freshProfile.nationalIdBackUrl || null,
            selfiePhotoUrl: freshProfile.selfiePhotoUrl || null,
            facialMatchScore: freshProfile.facialMatchScore || 0,
            submittedAtMs: Date.now(),
            status: mappedKycStatus,
          }),
          fullName: freshProfile.displayName,
          nationalId: freshProfile.nationalIdNumber || prev?.nationalId || '',
          phone: freshProfile.phone || prev?.phone || '',
          idFrontPhotoUrl: freshProfile.nationalIdFrontUrl || prev?.idFrontPhotoUrl || null,
          idBackPhotoUrl: freshProfile.nationalIdBackUrl || prev?.idBackPhotoUrl || null,
          selfiePhotoUrl: freshProfile.selfiePhotoUrl || prev?.selfiePhotoUrl || null,
          facialMatchScore: freshProfile.facialMatchScore ?? prev?.facialMatchScore ?? 0,
          status: mappedKycStatus,
        }));
      }
    },
    [showToast, t]
  );

  // Supabase User Data Sync + Realtime Subscriptions + Tab Visibility/Focus Re-sync
  useEffect(() => {
    const activeUid = userAccountData?.uid || currentUser?.uid;
    if (!activeUid) return;

    let isMounted = true;
    let lastSyncMs = 0;

    async function syncUserData(uid: string, force = false) {
      const now = Date.now();
      if (!force && now - lastSyncMs < 3000) return;
      lastSyncMs = now;
      try {
        const [freshProfile, liveWallet, liveBookings, freshApts, freshSettings] = await Promise.all([
          getSupabaseProfile(uid).catch(() => null),
          fetchSupabaseWallet(uid).catch(() => null),
          fetchSupabaseBookings(uid).catch(() => null),
          fetchSupabaseApartments().catch(() => null),
          fetchSupabasePlatformSettings().catch(() => null),
        ]);

        if (!isMounted) return;
        if (freshProfile) applyLiveProfileSync(freshProfile, true);
        if (liveWallet) setWallet(liveWallet);
        if (liveBookings) {
          if (userAccountData?.role === 'landlord') {
            setMyLandlordBookings(liveBookings);
          } else {
            setMyTenantBookings(liveBookings);
          }
        }
        if (freshApts) setVerifiedDbApartments(freshApts);
        if (freshSettings) setPlatformSettings(freshSettings);
      } catch (err) {
        console.warn('[Supabase User Sync] Notice:', err);
      }
    }

    void syncUserData(activeUid, true);

    const userRealtimeChannel = supabase
      .channel(`ejar_user_realtime_${activeUid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${activeUid}` },
        (payload) => {
          if (!isMounted) return;
          if (payload.new && typeof payload.new === 'object') {
            const fresh = mapSupabaseProfileRow(payload.new as Record<string, unknown>);
            applyLiveProfileSync(fresh, true);
          } else {
            void syncUserData(activeUid, true);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        () => {
          if (!isMounted) return;
          void fetchSupabaseBookings(activeUid).then((liveBookings) => {
            if (!isMounted || !liveBookings) return;
            if (userAccountData?.role === 'landlord') setMyLandlordBookings(liveBookings);
            else setMyTenantBookings(liveBookings);
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments' },
        () => {
          if (!isMounted) return;
          void fetchSupabaseWallet(activeUid).then((w) => {
            if (isMounted && w) setWallet(w);
          });
          void fetchSupabaseBookings(activeUid).then((liveBookings) => {
            if (!isMounted || !liveBookings) return;
            if (userAccountData?.role === 'landlord') setMyLandlordBookings(liveBookings);
            else setMyTenantBookings(liveBookings);
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'electronic_contracts' },
        () => {
          if (!isMounted) return;
          void fetchSupabaseBookings(activeUid).then((liveBookings) => {
            if (!isMounted || !liveBookings) return;
            if (userAccountData?.role === 'landlord') setMyLandlordBookings(liveBookings);
            else setMyTenantBookings(liveBookings);
          });
        }
      )
      .subscribe();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncUserData(activeUid, false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      supabase.removeChannel(userRealtimeChannel);
    };
  }, [userAccountData?.uid, currentUser?.uid, userAccountData?.role, applyLiveProfileSync]);

  // Signed-in User Scoped Listeners (Gated strictly on verified `sessionTokenReady`)
  useEffect(() => {
    if (!authReady || !sessionTokenReady || !currentUser) {
      setMyDbApartments([]);
      setMyTenantBookings([]);
      setMyLandlordBookings([]);
      setMyTenantRequests([]);
      setMyLandlordRequests([]);
      setMyNotifications([]);
      setMyFavorites([]);
      setMyTenantVerification(null);
      setMyBanRecord(null);
      setMyTenantChatThreads([]);
      setMyLandlordChatThreads([]);
      return;
    }

    const uid = currentUser.uid;

    const unsubMyApts = onSnapshot(
      query(collection(db, 'apartments'), where('ownerId', '==', uid)),
      (snap) => {
        setMyDbApartments(
          snap.docs.map((d) =>
            normalizeApartmentRecord(d.data() as Record<string, unknown>, d.id, true)
          )
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'apartments (owner)', reportConnectivityIssue)
    );

    const unsubTenantBookings = onSnapshot(
      query(collection(db, 'bookings'), where('tenantId', '==', uid)),
      (snap) => {
        setMyTenantBookings(
          snap.docs
            .map((d) => normalizeBookingRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'bookings (tenant)', reportConnectivityIssue)
    );

    const unsubLandlordBookings = onSnapshot(
      query(collection(db, 'bookings'), where('landlordId', '==', uid)),
      (snap) => {
        setMyLandlordBookings(
          snap.docs
            .map((d) => normalizeBookingRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'bookings (landlord)', reportConnectivityIssue)
    );

    const unsubTenantRequests = onSnapshot(
      query(collection(db, 'rentalRequests'), where('tenantId', '==', uid)),
      (snap) => {
        setMyTenantRequests(
          snap.docs
            .map((d) => normalizeRentalRequestRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'rentalRequests (tenant)',
          reportConnectivityIssue
        )
    );

    const unsubLandlordRequests = onSnapshot(
      query(collection(db, 'rentalRequests'), where('landlordId', '==', uid)),
      (snap) => {
        setMyLandlordRequests(
          snap.docs
            .map((d) => normalizeRentalRequestRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'rentalRequests (landlord)',
          reportConnectivityIssue
        )
    );

    const unsubNotifications = onSnapshot(
      query(collection(db, 'notifications'), where('recipientId', '==', uid)),
      (snap) => {
        setMyNotifications(
          snap.docs
            .map((d) => normalizeNotificationRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'notifications', reportConnectivityIssue)
    );

    const unsubFavorites = onSnapshot(
      query(collection(db, 'favorites'), where('userId', '==', uid)),
      (snap) => {
        const list: FavoriteRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            const createdObj = data.createdAt as { toMillis?: () => number } | undefined;
            return {
              id: d.id,
              userId: String(data.userId || uid),
              apartmentId: String(data.apartmentId || ''),
              category: data.category || 'family_apartment',
              title: String(data.title || ''),
              governorate: String(data.governorate || 'القاهرة'),
              district: String(data.district || ''),
              dailyRateEgp: typeof data.dailyRateEgp === 'number' ? data.dailyRateEgp : 0,
              monthlyRentEgp: typeof data.monthlyRentEgp === 'number' ? data.monthlyRentEgp : 0,
              studentBedsCount:
                typeof data.studentBedsCount === 'number' ? data.studentBedsCount : 0,
              studentPricePerBedEgp:
                typeof data.studentPricePerBedEgp === 'number' ? data.studentPricePerBedEgp : 0,
              priceAlertEnabled: Boolean(data.priceAlertEnabled ?? false),
              baselineMonthlyRentEgp:
                typeof data.baselineMonthlyRentEgp === 'number'
                  ? data.baselineMonthlyRentEgp
                  : typeof data.monthlyRentEgp === 'number'
                    ? data.monthlyRentEgp
                    : 0,
              baselineDailyRateEgp:
                typeof data.baselineDailyRateEgp === 'number'
                  ? data.baselineDailyRateEgp
                  : typeof data.dailyRateEgp === 'number'
                    ? data.dailyRateEgp
                    : 0,
              lastAlertedRentEgp:
                typeof data.lastAlertedRentEgp === 'number' ? data.lastAlertedRentEgp : undefined,
              bedrooms: typeof data.bedrooms === 'number' ? data.bedrooms : 2,
              bathrooms: typeof data.bathrooms === 'number' ? data.bathrooms : 1,
              areaSqm: typeof data.areaSqm === 'number' ? data.areaSqm : 120,
              furnishing: data.furnishing || 'furnished',
              imageKey: data.imageKey || 'zamalek_nile',
              ownerId: String(data.ownerId || ''),
              ownerDisplayName: String(data.ownerDisplayName || ''),
              createdAtMs: createdObj?.toMillis?.() ?? Date.now(),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setMyFavorites(list);
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'favorites', reportConnectivityIssue)
    );

    const unsubKyc = onSnapshot(
      doc(db, 'tenantVerifications', uid),
      (snap) => {
        if (!snap.exists()) {
          setMyTenantVerification(null);
          return;
        }
        const raw = snap.data();
        const subObj = raw.submittedAt as { toMillis?: () => number } | undefined;
        const updObj = raw.updatedAt as { toMillis?: () => number } | undefined;
        setMyTenantVerification({
          userId: uid,
          tenantDisplayName: String(raw.tenantDisplayName || ''),
          tenantCategory: raw.tenantCategory || 'family',
          verificationStatus: raw.verificationStatus || 'pending_review',
          reviewNote: String(raw.reviewNote || ''),
          submittedAtMs: subObj?.toMillis?.() ?? Date.now(),
          updatedAtMs: updObj?.toMillis?.() ?? Date.now(),
        });
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.GET,
          `tenantVerifications/${uid}`,
          reportConnectivityIssue
        )
    );

    const unsubMyBan = onSnapshot(
      doc(db, 'bannedUsers', uid),
      (snap) => {
        if (!snap.exists()) {
          setMyBanRecord(null);
          return;
        }
        setMyBanRecord(
          normalizeBannedUserRecord(snap.data() as Record<string, unknown>, snap.id)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.GET,
          `bannedUsers/${uid}`,
          reportConnectivityIssue
        )
    );

    const unsubTenantChats = onSnapshot(
      query(collection(db, 'chatThreads'), where('tenantId', '==', uid)),
      (snap) => {
        setMyTenantChatThreads(
          snap.docs
            .map((d) => normalizeChatThreadRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'chatThreads (tenant)', reportConnectivityIssue)
    );

    const unsubLandlordChats = onSnapshot(
      query(collection(db, 'chatThreads'), where('landlordId', '==', uid)),
      (snap) => {
        setMyLandlordChatThreads(
          snap.docs
            .map((d) => normalizeChatThreadRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'chatThreads (landlord)',
          reportConnectivityIssue
        )
    );

    return () => {
      unsubMyApts();
      unsubTenantBookings();
      unsubLandlordBookings();
      unsubTenantRequests();
      unsubLandlordRequests();
      unsubNotifications();
      unsubFavorites();
      unsubKyc();
      unsubMyBan();
      unsubTenantChats();
      unsubLandlordChats();
    };
  }, [authReady, sessionTokenReady, currentUser, reportConnectivityIssue]);

  // Platform Admin Listeners & Showcase Seeding
  const [adminAptsLoaded, setAdminAptsLoaded] = useState(false);
  const [adminBookingsLoaded, setAdminBookingsLoaded] = useState(false);

  useEffect(() => {
    if (!authReady || !sessionTokenReady || !currentUser || !isAdmin) {
      setAdminAptsLoaded(false);
      setAdminBookingsLoaded(false);
      setAllAdminApartments([]);
      setAllAdminBookings([]);
      setAllAdminRentalRequests([]);
      setAllAdminReviews([]);
      setAllAdminTenantVerifications([]);
      setAllAdminBannedUsers([]);
      setAllAdminActivityLogs([]);
      setAllAdminChatThreads([]);
      return;
    }

    const unsubAllApts = onSnapshot(
      collection(db, 'apartments'),
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeApartmentRecord(d.data() as Record<string, unknown>, d.id, true)
        );
        setAllAdminApartments(list);
        setAdminAptsLoaded(true);
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'apartments (admin)', reportConnectivityIssue)
    );

    const unsubAllBookings = onSnapshot(
      collection(db, 'bookings'),
      (snap) => {
        setAllAdminBookings(
          snap.docs
            .map((d) => normalizeBookingRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
        setAdminBookingsLoaded(true);
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'bookings (admin)', reportConnectivityIssue)
    );

    const unsubAllRequests = onSnapshot(
      collection(db, 'rentalRequests'),
      (snap) => {
        setAllAdminRentalRequests(
          snap.docs
            .map((d) => normalizeRentalRequestRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'rentalRequests (admin)',
          reportConnectivityIssue
        )
    );

    const unsubAllReviews = onSnapshot(
      collection(db, 'reviews'),
      (snap) => {
        setAllAdminReviews(
          snap.docs
            .map((d) => {
              const raw = d.data();
              const createdObj = raw.createdAt as { toMillis?: () => number } | undefined;
              return {
                id: d.id,
                bookingId: String(raw.bookingId || d.id),
                apartmentId: String(raw.apartmentId || ''),
                apartmentTitle: String(raw.apartmentTitle || ''),
                governorate: String(raw.governorate || 'القاهرة'),
                landlordId: String(raw.landlordId || ''),
                landlordDisplayName: String(raw.landlordDisplayName || ''),
                tenantId: String(raw.tenantId || ''),
                tenantDisplayName: String(raw.tenantDisplayName || ''),
                rating: typeof raw.rating === 'number' ? raw.rating : 5,
                landlordRating: typeof raw.landlordRating === 'number' ? raw.landlordRating : 5,
                landlordVerdict: raw.landlordVerdict || 'trusted',
                comment: String(raw.comment || ''),
                visibilityStatus: raw.visibilityStatus || 'published',
                createdAtMs: createdObj?.toMillis?.() ?? Date.now(),
                isPersistedInDb: true,
              } as ReviewRecord;
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'reviews (admin)', reportConnectivityIssue)
    );

    const unsubAllKyc = onSnapshot(
      collection(db, 'tenantVerifications'),
      (snap) => {
        setAllAdminTenantVerifications(
          snap.docs
            .map((d) => {
              const raw = d.data();
              const subObj = raw.submittedAt as { toMillis?: () => number } | undefined;
              const updObj = raw.updatedAt as { toMillis?: () => number } | undefined;
              return {
                userId: d.id,
                tenantDisplayName: String(raw.tenantDisplayName || ''),
                tenantCategory: raw.tenantCategory || 'family',
                verificationStatus: raw.verificationStatus || 'pending_review',
                reviewNote: String(raw.reviewNote || ''),
                submittedAtMs: subObj?.toMillis?.() ?? Date.now(),
                updatedAtMs: updObj?.toMillis?.() ?? Date.now(),
              } as TenantVerificationRecord;
            })
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'tenantVerifications (admin)',
          reportConnectivityIssue
        )
    );

    const unsubAllBanned = onSnapshot(
      collection(db, 'bannedUsers'),
      (snap) => {
        setAllAdminBannedUsers(
          snap.docs
            .map((d) => normalizeBannedUserRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        );
      },
      (err) =>
        handleSnapshotError(err, OperationType.LIST, 'bannedUsers (admin)', reportConnectivityIssue)
    );

    const unsubAllActivityLogs = onSnapshot(
      collection(db, 'adminActivityLogs'),
      (snap) => {
        setAllAdminActivityLogs(
          snap.docs
            .map((d) => normalizeAdminActivityLogRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'adminActivityLogs (admin)',
          reportConnectivityIssue
        )
    );

    const unsubAllChats = onSnapshot(
      collection(db, 'chatThreads'),
      (snap) => {
        setAllAdminChatThreads(
          snap.docs
            .map((d) => normalizeChatThreadRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs)
        );
      },
      (err) =>
        handleSnapshotError(
          err,
          OperationType.LIST,
          'chatThreads (admin)',
          reportConnectivityIssue
        )
    );

    return () => {
      unsubAllApts();
      unsubAllBookings();
      unsubAllRequests();
      unsubAllReviews();
      unsubAllKyc();
      unsubAllBanned();
      unsubAllActivityLogs();
      unsubAllChats();
    };
  }, [authReady, sessionTokenReady, currentUser, isAdmin, reportConnectivityIssue]);

  // Auto-seeding showcase units disabled so platform starts 100% clean with real user data only

  // Auto-backfill anonymized /bookingDemandSignals for any historical completed bookings when Admin is active
  useEffect(() => {
    if (!authReady || !sessionTokenReady || !currentUser || !isAdmin) return;
    if (allAdminBookings.length === 0) return;

    const existingSignalIds = new Set(publicDemandSignals.map((s) => s.bookingId));
    const missingCompleted = allAdminBookings.filter(
      (b) =>
        b.status === 'completed' &&
        !existingSignalIds.has(b.id) &&
        !backfilledSignalIdsRef.current.has(b.id)
    );
    if (missingCompleted.length === 0) return;

    const aptLookup = new Map<string, ApartmentRecord>();
    allAdminApartments.forEach((a) => aptLookup.set(a.id, a));
    verifiedDbApartments.forEach((a) => aptLookup.set(a.id, a));

    missingCompleted.slice(0, 25).forEach((b) => {
      backfilledSignalIdsRef.current.add(b.id);
    });

    const timer = window.setTimeout(async () => {
      try {
        const batch = writeBatch(db);
        missingCompleted.slice(0, 25).forEach((b) => {
          batch.set(
            doc(db, 'bookingDemandSignals', b.id),
            buildBookingDemandSignalWritePayload(
              b,
              {
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              aptLookup
            )
          );
        });
        await batch.commit();
      } catch (err) {
        console.warn('Completed demand signal backfill skipped:', err);
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    sessionTokenReady,
    currentUser,
    isAdmin,
    allAdminBookings,
    allAdminApartments,
    verifiedDbApartments,
    publicDemandSignals,
  ]);

  const removedShowcaseSet = useMemo(
    () => new Set(platformSettings.removedShowcaseIds),
    [platformSettings.removedShowcaseIds]
  );

  const bannedListingOwnerIds = useMemo(() => {
    const ids = new Set<string>();
    publicBannedUsers.forEach((b) => {
      if (b.hideListings) ids.add(b.userId);
    });
    allAdminBannedUsers.forEach((b) => {
      if (b.hideListings) ids.add(b.userId);
    });
    supabaseBannedUsers.forEach((b) => {
      if (b.hideListings) ids.add(b.userId);
    });
    if (myBanRecord?.hideListings && currentUser) {
      ids.add(currentUser.uid);
    }
    return ids;
  }, [publicBannedUsers, allAdminBannedUsers, supabaseBannedUsers, myBanRecord, currentUser]);

  const mergedExploreApartments = useMemo(() => {
    const dbById = new Map<string, ApartmentRecord>();
    const rejectedIds = new Set<string>();

    const trackAndAddDbApartment = (apt: ApartmentRecord) => {
      if (apt.verificationStatus === 'rejected') {
        rejectedIds.add(apt.id);
        dbById.delete(apt.id);
        return;
      }
      if (
        apt.availabilityStatus !== 'reserved' &&
        apt.availabilityStatus !== 'rented' &&
        !rentedDeletedIds.has(apt.id) &&
        !removedShowcaseSet.has(apt.id) &&
        !bannedListingOwnerIds.has(apt.ownerId)
      ) {
        dbById.set(apt.id, {
          ...apt,
          commissionRatePct: getCategoryCommissionPct(apt.category, platformSettings),
        });
      }
    };

    verifiedDbApartments.forEach(trackAndAddDbApartment);
    myDbApartments.forEach((apt) => {
      if (!dbById.has(apt.id)) {
        trackAndAddDbApartment(apt);
      }
    });
    if (isAdmin) {
      allAdminApartments.forEach((apt) => {
        if (!dbById.has(apt.id)) {
          trackAndAddDbApartment(apt);
        }
      });
    }

    const bookedSet = new Set<string>([
      ...Array.from(rentedDeletedIds),
      ...myTenantBookings.map((b) => b.apartmentId),
      ...myLandlordBookings.map((b) => b.apartmentId),
      ...allAdminBookings.map((b) => b.apartmentId),
    ]);

    const result: ApartmentRecord[] = Array.from(dbById.values());

    SHOWCASE_APARTMENTS.forEach((showcase) => {
      if (
        !dbById.has(showcase.id) &&
        !rejectedIds.has(showcase.id) &&
        !bookedSet.has(showcase.id) &&
        !removedShowcaseSet.has(showcase.id) &&
        !bannedListingOwnerIds.has(showcase.ownerId)
      ) {
        result.push({
          ...showcase,
          commissionRatePct: getCategoryCommissionPct(showcase.category, platformSettings),
          isPersistedInDb: false,
        });
      }
    });

    let customEdits: Record<string, Partial<ApartmentRecord>> = {};
    try {
      const rawEdits = localStorage.getItem('ejar_custom_apartment_edits');
      if (rawEdits) customEdits = JSON.parse(rawEdits);
    } catch {}

    const finalResult = result.map((apt) => {
      const merged = customEdits[apt.id] ? { ...apt, ...customEdits[apt.id] } : apt;
      if (verifiedUserIds.size > 0 && merged.ownerId !== 'showcase_owner') {
        const ownerVerified = verifiedUserIds.has(merged.ownerId);
        if (!ownerVerified && merged.verificationStatus === 'verified') {
          return { ...merged, verificationStatus: 'pending_review' as const };
        }
        if (ownerVerified && merged.verificationStatus === 'pending_review') {
          return { ...merged, verificationStatus: 'verified' as const };
        }
      }
      return merged;
    });

    return finalResult;
  }, [
    verifiedDbApartments,
    myDbApartments,
    allAdminApartments,
    isAdmin,
    rentedDeletedIds,
    removedShowcaseSet,
    bannedListingOwnerIds,
    myTenantBookings,
    myLandlordBookings,
    allAdminBookings,
    platformSettings,
    supabaseLive,
    verifiedUserIds,
  ]);

  const mergedReviews = useMemo(() => {
    const visiblePublished = publishedDbReviews.filter(
      (r) =>
        !bannedListingOwnerIds.has(r.tenantId) &&
        !bannedListingOwnerIds.has(r.landlordId) &&
        !removedShowcaseSet.has(r.apartmentId)
    );
    const dbIds = new Set(publishedDbReviews.map((r) => r.id));
    const visibleShowcase = SHOWCASE_REVIEWS.filter(
      (sr) =>
        !dbIds.has(sr.id) &&
        !bannedListingOwnerIds.has(sr.tenantId) &&
        !bannedListingOwnerIds.has(sr.landlordId) &&
        !removedShowcaseSet.has(sr.apartmentId)
    );
    return [...visiblePublished, ...visibleShowcase];
  }, [publishedDbReviews, bannedListingOwnerIds, removedShowcaseSet]);

  const completedDemandSignals = useMemo<BookingDemandSignalRecord[]>(() => {
    const aptLookup = new Map<string, ApartmentRecord>();
    verifiedDbApartments.forEach((a) => aptLookup.set(a.id, a));
    myDbApartments.forEach((a) => aptLookup.set(a.id, a));
    allAdminApartments.forEach((a) => aptLookup.set(a.id, a));

    const byBookingId = new Map<string, BookingDemandSignalRecord>();

    publicDemandSignals.forEach((sig) => {
      if (sig.status === 'completed') {
        byBookingId.set(sig.bookingId, sig);
      }
    });

    const mergeCompletedBookings = (bookings: BookingRecord[]) => {
      bookings.forEach((b) => {
        if (b.status === 'completed' && !byBookingId.has(b.id)) {
          byBookingId.set(b.id, bookingToDemandSignalRecord(b, aptLookup));
        }
      });
    };

    mergeCompletedBookings(allAdminBookings);
    mergeCompletedBookings(myTenantBookings);
    mergeCompletedBookings(myLandlordBookings);

    return Array.from(byBookingId.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [
    publicDemandSignals,
    allAdminBookings,
    myTenantBookings,
    myLandlordBookings,
    verifiedDbApartments,
    myDbApartments,
    allAdminApartments,
  ]);

  const favoriteApartmentIds = useMemo(
    () => new Set(myFavorites.map((f) => f.apartmentId)),
    [myFavorites]
  );

  const priceAlertApartmentIds = useMemo(
    () => new Set(myFavorites.filter((f) => f.priceAlertEnabled).map((f) => f.apartmentId)),
    [myFavorites]
  );

  const unreadNotificationsCount = useMemo(
    () => myNotifications.filter((n) => !n.isRead).length,
    [myNotifications]
  );

  const myChatThreads = useMemo(() => {
    const byId = new Map<string, ChatThreadRecord>();
    myTenantChatThreads.forEach((th) => byId.set(th.id, th));
    myLandlordChatThreads.forEach((th) => byId.set(th.id, th));
    return Array.from(byId.values()).sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
  }, [myTenantChatThreads, myLandlordChatThreads]);

  // Real-Time Price Drop Watcher on Saved Favorites with Active Price Alert
  useEffect(() => {
    if (!currentUser || !sessionTokenReady || myFavorites.length === 0) return;

    const liveMap = new Map<string, ApartmentRecord>();
    mergedExploreApartments.forEach((a) => liveMap.set(a.id, a));
    myDbApartments.forEach((a) => liveMap.set(a.id, a));

    myFavorites.forEach((fav) => {
      if (!fav.priceAlertEnabled) return;
      const liveApt = liveMap.get(fav.apartmentId);
      if (!liveApt) return;

      const baseMonthly = fav.baselineMonthlyRentEgp ?? fav.monthlyRentEgp;
      const baseDaily = fav.baselineDailyRateEgp ?? fav.dailyRateEgp ?? 0;

      const monthlyDropped = baseMonthly > 0 && liveApt.monthlyRentEgp < baseMonthly;
      const dailyDropped =
        baseDaily > 0 && liveApt.dailyRateEgp > 0 && liveApt.dailyRateEgp < baseDaily;

      if (!monthlyDropped && !dailyDropped) return;

      const newPrimaryPrice = dailyDropped ? liveApt.dailyRateEgp : liveApt.monthlyRentEgp;
      const oldPrimaryPrice = dailyDropped ? baseDaily : baseMonthly;
      const dedupKey = `${fav.id}_${liveApt.monthlyRentEgp}_${liveApt.dailyRateEgp}`;

      if (alertedPriceKeysRef.current.has(dedupKey)) return;
      if (fav.lastAlertedRentEgp === newPrimaryPrice) return;

      alertedPriceKeysRef.current.add(dedupKey);

      const dropDiff = oldPrimaryPrice - newPrimaryPrice;
      const dropPct = Math.max(1, Math.round((dropDiff / oldPrimaryPrice) * 100));

      const safeActorName = (currentUser.displayName?.trim() || 'منصة إيجار').slice(0, 80);
      const actorName = safeActorName.length >= 2 ? safeActorName : 'منصة إيجار';
      const safeTitle =
        liveApt.title.trim().slice(0, 120).length >= 2
          ? liveApt.title.trim().slice(0, 120)
          : 'وحدة عقارية موثقة';
      const safeGov =
        liveApt.governorate.trim().slice(0, 50).length >= 2
          ? liveApt.governorate.trim().slice(0, 50)
          : 'القاهرة';

      const notifId = buildNotificationId('ntf_pd');
      const unitDescAr = dailyDropped ? 'اليومي' : 'الشهري';
      const batch = writeBatch(db);

      batch.update(doc(db, 'favorites', fav.id), {
        priceAlertEnabled: true,
        baselineMonthlyRentEgp: liveApt.monthlyRentEgp,
        baselineDailyRateEgp: liveApt.dailyRateEgp || 0,
        monthlyRentEgp: liveApt.monthlyRentEgp,
        dailyRateEgp: liveApt.dailyRateEgp || 0,
        lastAlertedRentEgp: newPrimaryPrice,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        recipientId: currentUser.uid,
        actorId: currentUser.uid,
        actorDisplayName: actorName,
        recipientRole: 'tenant',
        statusType: 'price_drop',
        relatedEntityType: 'favorite',
        relatedEntityId: fav.id,
        apartmentId: liveApt.id,
        apartmentTitle: safeTitle,
        governorate: safeGov,
        amountEgp: newPrimaryPrice,
        title: `تنبيه انخفاض السعر (${dropPct}%-) — ${safeTitle}`.slice(0, 140),
        message: `انخفض سعر الإيجار ${unitDescAr} لوحدة «${safeTitle}» المحفوظة بالمفضلة من ${formatEgp(
          oldPrimaryPrice
        )} ج.م إلى ${formatEgp(newPrimaryPrice)} ج.م (وفر ${formatEgp(dropDiff)} ج.م).`.slice(
          0,
          500
        ),
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      void batch
        .commit()
        .then(() => {
          showToast(
            t(
              `انخفض سعر «${safeTitle}» إلى ${formatEgp(newPrimaryPrice)} ج.م — تم إرسال تنبيه في عقودي`,
              `Price dropped on "${safeTitle}" to ${formatNumber(newPrimaryPrice)} EGP!`
            )
          );
        })
        .catch((err) => {
          alertedPriceKeysRef.current.delete(dedupKey);
          handleSnapshotError(
            err,
            OperationType.WRITE,
            `favorites/${fav.id}`,
            reportConnectivityIssue
          );
        });
    });
  }, [
    currentUser,
    sessionTokenReady,
    myFavorites,
    mergedExploreApartments,
    myDbApartments,
    showToast,
    reportConnectivityIssue,
    t,
    formatNumber,
  ]);

  // Keep selectedApartment & checkoutApartment synced with live Admin edits, hides, deletions, or bans
  useEffect(() => {
    if (!selectedApartment) return;
    const updated =
      mergedExploreApartments.find((a) => a.id === selectedApartment.id) ||
      (!bannedListingOwnerIds.has(selectedApartment.ownerId)
        ? myDbApartments.find((a) => a.id === selectedApartment.id)
        : undefined);
    if (!updated) {
      setSelectedApartment(null);
      return;
    }
    if (updated !== selectedApartment) {
      setSelectedApartment(updated);
    }
  }, [mergedExploreApartments, myDbApartments, bannedListingOwnerIds, selectedApartment]);

  useEffect(() => {
    if (!checkoutApartment) return;
    // Do not auto-close the checkout modal right after a successful escrow booking completes,
    // so the user can inspect their payment receipt before dismissing or navigating to My Contracts.
    if (rentedDeletedIds.has(checkoutApartment.id)) return;
    const updated =
      mergedExploreApartments.find((a) => a.id === checkoutApartment.id) ||
      (activeCheckoutRequest && !bannedListingOwnerIds.has(checkoutApartment.ownerId)
        ? myDbApartments.find((a) => a.id === checkoutApartment.id)
        : undefined);
    if (!updated && !activeCheckoutRequest) {
      setCheckoutApartment(null);
      return;
    }
    if (updated && updated !== checkoutApartment) {
      setCheckoutApartment(updated);
    }
  }, [
    mergedExploreApartments,
    myDbApartments,
    bannedListingOwnerIds,
    rentedDeletedIds,
    checkoutApartment,
    activeCheckoutRequest,
  ]);

  const handleSignIn = async () => {
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
          queryParams: {
            prompt: 'select_account',
            access_type: 'offline',
          },
        },
      });
      if (error) {
        throw error;
      }
    } catch (err) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : t(
              'تعذر تسجيل الدخول بحساب Google. تأكد من تفعيل Google في Supabase أو استخدم البريد الإلكتروني وكلمة المرور.',
              'Google Sign-In unavailable. Ensure Google provider is enabled in Supabase or use email & password.'
            );
      showToast(errorMsg);
      throw new Error(errorMsg);
    }
  };

  const handleSignOut = async () => {
    try {
      await Promise.allSettled([
        signOut(auth),
        supabase.auth.signOut(),
      ]);
    } finally {
      try {
        localStorage.removeItem('ejar_custom_user');
        localStorage.removeItem('ejar_custom_photo');
      } catch {}
      setAdminSessionToken(null);
      setVerifiedAdminSessionEmail(null);
      setCurrentUser(null);
      setUserAccountData(null);
      setSessionTokenReady(false);
      setSessionExpiresAtMs(null);
      setActiveTab('explore');
    }
  };

  const handleSwitchAccount = async () => {
    try {
      await signOut(auth);
      setCurrentUser(null);
      setSessionTokenReady(false);
      setSessionExpiresAtMs(null);
    } catch {
      // Proceed to Google popup sign-in
    }
    await handleSignIn();
  };

  const handleRetryCloudConnection = async () => {
    setRetryingConnection(true);
    try {
      const publicOk = await probePublicFirestoreConnection();
      if (!publicOk) {
        setCloudDiag({
          status: 'offline_retrying',
          detail: 'Firestore backend unreachable',
          checkedAtMs: Date.now(),
        });
        showToast(
          t(
            'لا يزال الاتصال السحابي غير مستقر — تأكد من الإنترنت وأعد المحاولة',
            'Cloud backend is still unreachable — check connection and retry'
          )
        );
        return;
      }

      if (auth.currentUser) {
        const res = await validateAuthenticatedSession(auth.currentUser);
        if (res.ok) {
          setCurrentUser(auth.currentUser);
          setSessionTokenReady(true);
          setSessionExpiresAtMs(res.expiresAtMs);
        } else {
          setCurrentUser(null);
          setSessionTokenReady(false);
          setSessionExpiresAtMs(null);
        }
      }

      setCloudDiag({
        status: 'nominal',
        detail: null,
        checkedAtMs: Date.now(),
      });
      showToast(
        t(
          'تم التحقق من سلامة الاتصال السحابي بنجاح — اضغط «تسجيل الدخول» للمتابعة',
          'Cloud connection verified — click Sign In to continue'
        )
      );
    } finally {
      setRetryingConnection(false);
    }
  };

  const handleRefreshExploreData = useCallback(async () => {
    const aptsQuery = query(
      collection(publicDb, 'apartments'),
      where('verificationStatus', '==', 'verified')
    );
    const revsQuery = query(
      collection(publicDb, 'reviews'),
      where('visibilityStatus', '==', 'published')
    );
    const bannedQuery = query(
      collection(publicDb, 'bannedUsers'),
      where('hideListings', '==', true)
    );
    const demandQuery = query(
      collection(publicDb, 'bookingDemandSignals'),
      where('status', '==', 'completed')
    );
    const configRef = doc(publicDb, 'platformSettings', 'config');

    try {
      const [configSnap, aptsSnap, revsSnap, bannedSnap, demandSnap] = await Promise.all([
        getDocFromServer(configRef),
        getDocsFromServer(aptsQuery),
        getDocsFromServer(revsQuery),
        getDocsFromServer(bannedQuery),
        getDocsFromServer(demandQuery),
      ]);

      setPlatformSettings(
        configSnap.exists()
          ? normalizePlatformSettings(configSnap.data() as Record<string, unknown>)
          : DEFAULT_PLATFORM_SETTINGS
      );

      if (aptsSnap.docs.length > 0) {
        setVerifiedDbApartments(
          aptsSnap.docs.map((d) =>
            normalizeApartmentRecord(d.data() as Record<string, unknown>, d.id, true)
          )
        );
      } else {
        const freshSupabase = await fetchSupabaseApartments();
        if (freshSupabase.length > 0) {
          setVerifiedDbApartments(freshSupabase);
        }
      }

      setPublicBannedUsers(
        bannedSnap.docs.map((d) =>
          normalizeBannedUserRecord(d.data() as Record<string, unknown>, d.id)
        )
      );

      setPublicDemandSignals(
        demandSnap.docs
          .map((d) =>
            normalizeBookingDemandSignalRecord(d.data() as Record<string, unknown>, d.id)
          )
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      );

      setPublishedDbReviews(
        revsSnap.docs.map((d) => {
          const raw = d.data();
          const createdObj = raw.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: d.id,
            bookingId: String(raw.bookingId || d.id),
            apartmentId: String(raw.apartmentId || ''),
            apartmentTitle: String(raw.apartmentTitle || ''),
            governorate: String(raw.governorate || 'القاهرة'),
            landlordId: String(raw.landlordId || ''),
            landlordDisplayName: String(raw.landlordDisplayName || ''),
            tenantId: String(raw.tenantId || ''),
            tenantDisplayName: String(raw.tenantDisplayName || ''),
            rating: typeof raw.rating === 'number' ? raw.rating : 5,
            landlordRating: typeof raw.landlordRating === 'number' ? raw.landlordRating : 5,
            landlordVerdict: raw.landlordVerdict || 'trusted',
            comment: String(raw.comment || ''),
            visibilityStatus: raw.visibilityStatus || 'published',
            createdAtMs: createdObj?.toMillis?.() ?? Date.now(),
            isPersistedInDb: true,
          };
        })
      );

      if (sessionTokenReady && currentUser) {
        const uid = currentUser.uid;
        const [favSnap, tenantBookingSnap] = await Promise.all([
          getDocsFromServer(query(collection(db, 'favorites'), where('userId', '==', uid))),
          getDocsFromServer(query(collection(db, 'bookings'), where('tenantId', '==', uid))),
        ]);

        setMyFavorites(
          favSnap.docs
            .map((d) => {
              const data = d.data();
              const createdObj = data.createdAt as { toMillis?: () => number } | undefined;
              return {
                id: d.id,
                userId: String(data.userId || uid),
                apartmentId: String(data.apartmentId || ''),
                category: data.category || 'family_apartment',
                title: String(data.title || ''),
                governorate: String(data.governorate || 'القاهرة'),
                district: String(data.district || ''),
                dailyRateEgp: typeof data.dailyRateEgp === 'number' ? data.dailyRateEgp : 0,
                monthlyRentEgp: typeof data.monthlyRentEgp === 'number' ? data.monthlyRentEgp : 0,
                studentBedsCount:
                  typeof data.studentBedsCount === 'number' ? data.studentBedsCount : 0,
                studentPricePerBedEgp:
                  typeof data.studentPricePerBedEgp === 'number' ? data.studentPricePerBedEgp : 0,
                priceAlertEnabled: Boolean(data.priceAlertEnabled ?? false),
                baselineMonthlyRentEgp:
                  typeof data.baselineMonthlyRentEgp === 'number'
                    ? data.baselineMonthlyRentEgp
                    : typeof data.monthlyRentEgp === 'number'
                      ? data.monthlyRentEgp
                      : 0,
                baselineDailyRateEgp:
                  typeof data.baselineDailyRateEgp === 'number'
                    ? data.baselineDailyRateEgp
                    : typeof data.dailyRateEgp === 'number'
                      ? data.dailyRateEgp
                      : 0,
                lastAlertedRentEgp:
                  typeof data.lastAlertedRentEgp === 'number' ? data.lastAlertedRentEgp : undefined,
                bedrooms: typeof data.bedrooms === 'number' ? data.bedrooms : 2,
                bathrooms: typeof data.bathrooms === 'number' ? data.bathrooms : 1,
                areaSqm: typeof data.areaSqm === 'number' ? data.areaSqm : 120,
                furnishing: data.furnishing || 'furnished',
                imageKey: data.imageKey || 'zamalek_nile',
                ownerId: String(data.ownerId || ''),
                ownerDisplayName: String(data.ownerDisplayName || ''),
                createdAtMs: createdObj?.toMillis?.() ?? Date.now(),
              } as FavoriteRecord;
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );

        setMyTenantBookings(
          tenantBookingSnap.docs
            .map((d) => normalizeBookingRecord(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      }

      setCloudDiag({
        status: 'nominal',
        detail: null,
        checkedAtMs: Date.now(),
      });
      setLastRefreshedAtMs(Date.now());
    } catch (err) {
      handleSnapshotError(
        err,
        OperationType.LIST,
        'apartments/pull-to-refresh',
        reportConnectivityIssue
      );
      setLastRefreshedAtMs(Date.now());
    }
  }, [sessionTokenReady, currentUser, reportConnectivityIssue]);

  const handleCopyActivationUrl = async () => {
    try {
      await navigator.clipboard.writeText(TOKEN_SERVICE_CONSOLE_URL);
      setCopiedConsoleUrl(true);
      window.setTimeout(() => setCopiedConsoleUrl(false), 2500);
      showToast(
        t(
          'تم نسخ رابط تفعيل خدمة Token Service API إلى الحافظة',
          'Token Service API activation link copied to clipboard'
        )
      );
    } catch {
      showToast(TOKEN_SERVICE_CONSOLE_URL);
    }
  };

  const buildFavoriteCreatePayload = (uid: string, apt: ApartmentRecord) => {
    const safeTitle =
      apt.title.trim().slice(0, 120).length >= 5
        ? apt.title.trim().slice(0, 120)
        : 'وحدة سكنية موثقة على إيجار';
    const safeGov =
      apt.governorate.trim().slice(0, 50).length >= 2
        ? apt.governorate.trim().slice(0, 50)
        : 'القاهرة';
    const safeDistrict =
      apt.district.trim().slice(0, 80).length >= 2
        ? apt.district.trim().slice(0, 80)
        : 'وسط البلد';
    const safeOwnerName =
      apt.ownerDisplayName.trim().slice(0, 80).length >= 2
        ? apt.ownerDisplayName.trim().slice(0, 80)
        : 'مالك موثق';

    return {
      userId: uid,
      apartmentId: apt.id,
      category: apt.category,
      title: safeTitle,
      governorate: safeGov,
      district: safeDistrict,
      dailyRateEgp: apt.dailyRateEgp || 0,
      monthlyRentEgp: apt.monthlyRentEgp,
      studentBedsCount: apt.studentBedsCount || 0,
      studentPricePerBedEgp: apt.studentPricePerBedEgp || 0,
      priceAlertEnabled: true,
      baselineMonthlyRentEgp: apt.monthlyRentEgp,
      baselineDailyRateEgp: apt.dailyRateEgp || 0,
      bedrooms: apt.bedrooms,
      bathrooms: apt.bathrooms,
      areaSqm: apt.areaSqm,
      furnishing: apt.furnishing,
      imageKey: apt.imageKey,
      ownerId: apt.ownerId,
      ownerDisplayName: safeOwnerName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
  };

  // Hydrate favorites & price alerts for the active user (works for Google, Email/Password, and Supabase sessions)
  useEffect(() => {
    const uid = effectiveUser?.uid;
    if (!uid) {
      setMyFavorites([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`ejar_favorites_${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as FavoriteRecord[];
        if (Array.isArray(parsed)) {
          setMyFavorites((prev) => {
            const map = new Map<string, FavoriteRecord>();
            parsed.forEach((f) => map.set(f.id, f));
            prev.forEach((f) => map.set(f.id, f));
            return Array.from(map.values());
          });
        }
      }
    } catch {}
  }, [effectiveUser?.uid]);

  // Trigger top header bell notifications when a watched apartment drops in price
  useEffect(() => {
    const uid = effectiveUser?.uid;
    if (!uid || myFavorites.length === 0 || verifiedDbApartments.length === 0) return;
    const aptById = new Map(verifiedDbApartments.map((a) => [a.id, a]));
    let changed = false;
    const updatedFavs = myFavorites.map((fav) => {
      if (!fav.priceAlertEnabled) return fav;
      const liveApt = aptById.get(fav.apartmentId);
      if (!liveApt) return fav;
      const baselineRent = fav.baselineMonthlyRentEgp ?? fav.monthlyRentEgp ?? 0;
      if (liveApt.monthlyRentEgp > 0 && baselineRent > 0 && liveApt.monthlyRentEgp < baselineRent) {
        changed = true;
        void pushInAppNotification({
          recipientId: uid,
          statusType: 'price_drop',
          relatedEntityType: 'apartment',
          apartmentId: liveApt.id,
          apartmentTitle: liveApt.title,
          governorate: liveApt.governorate,
          amountEgp: liveApt.monthlyRentEgp,
          title: 'انخفاض سعر وحدة تتابعها ✓',
          message: `انخفض إيجار «${liveApt.title}» من ${formatEgp(baselineRent)} إلى ${formatEgp(liveApt.monthlyRentEgp)} شهرياً.`,
        });
        return {
          ...fav,
          baselineMonthlyRentEgp: liveApt.monthlyRentEgp,
          monthlyRentEgp: liveApt.monthlyRentEgp,
        };
      }
      return fav;
    });
    if (changed) {
      setMyFavorites(updatedFavs);
      try {
        localStorage.setItem(`ejar_favorites_${uid}`, JSON.stringify(updatedFavs));
      } catch {}
    }
  }, [verifiedDbApartments, myFavorites, effectiveUser?.uid, pushInAppNotification]);

  const persistLocalFavorites = useCallback((uid: string, list: FavoriteRecord[]) => {
    setMyFavorites(list);
    try {
      localStorage.setItem(`ejar_favorites_${uid}`, JSON.stringify(list));
    } catch {}
  }, []);

  const handleToggleFavorite = async (apt: ApartmentRecord) => {
    if (!effectiveUser) {
      showToast(t('يرجى تسجيل الدخول لحفظ الوحدة في المفضلة.', 'Please sign in to save favorites.'));
      setIsAuthModalOpen(true);
      return;
    }

    const uid = effectiveUser.uid;
    const favId = buildFavoriteDocId(uid, apt.id);
    const exists = favoriteApartmentIds.has(apt.id);
    setTogglingFavoriteId(apt.id);

    try {
      if (exists) {
        const nextList = myFavorites.filter((f) => f.apartmentId !== apt.id);
        persistLocalFavorites(uid, nextList);
        if (currentUser && sessionTokenReady) {
          void deleteDoc(doc(db, 'favorites', favId)).catch(() => undefined);
        }
        showToast(t('تمت إزالة الوحدة من المفضلة.', 'Removed from Favorites.'));
      } else {
        const now = Date.now();
        const newFav: FavoriteRecord = {
          id: favId,
          userId: uid,
          apartmentId: apt.id,
          title: apt.title,
          governorate: apt.governorate,
          district: apt.district,
          category: apt.category,
          monthlyRentEgp: apt.monthlyRentEgp,
          dailyRateEgp: apt.dailyRateEgp || 0,
          baselineMonthlyRentEgp: apt.monthlyRentEgp,
          baselineDailyRateEgp: apt.dailyRateEgp || 0,
          priceAlertEnabled: true,
          bedrooms: apt.bedrooms,
          bathrooms: apt.bathrooms,
          areaSqm: apt.areaSqm,
          furnishing: apt.furnishing,
          ownerId: apt.ownerId,
          ownerDisplayName: apt.ownerDisplayName,
          imageKey: apt.imageKey,
          createdAtMs: now,
        };
        const nextList = [newFav, ...myFavorites.filter((f) => f.apartmentId !== apt.id)];
        persistLocalFavorites(uid, nextList);
        if (currentUser && sessionTokenReady) {
          void setDoc(doc(db, 'favorites', favId), buildFavoriteCreatePayload(uid, apt)).catch(() => undefined);
        }
        showToast(
          t(
            'تم حفظ الوحدة في «عقودي والمفضلة» مع تفعيل تنبيهات الجرس ✓',
            'Saved to My Contracts & Favorites with alerts enabled ✓'
          )
        );
      }
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  const handleTogglePriceAlert = async (apt: ApartmentRecord) => {
    if (!effectiveUser) {
      showToast(t('يرجى تسجيل الدخول لتفعيل تنبيهات الشقة.', 'Please sign in to enable unit alerts.'));
      setIsAuthModalOpen(true);
      return;
    }

    const uid = effectiveUser.uid;
    const favId = buildFavoriteDocId(uid, apt.id);
    const existingFav = myFavorites.find((f) => f.apartmentId === apt.id);
    setTogglingFavoriteId(apt.id);

    try {
      if (!existingFav) {
        const now = Date.now();
        const newFav: FavoriteRecord = {
          id: favId,
          userId: uid,
          apartmentId: apt.id,
          title: apt.title,
          governorate: apt.governorate,
          district: apt.district,
          category: apt.category,
          monthlyRentEgp: apt.monthlyRentEgp,
          dailyRateEgp: apt.dailyRateEgp || 0,
          baselineMonthlyRentEgp: apt.monthlyRentEgp,
          baselineDailyRateEgp: apt.dailyRateEgp || 0,
          priceAlertEnabled: true,
          bedrooms: apt.bedrooms,
          bathrooms: apt.bathrooms,
          areaSqm: apt.areaSqm,
          furnishing: apt.furnishing,
          ownerId: apt.ownerId,
          ownerDisplayName: apt.ownerDisplayName,
          imageKey: apt.imageKey,
          createdAtMs: now,
        };
        const nextList = [newFav, ...myFavorites];
        persistLocalFavorites(uid, nextList);
        if (currentUser && sessionTokenReady) {
          void setDoc(doc(db, 'favorites', favId), buildFavoriteCreatePayload(uid, apt)).catch(() => undefined);
        }
        void pushInAppNotification({
          recipientId: uid,
          statusType: 'price_drop',
          relatedEntityType: 'apartment',
          apartmentId: apt.id,
          apartmentTitle: apt.title,
          governorate: apt.governorate,
          amountEgp: apt.monthlyRentEgp,
          title: 'تم تفعيل متابعة وتنبيهات الوحدة 🔔',
          message: `سيصلك إشعار فوري في جرس التنبيهات عند أي تخفيض في سعر «${apt.title}» أو تحديث عليها.`,
        });
        showToast(
          t(
            'تم حفظ الوحدة في المفضلة وتفعيل تنبيهات الجرس بنجاح ✓',
            'Saved to Favorites & Bell Alerts enabled ✓'
          )
        );
      } else {
        const nextEnabled = !existingFav.priceAlertEnabled;
        const nextList = myFavorites.map((f) =>
          f.apartmentId === apt.id
            ? {
                ...f,
                priceAlertEnabled: nextEnabled,
                baselineMonthlyRentEgp: apt.monthlyRentEgp,
                baselineDailyRateEgp: apt.dailyRateEgp || 0,
                monthlyRentEgp: apt.monthlyRentEgp,
                dailyRateEgp: apt.dailyRateEgp || 0,
                updatedAtMs: Date.now(),
              }
            : f
        );
        persistLocalFavorites(uid, nextList);
        if (currentUser && sessionTokenReady) {
          void updateDoc(doc(db, 'favorites', favId), {
            priceAlertEnabled: nextEnabled,
            baselineMonthlyRentEgp: apt.monthlyRentEgp,
            baselineDailyRateEgp: apt.dailyRateEgp || 0,
            monthlyRentEgp: apt.monthlyRentEgp,
            dailyRateEgp: apt.dailyRateEgp || 0,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        if (nextEnabled) {
          void pushInAppNotification({
            recipientId: uid,
            statusType: 'price_drop',
            relatedEntityType: 'apartment',
            apartmentId: apt.id,
            apartmentTitle: apt.title,
            governorate: apt.governorate,
            amountEgp: apt.monthlyRentEgp,
            title: 'تم تفعيل متابعة وتنبيهات الوحدة 🔔',
            message: `سيصلك إشعار فوري في جرس التنبيهات عند أي تخفيض في سعر «${apt.title}» أو تحديث عليها.`,
          });
        }
        showToast(
          nextEnabled
            ? t('تم تفعيل تنبيه انخفاض السعر لهذه الوحدة ✓', 'Price Drop Alert enabled ✓')
            : t('تم إيقاف تنبيه انخفاض السعر لهذه الوحدة', 'Price Drop Alert paused')
        );
      }
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  const handleRemoveFavoriteById = async (fav: FavoriteRecord) => {
    if (!effectiveUser) return;
    setTogglingFavoriteId(fav.apartmentId);
    try {
      const nextList = myFavorites.filter((f) => f.id !== fav.id && f.apartmentId !== fav.apartmentId);
      persistLocalFavorites(effectiveUser.uid, nextList);
      if (currentUser && sessionTokenReady) {
        void deleteDoc(doc(db, 'favorites', fav.id)).catch(() => undefined);
      }
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  const existingReviewForModal = useMemo(() => {
    if (!reviewModalBooking || !currentUser) return null;
    return (
      mergedReviews.find(
        (r) => r.bookingId === reviewModalBooking.id && r.tenantId === currentUser.uid
      ) || null
    );
  }, [reviewModalBooking, mergedReviews, currentUser]);

  const combinedAdminApartments = useMemo(() => {
    const byId = new Map<string, ApartmentRecord>();
    verifiedDbApartments.forEach((a) => byId.set(a.id, a));
    myDbApartments.forEach((a) => {
      if (!byId.has(a.id)) byId.set(a.id, a);
    });
    allAdminApartments.forEach((a) => {
      if (!byId.has(a.id)) byId.set(a.id, a);
    });
    return Array.from(byId.values());
  }, [verifiedDbApartments, myDbApartments, allAdminApartments]);

  const combinedBannedUsers = useMemo(() => {
    const map = new Map<string, BannedUserRecord>();
    supabaseBannedUsers.forEach((b) => map.set(b.userId, b));
    allAdminBannedUsers.forEach((b) => {
      if (!map.has(b.userId)) map.set(b.userId, b);
    });
    return Array.from(map.values());
  }, [supabaseBannedUsers, allAdminBannedUsers]);

  const activeUserBanRecord = useMemo(() => {
    if (myBanRecord) return myBanRecord;
    const uid = effectiveUser?.uid;
    if (!uid) return null;
    return supabaseBannedUsers.find((b) => b.userId === uid) || null;
  }, [myBanRecord, effectiveUser?.uid, supabaseBannedUsers]);

  const hasPaidForApartmentChat = useCallback(
    (aptId: string, ownerId?: string, thread?: ChatThreadRecord | null): boolean => {
      if (isAdmin) return true;
      if (effectiveUser?.uid && ownerId && effectiveUser.uid === ownerId) return true;
      if (effectiveUser?.uid && thread?.landlordId === effectiveUser.uid) return true;
      if (thread?.commissionPaid) return true;
      const hasPaidBooking = myTenantBookings.some(
        (b) =>
          b.apartmentId === aptId &&
          (b.status === 'escrow_paid' || b.status === 'completed')
      );
      if (hasPaidBooking) return true;
      const hasPaidRequest = myTenantRequests.some(
        (r) => r.apartmentId === aptId && r.status === 'approved'
      );
      return hasPaidRequest;
    },
    [isAdmin, effectiveUser?.uid, myTenantBookings, myTenantRequests]
  );

  const handleOpenListingWizard = useCallback(() => {
    if (!effectiveUser) {
      showToast(
        t(
          'يرجى تسجيل الدخول أو إنشاء حساب على المنصة أولاً لعرض وحدة للإيجار.',
          'Please sign in or create an account first to list a unit.'
        )
      );
      setIsAuthModalOpen(true);
      return;
    }
    if (isAdmin) {
      showToast(
        t(
          'الحساب الرسمي لإدارة المنصة مخصص للإدارة والمراجعة فقط؛ نشر الوحدات متاح لحسابات الملاك العادية الموثقة.',
          'The Platform Admin account is reserved for platform management; listings are published by regular verified landlord accounts.'
        )
      );
      return;
    }
    setActiveTab('list_unit');
  }, [effectiveUser, isAdmin, showToast, t]);

  const handleStartBooking = useCallback(
    (apt: ApartmentRecord) => {
      if (!effectiveUser) {
        showToast(
          t(
            'يرجى تسجيل الدخول أو إنشاء حساب على المنصة أولاً لحجز الوحدة.',
            'Please sign in or create an account first to book this unit.'
          )
        );
        setIsAuthModalOpen(true);
        return;
      }
      setActiveCheckoutRequest(null);
      setCheckoutApartment(apt);
    },
    [effectiveUser, showToast, t]
  );

  return (
    <FirestoreErrorBoundary>
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="min-h-screen flex flex-col bg-slate-50 text-slate-900 pb-16 md:pb-0"
      >
          {/* Sticky Top Navigation Bar (Strict 3-Zone Architectural Budget) */}
          <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
            <div className="max-w-[1440px] mx-auto px-2.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
              {/* Zone 1: Brand Identity */}
              <button
                type="button"
                onClick={() => setActiveTab('explore')}
                className="focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg shrink-0 whitespace-nowrap"
              >
                <EjarLogo size="md" />
              </button>

              {/* Zone 2: Clean Typographic Primary Navigation Links */}
              <nav
                aria-label={t('التنقل الرئيسي', 'Main Navigation')}
                className="hidden md:flex items-center gap-6"
              >
                <button
                  type="button"
                  onClick={() => setActiveTab('explore')}
                  className={`py-5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'explore'
                      ? 'border-blue-700 text-blue-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('خريطة الوحدات', 'Explore Map')}
                </button>

                {!isAdmin && (
                  <button
                    type="button"
                    onClick={handleOpenListingWizard}
                    className={`py-5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'list_unit'
                        ? 'border-blue-700 text-blue-700'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('اعرض وحدتك', 'List Your Unit')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('my_contracts')}
                  className={`py-5 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                    activeTab === 'my_contracts'
                      ? 'border-blue-700 text-blue-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{t('عقودي والمفضلة', 'My Contracts')}</span>
                  {unreadNotificationsCount > 0 && (
                    <span className="font-mono tabular-nums text-xs font-bold text-blue-700">
                      ({formatNumber(unreadNotificationsCount)})
                    </span>
                  )}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className={`py-5 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'admin'
                        ? 'border-blue-700 text-blue-700'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0 text-blue-700" />
                    <span>{t('لوحة الأدمن', 'Admin Console')}</span>
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 text-blue-800">
                      {t('المالك', 'Owner')}
                    </span>
                  </button>
                )}
              </nav>

              {/* Zone 3: Language Switcher & Unified Personal Account Hub */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleLang}
                  title={t('Switch interface to English', 'التبديل إلى اللغة العربية')}
                  aria-label={t('Switch to English', 'التبديل إلى العربية')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Globe className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
                </button>

                {/* In-App Notifications Inbox Bell Button */}
                <button
                  type="button"
                  onClick={() => setIsNotificationsModalOpen(true)}
                  title={t('صندوق إشعارات المنصة', 'Platform Notifications Inbox')}
                  aria-label={t('صندوق الإشعارات', 'Notifications Inbox')}
                  className="relative p-2 text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 rounded-xl transition-all shadow-xs shrink-0"
                >
                  <Bell className="w-4 h-4 text-slate-700" />
                  {unreadNotificationsCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white font-mono text-[10px] font-bold rounded-full h-4 min-w-4 px-1 flex items-center justify-center border-2 border-white shadow-xs animate-pulse">
                      {unreadNotificationsCount > 9 ? '+9' : unreadNotificationsCount}
                    </span>
                  )}
                </button>

                {/* Unified Profile Hub Button (Contains Wallet, KYC, Photo & Account Completion) */}
                {currentUser || userAccountData ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileModalTab('profile');
                        setIsProfileModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2.5 p-1.5 pe-3 text-xs font-semibold text-slate-800 bg-white hover:bg-blue-50/70 border border-slate-200 hover:border-blue-300 rounded-xl transition-all shadow-xs group"
                      title={t('فتح لوحة الحساب الشخصي، المحفظة والتوثيق', 'Open Account Hub, Wallet & Verification')}
                    >
                      <div className="w-8 h-8 rounded-lg overflow-hidden bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center font-bold text-xs relative shadow-xs shrink-0">
                        {userAccountData?.photoUrl || currentUser?.photoURL ? (
                          <img
                            src={userAccountData?.photoUrl || currentUser?.photoURL || ''}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{(userAccountData?.displayName || currentUser?.displayName || 'م')[0]}</span>
                        )}
                        {isBlueVerified ? (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-blue-600 rounded-full border-2 border-white shadow-xs" />
                        ) : profileCompletionPct === 100 ? (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-blue-500 rounded-full border-2 border-white" />
                        ) : null}
                      </div>
                      <div className="flex flex-col text-start min-w-0">
                        <span className="font-bold text-slate-900 group-hover:text-blue-700 transition-colors whitespace-normal leading-tight">
                          {userAccountData?.displayName || currentUser?.displayName || currentUser?.email?.split('@')[0]}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {isBlueVerified ? (
                            <span title={t('حساب موثق بالعلامة الزرقاء', 'Blue Verified')}>
                              <BadgeCheck className="w-4 h-4 fill-blue-500 text-white drop-shadow-sm" />
                            </span>
                          ) : (
                            <span
                              className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md ${
                                profileCompletionPct === 100
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : profileCompletionPct >= 50
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {profileCompletionPct === 100
                                ? t('قيد المراجعة', 'Pending Review')
                                : `${profileCompletionPct}% ${t('مكتمل', 'done')}`}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleSignOut}
                      title={t('تسجيل الخروج', 'Sign Out')}
                      className="p-2 text-slate-500 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg transition-colors shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-blue-700 to-indigo-700 hover:from-blue-800 hover:to-indigo-800 rounded-xl transition-all shadow-xs whitespace-nowrap shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{t('تسجيل الدخول / حساب جديد', 'Sign In / Register')}</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          {supabaseNotice && (
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
              <div
                role="status"
                className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-950 text-xs sm:text-sm"
              >
                {supabaseNotice}
              </div>
            </div>
          )}

          {/* Non-blocking Live Toast Notification Banner */}
          {toastBanner && (
            <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%]">
              <div className="bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg border border-slate-700 flex items-center justify-between gap-3">
                <span>{toastBanner}</span>
                <button
                  type="button"
                  onClick={() => setToastBanner(null)}
                  className="text-slate-400 hover:text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {t('إغلاق', 'Dismiss')}
                </button>
              </div>
            </div>
          )}

          {/* Main Application Workspace */}
          <main className="flex-1">
            {(cloudDiag.status === 'token_service_disabled' ||
              cloudDiag.status === 'offline_retrying') &&
              !diagDismissed && (
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
                  <div
                    role="status"
                    className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-950 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                      <div className="space-y-1 text-xs sm:text-sm">
                        <p className="font-semibold text-amber-950">
                          {cloudDiag.status === 'token_service_disabled'
                            ? t(
                                'تصفح الخريطة والوحدات يعمل بكامل كفاءته — خدمة رموز المصادقة السحابية قيد التفعيل',
                                'Map & unit browsing are fully active — Cloud Token Service API is disabled or propagating'
                              )
                            : t(
                                'الاتصال السحابي في وضع التصفح المرن — جاري انتظار استقرار الشبكة',
                                'Cloud sync is operating in resilient mode — waiting for network stability'
                              )}
                        </p>
                        <p className="text-xs text-amber-800 leading-relaxed">
                          {cloudDiag.status === 'token_service_disabled' ? (
                            <>
                              {t(
                                'لاستكمال تسجيل الدخول وإدارة العقود في المشروع رقم ',
                                'To enable sign-in and contracts on Google Cloud project '
                              )}
                              <span className="font-mono tabular-nums font-semibold">
                                {FIREBASE_PROJECT_NUMBER}
                              </span>
                              {t(
                                '، تأكد من تفعيل خدمة Token Service API (securetoken.googleapis.com) ثم اضغط «إعادة فحص الاتصال» بعد بضع دقائق من الانتشار.',
                                ', ensure Token Service API (securetoken.googleapis.com) is enabled, then click Retry Connection once propagated.'
                              )}
                            </>
                          ) : (
                            t(
                              'يمكنك الاستمرار في استكشاف جميع المحافظات والفلاتر والجولات الافتراضية دون انقطاع، ثم إعادة فحص الاتصال في أي وقت.',
                              'You can continue exploring all governorates, filters, and 360° virtual tours uninterrupted, and retry connection anytime.'
                            )
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {cloudDiag.status === 'token_service_disabled' && (
                        <button
                          type="button"
                          onClick={() => void handleCopyActivationUrl()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-900 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          {copiedConsoleUrl ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          )}
                          <span>
                            {copiedConsoleUrl
                              ? t('تم نسخ رابط التفعيل', 'Activation URL Copied')
                              : t('نسخ رابط التفعيل السحابي', 'Copy Cloud API URL')}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={retryingConnection}
                        onClick={() => void handleRetryCloudConnection()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 shrink-0 ${
                            retryingConnection ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {retryingConnection
                            ? t('جاري الفحص...', 'Checking...')
                            : t('إعادة فحص الاتصال', 'Retry Connection')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDiagDismissed(true)}
                        className="px-3 py-2 text-xs font-semibold text-amber-800 hover:text-amber-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {t('إخفاء', 'Dismiss')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            {/* Live Account Restriction Banner (When Admin Bans Current User) */}
            {activeUserBanRecord && !isAdmin && (
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-950 flex items-start gap-3"
                >
                  <Ban className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs sm:text-sm">
                    <p className="font-bold text-rose-950">
                      {t(
                        'تم تقييد صلاحيات هذا الحساب بقرار من إدارة الموقع',
                        'This account has been restricted by the Site Owner'
                      )}
                    </p>
                    <p className="text-xs text-rose-800 leading-relaxed">
                      {t('السبب المسجل:', 'Reason:')} {activeUserBanRecord.reason} —{' '}
                      {t(
                        'تم إيقاف نشر الإعلانات الجديدة وإرسال طلبات الحجز وإخفاء الإعلانات المرتبطة بالحساب.',
                        'Publishing new listings and submitting booking requests are disabled.'
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Live Owner Policy Violation Warning Banner */}
            {effectiveUser &&
              !isAdmin &&
              ownerWarnings
                .filter((w) => w.ownerId === effectiveUser.uid)
                .slice(0, 2)
                .map((w) => (
                  <div key={w.id} className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
                    <div
                      role="alert"
                      className="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 text-amber-950 flex items-start justify-between gap-3 shadow-xs"
                    >
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div className="space-y-1 text-xs sm:text-sm">
                          <p className="font-bold text-amber-950">
                            {t(
                              `⚠️ تنبيه بالحظر لمخالفة الشروط الصارمة على وحدتك: «${w.apartmentTitle}»`,
                              `⚠️ Ban Warning for Terms Violation on "${w.apartmentTitle}"`
                            )}
                          </p>
                          <p className="text-xs text-amber-900 leading-relaxed">{w.reason}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = ownerWarnings.filter((item) => item.id !== w.id);
                          setOwnerWarnings(next);
                          try {
                            localStorage.setItem('ejar_owner_warnings', JSON.stringify(next));
                          } catch {}
                        }}
                        className="text-xs font-bold text-amber-800 hover:text-amber-950 px-2 py-1 rounded-lg shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}

            {/* Live Site-Owner Broadcast, Promo Discount & Master Switch Banner */}
            {activeTab !== 'admin' &&
              (platformSettings.announcementText.trim() !== '' ||
                platformSettings.tenantDiscountPct > 0 ||
                !platformSettings.allowNewListings ||
                !platformSettings.allowNewBookings) && (
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
                  <div className="bg-blue-50/90 border border-blue-200 rounded-xl px-4 py-3 text-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
                      <Megaphone className="w-4 h-4 text-blue-700 shrink-0 mt-0.5 sm:mt-0" />
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {platformSettings.announcementText.trim() !== '' && (
                          <span className="font-semibold text-slate-900">
                            {platformSettings.announcementText.trim()}
                          </span>
                        )}
                        {platformSettings.announcementText.trim() !== '' &&
                          platformSettings.tenantDiscountPct > 0 && (
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                          )}
                        {platformSettings.tenantDiscountPct > 0 && (
                          <span className="text-emerald-800 font-semibold">
                            {t('خصم مباشر للمستأجرين:', 'Live Tenant Discount:')}{' '}
                            <span className="font-mono tabular-nums font-bold">
                              {formatNumber(platformSettings.tenantDiscountPct)}%
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    {(!platformSettings.allowNewListings || !platformSettings.allowNewBookings) && (
                      <div className="text-xs font-medium text-amber-900 shrink-0">
                        {!platformSettings.allowNewListings && !platformSettings.allowNewBookings
                          ? t(
                              'الإعلانات والحجوزات الجديدة متوقفة مؤقتاً للصيانة الإدارية',
                              'New listings & bookings are temporarily paused by Admin'
                            )
                          : !platformSettings.allowNewListings
                            ? t(
                                'استقبال الإعلانات الجديدة متوقف مؤقتاً',
                                'New listings temporarily paused'
                              )
                            : t(
                                'طلبات الحجز الجديدة متوقفة مؤقتاً',
                                'New bookings temporarily paused'
                              )}
                      </div>
                    )}
                  </div>
                </div>
              )}

            {activeTab === 'explore' && (
              <EgyptMapExplorer
                apartments={mergedExploreApartments}
                reviews={mergedReviews}
                completedDemandSignals={completedDemandSignals}
                commissionRatePct={commissionRatePct}
                platformSettings={platformSettings}
                favoriteApartmentIds={favoriteApartmentIds}
                priceAlertApartmentIds={priceAlertApartmentIds}
                togglingFavoriteId={togglingFavoriteId}
                lastRefreshedAtMs={lastRefreshedAtMs}
                onRefreshData={handleRefreshExploreData}
                onToggleFavorite={handleToggleFavorite}
                onTogglePriceAlert={handleTogglePriceAlert}
                onSelectApartment={(apt) => setSelectedApartment(apt)}
                onRentApartment={handleStartBooking}
                onOpenListingWizard={handleOpenListingWizard}
              />
            )}

            <Suspense
              fallback={
                <div className="max-w-md mx-auto my-12 p-6 text-center text-xs font-semibold text-slate-500">
                  {t('جاري تحميل القسم...', 'Loading section...')}
                </div>
              }
            >

            {activeTab === 'list_unit' && (
              <ListApartmentWizard
                currentUser={effectiveUser}
                commissionRatePct={commissionRatePct}
                platformSettings={platformSettings}
                banRecord={activeUserBanRecord}
                landlordVerification={myLandlordVerification}
                onOpenLandlordKyc={() => setIsLandlordKycModalOpen(true)}
                onRequestSignIn={handleSignIn}
                onSuccess={(createdApt) => {
                  if (createdApt) {
                    setVerifiedDbApartments((prev) => [
                      createdApt,
                      ...prev.filter((item) => item.id !== createdApt.id),
                    ]);
                    if (effectiveUser) {
                      void pushInAppNotification({
                        recipientId: effectiveUser.uid,
                        statusType: 'listing_published',
                        relatedEntityType: 'apartment',
                        apartmentId: createdApt.id,
                        apartmentTitle: createdApt.title,
                        governorate: createdApt.governorate,
                        title: 'تم نشر وحدتك بنجاح على الخريطة ✓',
                        message: `تم توثيق ونشر وحدتك «${createdApt.title}» في محافظة ${createdApt.governorate}؛ أصبحت معروضة للزوار وبانتظار طلبات الحجز.`,
                      });
                    }
                  }
                  void fetchSupabaseApartments().then(setVerifiedDbApartments).catch(() => undefined);
                  setActiveTab('my_contracts');
                  showToast(
                    t(
                      'تم نشر الوحدة في خريطة إيجار بنجاح ✓',
                      'Unit published successfully ✓'
                    )
                  );
                }}
              />
            )}

            {activeTab === 'my_contracts' && (
              <MyContractsView
                currentUser={effectiveUser}
                commissionRatePct={commissionRatePct}
                platformSettings={platformSettings}
                myNotifications={myNotifications}
                myTenantRequests={myTenantRequests}
                myLandlordRequests={myLandlordRequests}
                myTenantVerification={myTenantVerification}
                myApartments={myDbApartments}
                myTenantBookings={myTenantBookings}
                myLandlordBookings={myLandlordBookings}
                myFavorites={myFavorites}
                myChatThreads={myChatThreads}
                priceAlertApartmentIds={priceAlertApartmentIds}
                availableApartments={mergedExploreApartments}
                allReviews={mergedReviews}
                togglingFavoriteId={togglingFavoriteId}
                onRequestSignIn={handleSignIn}
                onOpenListingWizard={handleOpenListingWizard}
                onExploreMap={() => setActiveTab('explore')}
                onOpenReviewModal={(booking) => setReviewModalBooking(booking)}
                onRemoveFavorite={handleRemoveFavoriteById}
                onTogglePriceAlert={handleTogglePriceAlert}
                onSelectApartment={(apt) => setSelectedApartment(apt)}
                onRentApartment={(apt, req) => {
                  if (!effectiveUser) {
                    handleStartBooking(apt);
                    return;
                  }
                  setActiveCheckoutRequest(req || null);
                  setCheckoutApartment(apt);
                }}
                onOpenChatForApartment={(apt) => {
                  if (!effectiveUser) {
                    handleStartBooking(apt);
                    return;
                  }
                  if (!hasPaidForApartmentChat(apt.id, apt.ownerId)) {
                    showToast(
                      t(
                        '🔒 الشات مع المالك مقفل! يجب إتمام الدفع عبر بوابة الدفع أو من رصيد محفظتك المشحون لفتح المحادثة.',
                        '🔒 Chat is locked! Complete payment via gateway or your wallet balance to unlock chat.'
                      )
                    );
                    handleStartBooking(apt);
                    return;
                  }
                  setChatModalTarget({ apartment: apt, thread: null });
                }}
                onOpenChatThread={(thread) => {
                  const matchedApt =
                    mergedExploreApartments.find((a) => a.id === thread.apartmentId) ||
                    SHOWCASE_APARTMENTS.find((a) => a.id === thread.apartmentId) ||
                    null;
                  if (!hasPaidForApartmentChat(thread.apartmentId, thread.landlordId, thread)) {
                    showToast(
                      t(
                        '🔒 الشات مع المالك مقفل! يجب إتمام الدفع عبر بوابة الدفع أو من رصيد محفظتك المشحون لفتح المحادثة.',
                        '🔒 Chat is locked! Complete payment via gateway or your wallet balance to unlock chat.'
                      )
                    );
                    if (matchedApt) handleStartBooking(matchedApt);
                    return;
                  }
                  setChatModalTarget({ apartment: matchedApt, thread });
                }}
                onApartmentAvailabilityChanged={(aptId, nextStatus) => {
                  setVerifiedDbApartments((prev) =>
                    prev.map((a) => (a.id === aptId ? { ...a, availabilityStatus: nextStatus } : a))
                  );
                  setMyDbApartments((prev) =>
                    prev.map((a) => (a.id === aptId ? { ...a, availabilityStatus: nextStatus } : a))
                  );
                  setRentedDeletedIds((prev) => {
                    const next = new Set(prev);
                    if (nextStatus === 'available') {
                      next.delete(aptId);
                    } else {
                      next.add(aptId);
                    }
                    return next;
                  });
                  showToast(
                    nextStatus === 'rented'
                      ? t('تم تأكيد تسليم الشقة وتحديث حالتها إلى مؤجرة ✓', 'Apartment handover confirmed — marked as rented ✓')
                      : nextStatus === 'available'
                        ? t('تمت إعادة عرض الوحدة للإيجار على الخريطة ✓', 'Apartment relisted as available on the map ✓')
                        : t('تم تحديث حالة الوحدة إلى محجوزة ✓', 'Apartment marked as reserved ✓')
                  );
                }}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <PlatformAdminConsole
                currentUser={effectiveUser}
                platformSettings={platformSettings}
                allApartments={combinedAdminApartments}
                allBookings={allAdminBookings}
                allRentalRequests={allAdminRentalRequests}
                allReviews={allAdminReviews.length > 0 ? allAdminReviews : mergedReviews}
                allTenantVerifications={allAdminTenantVerifications}
                allBannedUsers={combinedBannedUsers}
                allAdminActivityLogs={allAdminActivityLogs}
                allChatThreads={allAdminChatThreads}
                onRequestSignIn={handleSignIn}
                onSwitchAccount={handleSwitchAccount}
                onKycDecisionApplied={(targetUid, decision, note) => {
                  setVerifiedUserIds((prev) => {
                    const next = new Set(prev);
                    if (decision === 'verified') next.add(targetUid);
                    else next.delete(targetUid);
                    return next;
                  });
                  if (userAccountData && userAccountData.uid === targetUid) {
                    const nextUser: UserAccountData = {
                      ...userAccountData,
                      isLandlordVerified: decision === 'verified',
                      isTenantVerified: decision === 'verified',
                      kycStatus: decision,
                      kycReviewNote: note,
                    };
                    setUserAccountData(nextUser);
                    try {
                      localStorage.setItem('ejar_custom_user', JSON.stringify(nextUser));
                    } catch {}
                  }
                  setMyLandlordVerification((prev) =>
                    prev && prev.uid === targetUid
                      ? {
                          ...prev,
                          status: decision,
                          rejectionReason: decision === 'rejected' ? note : undefined,
                          verifiedAtMs: decision === 'verified' ? Date.now() : undefined,
                        }
                      : prev
                  );
                }}
              />
            )}

            {activeTab === 'kyc' && (
              <KycVerificationPage
                currentUserUid={currentUser?.uid || userAccountData?.uid || null}
                currentUserDisplayName={userAccountData?.displayName || currentUser?.displayName || null}
                existingData={myKycData}
                onComplete={async (data) => {
                  setMyKycData(data);
                  const activeUid = currentUser?.uid || userAccountData?.uid;
                  if (activeUid) {
                    try {
                      await updateSupabaseKycStatus(activeUid, {
                        nationalIdNumber: data.nationalId,
                        nationalIdFrontUrl: data.idFrontPhotoUrl || undefined,
                        nationalIdBackUrl: data.idBackPhotoUrl || undefined,
                        ownershipDocUrl: data.selfiePhotoUrl || undefined,
                        facialLivenessVerified: Boolean(data.selfiePhotoUrl),
                        facialMatchScore: data.facialMatchScore,
                      });
                    } catch (sbErr) {
                      console.error('[App] Failed to save KYC URLs to Supabase profiles:', sbErr);
                      throw sbErr;
                    }
                    try {
                      await setDoc(doc(db, 'tenantVerifications', activeUid), {
                        userId: activeUid,
                        tenantDisplayName: data.fullName || userAccountData?.displayName || 'مستأجر',
                        tenantCategory: 'family',
                        verificationStatus: 'pending_review',
                        reviewNote: 'طلب توثيق هوية عبر الكاميرا والبطاقة (في انتظار اعتماد العلامة الزرقاء)',
                        nationalId: data.nationalId,
                        phone: data.phone,
                        idFrontPhotoUrl: data.idFrontPhotoUrl,
                        idBackPhotoUrl: data.idBackPhotoUrl,
                        selfiePhotoUrl: data.selfiePhotoUrl,
                        facialMatchScore: data.facialMatchScore,
                        submittedAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                      }, { merge: true });
                    } catch (dbErr) {
                      console.warn('Could not save KYC to Firestore:', dbErr);
                    }
                  }
                  showToast(
                    t(
                      'تم إرسال طلب التوثيق بنجاح! في انتظار اعتماد الإدارة لمنحك العلامة الزرقاء.',
                      'Verification submitted! Awaiting admin review for the Blue Badge.'
                    )
                  );
                }}
                onBack={() => setActiveTab('explore')}
              />
            )}

            {selectedProfileUser && (
              <PublicProfilePage
                user={selectedProfileUser}
                reviews={mergedReviews}
                apartments={mergedExploreApartments}
                isBlueVerified={
                  selectedProfileUser.uid === (currentUser?.uid || userAccountData?.uid)
                    ? isBlueVerified
                    : verifiedUserIds.has(selectedProfileUser.uid)
                }
                onClose={() => setSelectedProfileUser(null)}
                onContactUser={() => {
                  if (!isBlueVerified) {
                    showToast(
                      t(
                        'عفواً، يجب توثيق هويتك بالعلامة الزرقاء أولاً للتواصل مع المستخدمين.',
                        'You must be verified with the Blue Badge to contact users.'
                      )
                    );
                    setSelectedProfileUser(null);
                    setProfileModalTab('kyc');
                    setIsProfileModalOpen(true);
                    return;
                  }
                  const userApt = mergedExploreApartments.find((a) => a.ownerId === selectedProfileUser.uid) || mergedExploreApartments[0];
                  setSelectedProfileUser(null);
                  if (!userApt) {
                    showToast(t('لا توجد وحدة مرتبطة بهذا الحساب حالياً للمراسلة.', 'No apartment available to open chat for this user yet.'));
                    return;
                  }
                  setChatModalTarget({ apartment: userApt, thread: null });
                }}
                onSelectApartment={(apt) => {
                  setSelectedProfileUser(null);
                  setSelectedApartment(apt);
                }}
              />
            )}
            </Suspense>
          </main>

          {/* Architectural Footer */}
          <footer className="bg-white border-t border-slate-200 py-6">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <EjarLogo size="xs" />
                <span aria-hidden="true">·</span>
                <span>
                  {t(
                    'منصة عقارية موثقة الملكية والهوية في جميع محافظات مصر الـ 27',
                    'Verified real-estate escrow platform across all 27 Egyptian governorates'
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setLegalModalOpen('terms')}
                    className="text-blue-700 hover:underline font-semibold"
                  >
                    {t('الشروط والأحكام', 'Terms & Conditions')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalModalOpen('privacy')}
                    className="text-blue-700 hover:underline font-semibold"
                  >
                    {t('سياسة الخصوصية', 'Privacy Policy')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalModalOpen('cancellation')}
                    className="text-blue-700 hover:underline font-semibold"
                  >
                    {t('سياسة الإلغاء والاسترداد', 'Cancellation Policy')}
                  </button>
                </div>
              </div>
              <div className="font-mono tabular-nums text-slate-500">
                {t(
                  `عمولة الوساطة حسب التصنيف: شقق ${formatNumber(platformSettings.familyApartmentCommissionPct)}% · منازل كاملة ${formatNumber(platformSettings.wholeHouseCommissionPct)}% · فندقي ${formatNumber(platformSettings.hotelRoomCommissionPct)}% · مصانع ${formatNumber(platformSettings.industrialFactoryCommissionPct)}% · طلاب ${formatNumber(platformSettings.studentHousingCommissionPct)}%`,
                  `Commission by sector: Flats ${formatNumber(platformSettings.familyApartmentCommissionPct)}% · Houses ${formatNumber(platformSettings.wholeHouseCommissionPct)}% · Hotel ${formatNumber(platformSettings.hotelRoomCommissionPct)}% · Factories ${formatNumber(platformSettings.industrialFactoryCommissionPct)}% · Student ${formatNumber(platformSettings.studentHousingCommissionPct)}%`
                )}
              </div>
            </div>
          </footer>

          <Suspense fallback={null}>
          <LegalPolicyModal
            policyType={legalModalOpen}
            onClose={() => setLegalModalOpen(null)}
            lang={lang}
          />

          {/* Mobile Sticky Bottom Tab Navigation */}
          <nav
            aria-label={t('تنقل الجوال', 'Mobile Navigation')}
            className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 grid grid-cols-4 h-16"
          >
            <button
              type="button"
              onClick={() => setActiveTab('explore')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                activeTab === 'explore' ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <MapIcon className="w-4 h-4" />
              <span>{t('الخريطة', 'Explore')}</span>
            </button>
            {!isAdmin && (
              <button
                type="button"
                onClick={handleOpenListingWizard}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                  activeTab === 'list_unit' ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>{t('اعرض وحدتك', 'List Unit')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('my_contracts')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                activeTab === 'my_contracts' ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span className="whitespace-nowrap">{t('عقودي', 'Contracts')}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsNotificationsModalOpen(true)}
              className="relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-700"
            >
              <div className="relative">
                <Bell className="w-4 h-4" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-2 bg-rose-600 text-white font-mono text-[9px] font-bold rounded-full h-3.5 min-w-3.5 px-0.5 flex items-center justify-center border border-white animate-pulse">
                    {unreadNotificationsCount > 9 ? '+9' : unreadNotificationsCount}
                  </span>
                )}
              </div>
              <span className="whitespace-nowrap">{t('الإشعارات', 'Alerts')}</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                  activeTab === 'admin' ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <Shield className="w-4 h-4" />
                <span>{t('لوحة الأدمن', 'Admin')}</span>
              </button>
            )}
          </nav>

          {/* Apartment Detail Modal (with 360° Tour & Price Alert Toggle) */}
          <ApartmentDetailModal
            apartment={selectedApartment}
            currentUserUid={currentUser?.uid || userAccountData?.uid || null}
            commissionRatePct={commissionRatePct}
            platformSettings={platformSettings}
            reviews={mergedReviews}
            myTenantBookings={myTenantBookings}
            tenantWallet={wallet}
            onOpenWallet={() => {
              setIsWalletModalOpen(true);
            }}
            isFavorite={
              selectedApartment ? favoriteApartmentIds.has(selectedApartment.id) : false
            }
            isPriceAlertEnabled={
              selectedApartment ? priceAlertApartmentIds.has(selectedApartment.id) : false
            }
            togglingFavorite={
              selectedApartment ? togglingFavoriteId === selectedApartment.id : false
            }
            onToggleFavorite={handleToggleFavorite}
            onTogglePriceAlert={handleTogglePriceAlert}
            onClose={() => setSelectedApartment(null)}
            onProceedToRent={(apt) => {
              setSelectedApartment(null);
              handleStartBooking(apt);
            }}
            onOpenChat={(apt) => {
              if (!effectiveUser) {
                setSelectedApartment(null);
                handleStartBooking(apt);
                return;
              }
              if (!hasPaidForApartmentChat(apt.id, apt.ownerId)) {
                showToast(
                  t(
                    '🔒 الشات مع المالك مقفل! يجب إتمام الدفع عبر بوابة الدفع أو من رصيد محفظتك المشحون لفتح المحادثة.',
                    '🔒 Chat is locked! Complete payment via gateway or your wallet balance to unlock chat.'
                  )
                );
                setSelectedApartment(null);
                handleStartBooking(apt);
                return;
              }
              setSelectedApartment(null);
              setChatModalTarget({ apartment: apt, thread: null });
            }}
            onOpenReviewForBooking={(booking) => {
              setSelectedApartment(null);
              setReviewModalBooking(booking);
            }}
            onViewLandlordProfile={(ownerUid, ownerDisplayName) => {
              setSelectedApartment(null);
              setSelectedProfileUser({
                uid: ownerUid,
                displayName: ownerDisplayName,
                role: 'landlord',
                isVerified: true,
              });
            }}
          />

          {/* Escrow Checkout & Multi-Currency Modal */}
          <EscrowCheckoutModal
            apartment={checkoutApartment}
            activeRentalRequest={activeCheckoutRequest}
            commissionRatePct={commissionRatePct}
            platformSettings={platformSettings}
            banRecord={activeUserBanRecord}
            currentUser={effectiveUser}
            tenantWallet={wallet}
            onDeductWallet={handleWalletDeduct}
            onOpenPolicy={(type) => setLegalModalOpen(type)}
            onRequestSignIn={async () => setIsAuthModalOpen(true)}
            onClose={() => {
              setCheckoutApartment(null);
              setActiveCheckoutRequest(null);
            }}
            onApartmentRentedAndDeleted={(aptId) => {
              setRentedDeletedIds((prev) => new Set(prev).add(aptId));
              setVerifiedDbApartments((prev) =>
                prev.map((a) => (a.id === aptId ? { ...a, availabilityStatus: 'reserved' } : a))
              );
              setMyDbApartments((prev) =>
                prev.map((a) => (a.id === aptId ? { ...a, availabilityStatus: 'reserved' } : a))
              );
            }}
            onBookingCompleted={(txStatus) => {
              if (effectiveUser && checkoutApartment) {
                const isConfirmed = !txStatus || txStatus === 'confirmed';
                void pushInAppNotification({
                  recipientId: effectiveUser.uid,
                  statusType: isConfirmed ? 'booking_confirmed' : 'payment_received',
                  relatedEntityType: isConfirmed ? 'booking' : 'rental_request',
                  apartmentId: checkoutApartment.id,
                  apartmentTitle: checkoutApartment.title,
                  governorate: checkoutApartment.governorate,
                  title: isConfirmed
                    ? 'تم تأكيد حجز الوحدة وسداد الضمان بنجاح ✓'
                    : txStatus === 'pending_verification'
                      ? 'تم تسجيل طلب التحويل وإرفاق الإثبات للمراجعة'
                      : 'تم إرسال طلب الحجز المبدئي للمالك',
                  message: isConfirmed
                    ? `تم سداد وتوثيق حجز «${checkoutApartment.title}» في حساب الضمان للمنصة؛ أصبح عقدك سارياً ومحفوظاً.`
                    : txStatus === 'pending_verification'
                      ? `تم حفظ إثبات التحويل لوحدة «${checkoutApartment.title}» في سجل المعاملات بانتظار المراجعة.`
                      : `تم تسجيل طلب الحجز المبدئي لوحدة «${checkoutApartment.title}» بانتظار موافقة المالك.`,
                });
              }
              setCheckoutApartment(null);
              setActiveCheckoutRequest(null);
              setActiveTab('my_contracts');
            }}
            onRentalRequestSubmitted={() => {
              if (effectiveUser && checkoutApartment) {
                void pushInAppNotification({
                  recipientId: effectiveUser.uid,
                  statusType: 'pending_approval',
                  relatedEntityType: 'rental_request',
                  apartmentId: checkoutApartment.id,
                  apartmentTitle: checkoutApartment.title,
                  governorate: checkoutApartment.governorate,
                  title: 'تم إرسال طلب الحجز إلى المالك',
                  message: `تم تقديم طلب استئجار «${checkoutApartment.title}» بنجاح وهو بانتظار مراجعة وقبول المالك لفتح بوابة السداد.`,
                });
              }
              setCheckoutApartment(null);
              setActiveCheckoutRequest(null);
              setActiveTab('my_contracts');
              showToast(
                t(
                  'تم تسجيل طلب الإيجار وتفعيل إشعارات الحالة في لوحة عقودي',
                  'Rental request created with live notifications in My Contracts'
                )
              );
            }}
          />

          {/* Privacy-Gated Tenant & Landlord Chat Modal */}
          <TenantLandlordChatModal
            isOpen={Boolean(chatModalTarget)}
            apartment={chatModalTarget?.apartment || null}
            initialThread={chatModalTarget?.thread || null}
            currentUser={effectiveUser}
            platformSettings={platformSettings}
            banRecord={activeUserBanRecord}
            tenantWallet={wallet}
            onOpenWallet={() => {
              setIsWalletModalOpen(true);
            }}
            onRequestSignIn={async () => setIsAuthModalOpen(true)}
            onClose={() => setChatModalTarget(null)}
            onProceedToFullEscrow={(apt) => {
              setChatModalTarget(null);
              setActiveCheckoutRequest(null);
              setCheckoutApartment(apt);
            }}
          />

          {/* Verified Tenant Post-Rental Review Modal */}
          <TenantReviewModal
            booking={reviewModalBooking}
            existingReview={existingReviewForModal}
            currentUser={effectiveUser}
            onClose={() => setReviewModalBooking(null)}
            onSubmitted={() => {
              setReviewModalBooking(null);
              showToast(
                t(
                  'شكراً لك — تم نشر تقييمك الموثق بنجاح',
                  'Thank you — your verified review has been published'
                )
              );
            }}
          />

          {/* 1. Auth Modal: Login & Registration with Role Selection (Landlord / Tenant) */}
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            onSuccess={(data) => {
              setUserAccountData(data);
              showToast(
                t(
                  `مرحباً بك يا ${data.displayName} — تم الدخول بنجاح كـ (${data.role === 'landlord' ? 'مالك عقار' : 'مستأجر'})`,
                  `Welcome ${data.displayName} — Signed in as (${data.role === 'landlord' ? 'Landlord' : 'Tenant'})`
                )
              );
            }}
            onGoogleSignIn={handleSignIn}
          />

          {/* 2. User Profile & Dashboard Modal */}
          <UserProfileModal
            isOpen={isProfileModalOpen}
            userData={
              userAccountData ||
              (currentUser
                ? {
                    uid: currentUser.uid,
                    displayName: currentUser.displayName || currentUser.email?.split('@')[0] || 'مستخدم إيجار',
                    email: currentUser.email || 'user@example.com',
                    phone: '01012345678',
                    role: myLandlordVerification?.status === 'verified' ? 'landlord' : 'tenant',
                    photoUrl: currentUser.photoURL || undefined,
                    isLandlordVerified: myLandlordVerification?.status === 'verified',
                    isTenantVerified: isBlueVerified,
                    createdAtMs: Date.now(),
                  }
                : null)
            }
            wallet={wallet}
            landlordVerification={myLandlordVerification}
            isBlueVerified={isBlueVerified}
            initialTab={profileModalTab}
            onClose={() => {
              setIsProfileModalOpen(false);
              setProfileModalTab('profile');
            }}
            onDepositWallet={handleWalletDeposit}
            onApproveDeposit={handleApproveDeposit}
            onSignOut={handleSignOut}
            onUpdateUserData={(updated) => {
              setUserAccountData(updated);
              try {
                localStorage.setItem('ejar_custom_user', JSON.stringify(updated));
              } catch {}
            }}
            onOpenFullKycPage={() => {
              setIsProfileModalOpen(false);
              setActiveTab('kyc');
            }}
            onOpenPublicProfile={() => {
              setIsProfileModalOpen(false);
              setSelectedProfileUser(
                userAccountData || {
                  uid: currentUser?.uid || 'me',
                  displayName: currentUser?.displayName || 'مستخدم مفتاح مصر',
                  email: currentUser?.email || '',
                  phone: '01012345678',
                  role: 'tenant',
                  isVerified: isBlueVerified,
                  createdAtMs: Date.now(),
                }
              );
            }}
          />

          {/* 3. Tenant Verification Modal (Fast & Smooth KYC) */}
          <TenantVerificationModal
            isOpen={isTenantVerificationModalOpen}
            currentUserUid={currentUser?.uid || userAccountData?.uid || null}
            currentUserDisplayName={userAccountData?.displayName || currentUser?.displayName || null}
            existingData={myTenantVerificationData}
            onClose={() => setIsTenantVerificationModalOpen(false)}
            onComplete={async (data) => {
              const activeUid = currentUser?.uid || userAccountData?.uid;
              if (activeUid) {
                try {
                  await updateSupabaseKycStatus(activeUid, {
                    isTenantVerified: true,
                    nationalIdNumber: data.nationalId,
                    nationalIdFrontUrl: data.idCardPhotoUrl || undefined,
                    ownershipDocUrl: data.selfiePhotoUrl || undefined,
                    facialLivenessVerified: Boolean(data.selfiePhotoUrl),
                    facialMatchScore: data.facialMatchScore,
                  });
                } catch (sbErr) {
                  console.error('[App] Failed to persist tenant KYC URLs to Supabase:', sbErr);
                  throw sbErr;
                }
              }
              setMyTenantVerificationData(data);
              if (userAccountData) {
                const nextUser = { ...userAccountData, isTenantVerified: true };
                setUserAccountData(nextUser);
              }
              showToast(t('تم توثيق حسابك كمستأجر بنجاح!', 'Tenant verified successfully!'));
            }}
          />

          {/* 4. Landlord Advanced KYC Modal (Biometric Facial Liveness & Deed) */}
          <LandlordKycModal
            isOpen={isLandlordKycModalOpen}
            currentUserUid={currentUser?.uid || userAccountData?.uid || null}
            currentUserDisplayName={userAccountData?.displayName || currentUser?.displayName || null}
            currentUserEmail={userAccountData?.email || currentUser?.email || null}
            existingVerification={myLandlordVerification}
            onClose={() => setIsLandlordKycModalOpen(false)}
            onCompleteVerification={handleCompleteLandlordKyc}
          />

          {/* 5. User Financial Wallet Modal (Balance, Escrow & Transaction History) */}
          <TenantWalletModal
            isOpen={isWalletModalOpen}
            wallet={wallet}
            currentUserUid={currentUser?.uid || userAccountData?.uid || null}
            currentUserDisplayName={userAccountData?.displayName || currentUser?.displayName || null}
            onClose={() => setIsWalletModalOpen(false)}
            onDeposit={handleWalletDeposit}
            onApproveDeposit={handleApproveDeposit}
          />

          {/* 5.1 Platform Notifications Inbox Modal */}
          <NotificationsInboxModal
            isOpen={isNotificationsModalOpen}
            onClose={() => setIsNotificationsModalOpen(false)}
            notifications={myNotifications}
            onMarkAsRead={handleMarkNotificationRead}
            onMarkAllAsRead={handleMarkAllNotificationsRead}
            onClearAll={handleClearAllNotifications}
            onOpenBookingTab={() => setActiveTab('my_contracts')}
            onOpenWalletModal={() => {
              setIsNotificationsModalOpen(false);
              setIsWalletModalOpen(true);
            }}
          />

          {/* 6. Password Recovery Modal (Triggered when returning from Gmail Reset Link) */}
          {isPasswordRecoveryOpen && (
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
              role="dialog"
              aria-modal="true"
            >
              <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-base font-bold text-slate-900">
                    {t('تعيين كلمة مرور جديدة', 'Set New Password')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsPasswordRecoveryOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                  >
                    ✕
                  </button>
                </div>

                {recoveryError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs font-semibold text-rose-700">
                    {recoveryError}
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setRecoveryError(null);
                    if (recoveryNewPassword.length < 6) {
                      setRecoveryError(t('كلمة المرور يجب أن تكون 6 أحرف على الأقل', 'Password must be at least 6 characters'));
                      return;
                    }
                    if (recoveryNewPassword !== recoveryConfirmPassword) {
                      setRecoveryError(t('كلمتا المرور غير متطابقتين', 'Passwords do not match'));
                      return;
                    }
                    setRecoverySaving(true);
                    try {
                      const { error } = await supabase.auth.updateUser({
                        password: recoveryNewPassword,
                      });
                      if (error) {
                        setRecoveryError(error.message);
                      } else {
                        setIsPasswordRecoveryOpen(false);
                        setRecoveryNewPassword('');
                        setRecoveryConfirmPassword('');
                        showToast(t('تم تغيير كلمة المرور بنجاح ✓ يمكنك الآن استخدامها في تسجيل الدخول', 'Password updated successfully!'));
                      }
                    } catch {
                      setRecoveryError(t('تعذر تحديث كلمة المرور، حاول مرة أخرى', 'Could not update password'));
                    } finally {
                      setRecoverySaving(false);
                    }
                  }}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {t('كلمة المرور الجديدة', 'New Password')}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={recoveryNewPassword}
                      onChange={(e) => setRecoveryNewPassword(e.target.value)}
                      placeholder={t('6 أحرف على الأقل', 'At least 6 characters')}
                      className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {t('تأكيد كلمة المرور الجديدة', 'Confirm New Password')}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={recoveryConfirmPassword}
                      onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                      placeholder={t('أعد كتابة كلمة المرور الجديدة', 'Re-enter new password')}
                      className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={recoverySaving}
                    className="w-full h-11 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors"
                  >
                    {recoverySaving ? t('جاري الحفظ...', 'Saving...') : t('حفظ كلمة المرور الجديدة', 'Save New Password')}
                  </button>
                </form>
              </div>
            </div>
          )}
          {/* 7. New Google Account Registration Modal (When email has no saved profile yet) */}
          {pendingGoogleProfile && (
            <div
              className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
              role="dialog"
              aria-modal="true"
            >
              <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
                <div className="space-y-1 border-b border-slate-100 pb-3">
                  <div className="text-xs font-bold text-blue-700">
                    {t('حساب جديد — غير مسجل مسبقاً', 'New Account — Not Registered Yet')}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {t('استكمال بيانات التسجيل', 'Complete Your Registration')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {t(
                      `البريد (${pendingGoogleProfile.email}) غير مسجل مسبقاً. أدخل بياناتك لإنشاء حسابك وحفظها.`,
                      `Email (${pendingGoogleProfile.email}) is not registered yet. Enter your details to create your account.`
                    )}
                  </p>
                </div>

                {pendingProfileError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs font-semibold text-rose-700">
                    {pendingProfileError}
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPendingProfileError(null);
                    const cleanName = pendingName.trim();
                    const cleanPhone = pendingPhone
                      .trim()
                      .replace(/[\s\-\(\)\.]/g, '')
                      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
                    if (cleanName.length < 3) {
                      setPendingProfileError(t('يرجى إدخال الاسم بالكامل', 'Please enter your full name'));
                      return;
                    }
                    if (!/^01[0125][0-9]{8}$/.test(cleanPhone)) {
                      setPendingProfileError(t('يرجى إدخال رقم موبايل مصري صحيح مكون من 11 رقماً (يبدأ بـ 010/011/012/015)', 'Enter a valid 11-digit Egyptian phone number'));
                      return;
                    }
                    setPendingProfileSaving(true);
                    try {
                      const completed: UserAccountData = {
                        ...pendingGoogleProfile,
                        displayName: cleanName,
                        phone: cleanPhone,
                        role: pendingRole,
                      };
                      await upsertSupabaseProfile(completed);
                      setUserAccountData(completed);
                      try {
                        localStorage.setItem('ejar_custom_user', JSON.stringify(completed));
                      } catch {}
                      setPendingGoogleProfile(null);
                      showToast(t(`تم إنشاء حسابك وحفظ بياناتك بنجاح ✓ مرحباً ${cleanName}`, `Account created and saved ✓`));
                    } catch {
                      setPendingProfileError(t('تعذر حفظ البيانات حالياً، حاول مرة أخرى', 'Could not save profile'));
                    } finally {
                      setPendingProfileSaving(false);
                    }
                  }}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {t('نوع الحساب', 'Account Type')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingRole('tenant')}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-bold ${
                          pendingRole === 'tenant'
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {t('مستأجر', 'Tenant')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingRole('landlord')}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-bold ${
                          pendingRole === 'landlord'
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {t('مالك عقار', 'Landlord')}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {t('الاسم بالكامل', 'Full Name')}
                    </label>
                    <input
                      type="text"
                      required
                      value={pendingName}
                      onChange={(e) => setPendingName(e.target.value)}
                      placeholder={t('أدخل اسمك بالكامل', 'Enter your full name')}
                      className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {t('رقم الموبايل المصري (11 رقماً)', 'Egyptian Mobile (11 digits)')}
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={11}
                      dir="ltr"
                      value={pendingPhone}
                      onChange={(e) => setPendingPhone(e.target.value)}
                      placeholder="01012345678"
                      className="w-full h-11 px-3.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingGoogleProfile(null);
                        void handleSignOut();
                      }}
                      className="px-4 h-11 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
                    >
                      {t('إلغاء', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={pendingProfileSaving}
                      className="flex-1 h-11 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors"
                    >
                      {pendingProfileSaving
                        ? t('جاري الحفظ...', 'Saving...')
                        : t('حفظ البيانات وإنشاء الحساب', 'Save & Create Account')}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
            </Suspense>
        </div>
    </FirestoreErrorBoundary>
  );
}

export default App;
