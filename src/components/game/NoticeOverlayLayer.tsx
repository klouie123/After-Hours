import { AlertTriangle, Bell, Info, Shield, X } from 'lucide-react';

export interface OverlayNoticeItem {
  id: string;
  tone: 'brass' | 'info' | 'crimson' | 'emerald';
  text: string;
  dismissible?: boolean;
}

const NOTICE_TONE_STYLES: Record<OverlayNoticeItem['tone'], string> = {
  brass: 'bg-[#1F1C16]/95 border-[#B58A4A] text-[#F4ECDA]',
  info: 'bg-[#19202B]/95 border-[#5E86B0] text-[#E8D9B7]',
  crimson: 'bg-[#2B1B1F]/95 border-[#8F353B] text-[#F4ECDA]',
  emerald: 'bg-[#192720]/95 border-[#5F9E78] text-[#F4ECDA]',
};

function renderNoticeIcon(tone: OverlayNoticeItem['tone']) {
  if (tone === 'crimson') {
    return <AlertTriangle className="w-3.5 h-3.5 text-[#EE8C93] shrink-0" aria-hidden="true" />;
  }
  if (tone === 'info') {
    return <Info className="w-3.5 h-3.5 text-[#95BCE5] shrink-0" aria-hidden="true" />;
  }
  if (tone === 'emerald') {
    return <Shield className="w-3.5 h-3.5 text-[#8ED0A6] shrink-0" aria-hidden="true" />;
  }
  return <Bell className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />;
}

/**
 * Non-layout-shifting overlay container (`position: absolute; pointer-events-none`)
 * displaying at most 2 concise notice pills with zero flow impact on the Narrator or Skill Deck.
 */
export function NoticeOverlayLayer({
  notices,
  onDismiss,
  maxVisible = 2,
}: {
  notices: OverlayNoticeItem[];
  onDismiss?: (id: string) => void;
  maxVisible?: number;
}) {
  const visible = notices.slice(0, Math.max(1, maxVisible));
  if (visible.length === 0) return null;

  return (
    <div
      data-notice-overlay-layer="true"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-1 top-1 z-20 flex flex-col gap-1.5"
    >
      {visible.map((notice) => (
        <div
          key={notice.id}
          data-notice-pill-id={notice.id}
          className={`pointer-events-auto rounded-[2px] border-2 px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-[0_3px_0_rgba(10,11,15,0.75)] ${NOTICE_TONE_STYLES[notice.tone]}`}
        >
          <div className="min-w-0 flex items-center gap-1.5">
            {renderNoticeIcon(notice.tone)}
            <p className="text-[11px] leading-snug line-clamp-2">{notice.text}</p>
          </div>
          {notice.dismissible !== false && onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(notice.id)}
              aria-label="Dismiss notice"
              className="shrink-0 w-7 h-7 rounded-[2px] border border-[#464652] bg-[#101217]/80 text-[#A9A9B1] hover:text-[#F4ECDA] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
