import React, { useState } from 'react';
import {
  X,
  Wallet,
  ShieldCheck,
  Receipt,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
  Info,
  Lock,
  RefreshCw,
  FileCheck,
  Sparkles,
  Check,
  Eye,
} from 'lucide-react';
import {
  PaymentMethodType,
  TenantWalletRecord,
  WalletTransactionRecord,
  formatEgp,
} from '../lib/validation';
import { useI18n } from '../lib/i18n';

interface TenantWalletModalProps {
  isOpen: boolean;
  wallet: TenantWalletRecord;
  currentUserUid: string | null;
  currentUserDisplayName?: string | null;
  onClose: () => void;
  onDeposit?: (
    amountEgp: number,
    method: PaymentMethodType,
    reference: string,
    receiptScreenshotUrl?: string
  ) => Promise<void>;
  onApproveDeposit?: (txId: string) => Promise<void>;
}

export const TenantWalletModal: React.FC<TenantWalletModalProps> = ({
  isOpen,
  wallet,
  onClose,
  onApproveDeposit,
}) => {
  const { t, formatTimeAgo, paymentMethodLabel } = useI18n();

  const [previewLightboxUrl, setPreviewLightboxUrl] = useState<string | null>(null);
  const [approvingTxId, setApprovingTxId] = useState<string | null>(null);
  const [txFilter, setTxFilter] = useState<'all' | 'deposit' | 'deduction'>('all');

  if (!isOpen) return null;

  const filteredTransactions = wallet.transactions.filter((tx) => {
    if (txFilter === 'deposit') return tx.type === 'deposit' || tx.type === 'refund';
    if (txFilter === 'deduction') return tx.type === 'booking_deduction';
    return true;
  });

  const handleConfirmApproval = async (txId: string) => {
    if (!onApproveDeposit) return;
    setApprovingTxId(txId);
    try {
      await onApproveDeposit(txId);
    } finally {
      setApprovingTxId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-amber-300">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>{t('سجل المدفوعات والضمان للحجوزات', 'Bookings Escrow & Payment Ledger')}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {t('ضمان لكل وحدة 100%', 'Unit-Specific Escrow')}
                </span>
              </h2>
              <p className="text-xs text-blue-200/80">
                {t(
                  'يتم سداد جدية الحجز والضمان لكل شقة تختارها مباشرة عند الحجز ومراجعة العقد',
                  'Booking escrow is paid directly per chosen apartment upon reviewing contract terms'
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

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto no-scrollbar">
          {/* Card Presentation */}
          <div className="relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-950 text-white shadow-xl border border-slate-800">
            <div className="absolute top-0 right-0 -mt-8 -mr-8 w-44 h-44 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute bottom-0 left-0 -mb-8 -ml-8 w-44 h-44 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="relative flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <div className="w-8 h-6 rounded bg-amber-400/80 flex items-center justify-center">
                  <div className="w-4 h-3 border border-amber-900 rounded-sm" />
                </div>
                <span className="text-xs font-mono tracking-widest text-slate-300 uppercase">
                  MEFTAH MISR WALLET
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-amber-300 bg-amber-400/10 px-2.5 py-1 rounded-full border border-amber-400/20">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('رصيد جدية الحجز التفاعلي', 'Interactive Booking Deposit')}</span>
              </div>
            </div>

            <div className="relative space-y-1 mb-6">
              <span className="text-xs font-medium text-slate-400">
                {t('الرصيد المتاح في المحفظة', 'Available Wallet Balance')}
              </span>
              <div className="text-3xl sm:text-4xl font-extrabold font-mono text-white tracking-tight flex items-baseline gap-2">
                <span>{formatEgp(wallet.balanceEgp)}</span>
                <span className="text-xs font-normal text-slate-400">
                  {t('ج.م صالح لجميع الشقق', 'EGP for all listings')}
                </span>
              </div>
            </div>

            <div className="relative pt-4 border-t border-slate-800 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                <span className="text-slate-400 block text-[10px] mb-0.5">
                  {t('الرصيد المتاح', 'Available Balance')}
                </span>
                <span className="font-mono text-emerald-400 font-bold text-sm">
                  {formatEgp(wallet.balanceEgp)}
                </span>
              </div>

              <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                <span className="text-slate-400 block text-[10px] mb-0.5">
                  {t('الرصيد المعلق (الضمان)', 'Pending / In Escrow')}
                </span>
                <span className="font-mono text-amber-300 font-bold text-sm">
                  {formatEgp(wallet.lockedEscrowEgp)}
                </span>
              </div>

              <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                <span className="text-slate-400 block text-[10px] mb-0.5">
                  {t('المدفوع / المسحوب', 'Spent / Withdrawn')}
                </span>
                <span className="font-mono text-slate-300 font-bold text-sm">
                  {formatEgp(
                    wallet.transactions
                      .filter((t) => t.type === 'booking_deduction')
                      .reduce((acc, curr) => acc + curr.amountEgp, 0)
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Unit-Specific Escrow Informational Notice */}
          <div className="flex items-start gap-3 p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-950 text-xs">
            <Info className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold block">
                {t(
                  'الدفع يتم مباشرة لكل وحدة عقارية عند الحجز — بدون شحن مسبق للمحفظة',
                  'Pay Directly Per Apartment — No Pre-Loaded Wallet Needed'
                )}
              </span>
              <p className="text-blue-900/90 leading-relaxed">
                {t(
                  'اختر الشقة المناسبة، راجع شروط العقد والجزاءات، ثم ادفع جدية الحجز أو الضمان لتلك الوحدة مباشرة عبر بوابة الدفع الإلكتروني أو التحويل الموثق. جميع مدفوعاتك ومبالغ الضمان تظهر هنا لمتابعتها.',
                  'Pick an apartment, review its contract terms, and pay the unit-specific escrow directly via card, mobile wallet, or verified transfer. All escrow statuses are tracked here.'
                )}
              </p>
            </div>
          </div>

          {/* Transactions Log & Filters */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                <span>{t('سجل المعاملات التفصيلي وتأكيد الإيصالات', 'Transaction History & Receipt Confirmations')}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {filteredTransactions.length} {t('معاملة', 'txs')}
                </span>
              </h4>

              {/* Transaction Filters */}
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setTxFilter('all')}
                  className={`px-2.5 py-1 rounded-md transition-all ${
                    txFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('الكل', 'All')}
                </button>
                <button
                  type="button"
                  onClick={() => setTxFilter('deposit')}
                  className={`px-2.5 py-1 rounded-md transition-all ${
                    txFilter === 'deposit' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('إيداعات (+)', 'Deposits')}
                </button>
                <button
                  type="button"
                  onClick={() => setTxFilter('deduction')}
                  className={`px-2.5 py-1 rounded-md transition-all ${
                    txFilter === 'deduction' ? 'bg-white text-rose-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('حجوزات (-)', 'Bookings')}
                </button>
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 text-center text-xs text-slate-500">
                {t(
                  'لا توجد حركات رصيد مطابقة لهذا الفلتر.',
                  'No transactions found matching this filter.'
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-56 overflow-y-auto no-scrollbar pr-1">
                {filteredTransactions.map((tx) => {
                  const isPositive = tx.type === 'deposit' || tx.type === 'refund';
                  const isPending = tx.status === 'pending_confirmation';
                  const isConfirmed = tx.status === 'confirmed';

                  return (
                    <div
                      key={tx.id}
                      className={`p-3.5 rounded-2xl border transition-all text-xs space-y-2 ${
                        isPending
                          ? 'bg-amber-50/60 border-amber-200'
                          : 'bg-slate-50 border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isPending
                                ? 'bg-amber-100 text-amber-700'
                                : isPositive
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {isPending ? (
                              <Clock className="w-4 h-4 animate-pulse" />
                            ) : isPositive ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <span>{tx.description}</span>
                              {isPending && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-200/80 text-amber-900 text-[10px] font-bold">
                                  {t('⏳ بانتظار تأكيد الإيصال', 'Pending Receipt Review')}
                                </span>
                              )}
                              {isConfirmed && tx.receiptScreenshotUrl && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center gap-0.5">
                                  <Check className="w-3 h-3" />
                                  <span>{t('مؤكد ومضاف للرصيد', 'Confirmed & Credited')}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {formatTimeAgo(tx.createdAtMs)} {tx.referenceNumber && `· Ref: ${tx.referenceNumber}`}
                            </div>
                          </div>
                        </div>

                        <div className="text-end font-mono font-bold">
                          <span className={isPending ? 'text-amber-800' : isPositive ? 'text-emerald-700' : 'text-slate-900'}>
                            {isPositive ? '+' : '-'}{formatEgp(tx.amountEgp)}
                          </span>
                        </div>
                      </div>

                      {/* Receipt Screenshot Actions & Immediate Approval Confirmation Button */}
                      {(tx.receiptScreenshotUrl || isPending) && (
                        <div className="pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2">
                          {tx.receiptScreenshotUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewLightboxUrl(tx.receiptScreenshotUrl!)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{t('معاينة صورة الإيصال المرفق', 'View Uploaded Receipt')}</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">{t('إيداع مباشر', 'Direct deposit')}</span>
                          )}

                          {isPending && onApproveDeposit && (
                            <button
                              type="button"
                              disabled={approvingTxId === tx.id}
                              onClick={() => handleConfirmApproval(tx.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-1 rounded-lg transition-colors shadow-2xs"
                              title="تأكيد وصول المبلغ واعتماد الإيداع فوراً ليسمع في رصيد المحفظة"
                            >
                              {approvingTxId === tx.id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FileCheck className="w-3.5 h-3.5" />
                              )}
                              <span>{t('تأكيد الإيصال وإيداع المبلغ بالرصيد الآن', 'Confirm & Credit to Wallet Now')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Full Image Lightbox Modal for Receipt Preview */}
        {previewLightboxUrl && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="relative max-w-lg w-full bg-white rounded-3xl overflow-hidden shadow-2xl border border-slate-700">
              <div className="flex items-center justify-between p-4 bg-slate-900 text-white">
                <span className="font-bold text-sm flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-emerald-400" />
                  <span>{t('معاينة إيصال التحويل المعتمد', 'Transfer Receipt Preview')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewLightboxUrl(null)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[70vh] overflow-auto">
                <img
                  src={previewLightboxUrl}
                  alt="Full Receipt"
                  className="max-h-[60vh] max-w-full object-contain rounded-xl shadow-lg border border-slate-300"
                />
              </div>
              <div className="p-3 bg-white text-center border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewLightboxUrl(null)}
                  className="px-6 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
                >
                  {t('إغلاق المعاينة', 'Close Preview')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
