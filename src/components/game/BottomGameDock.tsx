import { BookOpen, Eye, EyeOff, MessageSquare, Users } from 'lucide-react';

export type MobileDockFocus = 'story' | 'players';

export function BottomGameDock({
  activeFocus,
  roleOpen,
  chatOpen,
  hasRole,
  actionWaiting,
  unreadChatCount,
  aliveCount,
  onSelectStory,
  onToggleRole,
  onSelectPlayers,
  onToggleChat,
}: {
  activeFocus: MobileDockFocus;
  roleOpen: boolean;
  chatOpen: boolean;
  hasRole: boolean;
  actionWaiting: boolean;
  unreadChatCount: number;
  aliveCount: number;
  onSelectStory: () => void;
  onToggleRole: () => void;
  onSelectPlayers: () => void;
  onToggleChat: () => void;
}) {
  const storyActive = !roleOpen && !chatOpen && activeFocus === 'story';
  const playersActive = !roleOpen && !chatOpen && activeFocus === 'players';

  const items = [
    {
      id: 'story',
      label: 'Story',
      icon: BookOpen,
      active: storyActive,
      badge: actionWaiting ? 'dot' : null,
      disabled: false,
      onClick: onSelectStory,
      ariaExpanded: undefined as boolean | undefined,
    },
    {
      id: 'role',
      label: 'Role',
      icon: roleOpen ? Eye : EyeOff,
      active: roleOpen,
      badge: null,
      disabled: !hasRole,
      onClick: onToggleRole,
      ariaExpanded: roleOpen,
    },
    {
      id: 'players',
      label: 'Players',
      icon: Users,
      active: playersActive,
      badge: aliveCount > 0 ? String(aliveCount) : null,
      disabled: false,
      onClick: onSelectPlayers,
      ariaExpanded: undefined as boolean | undefined,
    },
    {
      id: 'chat',
      label: 'Chat',
      icon: MessageSquare,
      active: chatOpen,
      badge: unreadChatCount > 0 ? (unreadChatCount > 9 ? '9+' : String(unreadChatCount)) : null,
      disabled: false,
      onClick: onToggleChat,
      ariaExpanded: chatOpen,
    },
  ] as const;

  return (
    <nav
      className="md:hidden shrink-0 z-40 min-h-[58px] pb-safe bg-[#101217]/98 border-t-2 border-[#464652] grid grid-cols-4 items-center px-safe"
      aria-label="Primary game navigation"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            aria-current={item.active && item.ariaExpanded === undefined ? 'page' : undefined}
            aria-expanded={item.ariaExpanded}
            aria-pressed={item.active}
            onClick={item.onClick}
            className={`relative min-h-[46px] px-1 flex flex-col items-center justify-center gap-0.5 border-t-2 -mt-[2px] transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
              item.active
                ? 'border-[#D7B273] text-[#F4ECDA] bg-[#1C1E25]/65'
                : 'border-transparent text-[#A9A9B1] hover:text-[#E8D9B7]'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <Icon className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={item.active ? 2 : 1.7} aria-hidden="true" />
              {item.badge === 'dot' && (
                <span
                  className="absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-[1px] bg-[#D7B273] border border-[#101217]"
                  aria-label="Action waiting"
                />
              )}
              {item.badge !== null && item.badge !== 'dot' && (
                <span
                  className={`absolute -top-1.5 -right-3 min-w-[16px] h-[15px] px-1 rounded-[2px] border font-mono text-[9px] font-bold leading-none flex items-center justify-center tabular-nums ${
                    item.id === 'chat'
                      ? 'bg-[#8F353B] border-[#EE8C93]/70 text-[#F4ECDA]'
                      : 'bg-[#292A31] border-[#636373] text-[#E8D9B7]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </span>
            <span className="font-pixel text-[9px] uppercase tracking-tight leading-none whitespace-nowrap">
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
