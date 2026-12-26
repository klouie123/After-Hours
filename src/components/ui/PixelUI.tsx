import type { ReactNode } from 'react';
import { Compass, Flame, Shield } from 'lucide-react';
import type { Faction } from '../../../shared/types.ts';

export type PixelPanelTone = 'slate' | 'surface' | 'deep' | 'brass' | 'crimson' | 'info';

const PANEL_TONE_CLASS: Record<PixelPanelTone, string> = {
  slate: 'mp-panel',
  surface: 'mp-panel-surface',
  deep: 'mp-panel-deep',
  brass: 'mp-panel-brass',
  crimson: 'mp-panel-crimson',
  info: 'mp-panel-info',
};

export function PixelPanel({
  tone = 'slate',
  className = '',
  children,
}: {
  tone?: PixelPanelTone;
  className?: string;
  children: ReactNode;
}) {
  return <div className={`${PANEL_TONE_CLASS[tone]} ${className}`}>{children}</div>;
}

export function PixelSectionHeader({
  kicker,
  title,
  icon,
  rightSlot,
  className = '',
}: {
  kicker?: string;
  title: string;
  icon?: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
      <div className="space-y-1 min-w-0">
        {kicker && (
          <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273] flex items-center gap-1.5">
            {icon}
            <span>{kicker}</span>
          </p>
        )}
        <h2 className="font-display text-2xl sm:text-3xl text-[#F4ECDA] leading-tight">
          {title}
        </h2>
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );
}

export type PixelButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type PixelButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_VARIANT_CLASS: Record<PixelButtonVariant, string> = {
  primary:
    'mp-btn-bevel border-2 border-[#D7B273] bg-[#B58A4A] text-[#101217] font-semibold hover:bg-[#D7B273] disabled:opacity-45 disabled:cursor-not-allowed',
  secondary:
    'mp-btn-bevel border-2 border-[#555666] bg-[#34343D] text-[#E8D9B7] font-medium hover:border-[#B58A4A] hover:text-[#F4ECDA] disabled:opacity-45 disabled:cursor-not-allowed',
  danger:
    'mp-btn-bevel border-2 border-[#B0464E] bg-[#8F353B] text-[#F4ECDA] font-semibold hover:bg-[#A63F46] disabled:opacity-45 disabled:cursor-not-allowed',
  ghost:
    'border-2 border-transparent rounded-[2px] text-[#A9A9B1] hover:text-[#F4ECDA] hover:bg-[#34343D]/70 hover:border-[#464652] disabled:opacity-45 disabled:cursor-not-allowed transition-colors',
};

const BUTTON_SIZE_CLASS: Record<PixelButtonSize, string> = {
  sm: 'min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs',
  md: 'min-h-[44px] px-4 py-2 text-xs sm:text-sm',
  lg: 'min-h-[48px] px-6 py-3 text-sm',
};

export function PixelButton({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: PixelButtonVariant;
  size?: PixelButtonSize;
  fullWidth?: boolean;
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 ${BUTTON_VARIANT_CLASS[variant]} ${BUTTON_SIZE_CLASS[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export type StatusTagTone = 'neutral' | 'brass' | 'crimson' | 'success' | 'info' | 'muted';

const TAG_TONE_CLASS: Record<StatusTagTone, string> = {
  neutral: 'bg-[#34343D] border-[#555666] text-[#E8D9B7]',
  brass: 'bg-[#3A3022] border-[#B58A4A] text-[#E8D9B7]',
  crimson: 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]',
  success: 'bg-[#213329] border-[#5F9E78] text-[#8ED0A6]',
  info: 'bg-[#222D3B] border-[#5E86B0] text-[#95BCE5]',
  muted: 'bg-[#202229] border-[#3F404B] text-[#A9A9B1]',
};

export function StatusTag({
  tone = 'neutral',
  icon,
  className = '',
  children,
}: {
  tone?: StatusTagTone;
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 border rounded-[2px] font-mono text-[11px] font-medium leading-tight whitespace-nowrap ${TAG_TONE_CLASS[tone]} ${className}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
}

export function FactionBadge({
  faction,
  className = '',
  fullLabel = false,
}: {
  faction: Faction;
  className?: string;
  fullLabel?: boolean;
}) {
  if (faction === 'imposter') {
    return (
      <StatusTag tone="crimson" icon={<Flame className="w-3 h-3 shrink-0" aria-hidden="true" />} className={className}>
        {fullLabel ? 'Imposter Faction' : 'Imposter'}
      </StatusTag>
    );
  }
  if (faction === 'independent') {
    return (
      <StatusTag tone="brass" icon={<Compass className="w-3 h-3 shrink-0" aria-hidden="true" />} className={className}>
        {fullLabel ? 'Independent' : 'Independent'}
      </StatusTag>
    );
  }
  return (
    <StatusTag tone="info" icon={<Shield className="w-3 h-3 shrink-0" aria-hidden="true" />} className={className}>
      {fullLabel ? 'Crew Faction' : 'Crew'}
    </StatusTag>
  );
}

export function TerminalReadout({
  label,
  value,
  tone = 'neutral',
  className = '',
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'brass' | 'crimson' | 'success';
  className?: string;
}) {
  const valueColor =
    tone === 'brass'
      ? 'text-[#D7B273]'
      : tone === 'crimson'
      ? 'text-[#EE8C93]'
      : tone === 'success'
      ? 'text-[#8ED0A6]'
      : 'text-[#F4ECDA]';

  return (
    <div className={`px-3 py-2 bg-[#17191F] border border-[#464652] rounded-[2px] ${className}`}>
      <p className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1] leading-none">
        {label}
      </p>
      <p className={`font-mono text-sm font-semibold tabular-nums mt-1 ${valueColor}`}>
        {value}
      </p>
    </div>
  );
}

export function PixelNotice({
  tone = 'info',
  icon,
  className = '',
  children,
}: {
  tone?: 'error' | 'info' | 'brass' | 'success';
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const toneClass =
    tone === 'error'
      ? 'bg-[#362024] border-[#8F353B] text-[#F4ECDA]'
      : tone === 'brass'
      ? 'bg-[#2E271E] border-[#B58A4A] text-[#E8D9B7]'
      : tone === 'success'
      ? 'bg-[#1F2F26] border-[#5F9E78] text-[#E8D9B7]'
      : 'bg-[#212731] border-[#5E86B0] text-[#E8D9B7]';

  return (
    <div
      className={`border-2 rounded-[2px] px-4 py-3 text-xs leading-relaxed flex items-start gap-2.5 ${toneClass} ${className}`}
    >
      {icon && <span className="shrink-0 mt-0.5">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function PixelDivider({
  tone = 'subtle',
  className = '',
}: {
  tone?: 'subtle' | 'brass' | 'crimson';
  className?: string;
}) {
  const color =
    tone === 'brass'
      ? 'border-[#B58A4A]/45'
      : tone === 'crimson'
      ? 'border-[#8F353B]/55'
      : 'border-[#464652]';
  return <hr className={`border-0 border-t-2 border-dashed ${color} ${className}`} />;
}
