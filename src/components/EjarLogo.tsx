import React from 'react';
import { useI18n } from '../lib/i18n';

export const BRAND_LOGO_SRC = '/ejar-logo.jpg';

interface EjarLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
  light?: boolean;
}

export const EjarLogo: React.FC<EjarLogoProps> = ({
  size = 'md',
  showWordmark = true,
  showSubtitle = false,
  subtitle,
  className = '',
  light = false,
}) => {
  const { t } = useI18n();

  const iconDimensions =
    size === 'xs'
      ? 'w-7 h-7'
      : size === 'sm'
      ? 'w-8 h-8'
      : size === 'lg'
      ? 'w-12 h-12'
      : size === 'xl'
      ? 'w-14 h-14'
      : 'w-8 h-8 sm:w-10 sm:h-10';

  const wordmarkSize =
    size === 'xs'
      ? 'text-sm'
      : size === 'sm'
      ? 'text-base sm:text-lg'
      : size === 'lg'
      ? 'text-2xl sm:text-3xl'
      : size === 'xl'
      ? 'text-3xl sm:text-4xl'
      : 'text-base sm:text-xl lg:text-2xl';

  return (
    <span className={`inline-flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 select-none ${className}`}>
      {/* Official Unified Ejar Egypt Emblem */}
      <img
        src={BRAND_LOGO_SRC}
        alt={t('إيجار مصر', 'Ejar Egypt')}
        className={`${iconDimensions} rounded-lg object-contain bg-white shrink-0 border border-slate-200/70 p-0.5 shadow-2xs transition-transform`}
      />

      {/* Unified Wordmark */}
      {showWordmark && (
        <div className="flex flex-col text-start leading-none whitespace-nowrap">
          <span
            className={`font-display ${wordmarkSize} font-black tracking-tight whitespace-nowrap ${
              light ? 'text-white' : 'text-slate-900'
            }`}
          >
            {t('إيجار مصر', 'Rent Egypt')}
          </span>
          {showSubtitle && (
            <span
              className={`text-[10px] font-mono tracking-widest font-bold uppercase mt-0.5 ${
                light ? 'text-blue-200' : 'text-blue-700'
              }`}
            >
              {subtitle || 'RENT EGYPT'}
            </span>
          )}
        </div>
      )}
    </span>
  );
};

export const BrandLogo = EjarLogo;
export default EjarLogo;
