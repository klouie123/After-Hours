import {
  Compass,
  Drama,
  Eye,
  Footprints,
  HeartHandshake,
  Scale,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Target,
  UserCheck,
  VenetianMask,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import type { Faction, InstinctCardId, RoleId } from '../../../shared/types.ts';

const ROLE_ICON_MAP: Record<RoleId, LucideIcon> = {
  assassin: Skull,
  manipulator: VenetianMask,
  silencer: VolumeX,
  accomplice: Eye,
  detective: Search,
  sheriff: ShieldAlert,
  tracker: Footprints,
  psychic: Sparkles,
  doctor: HeartHandshake,
  bodyguard: Shield,
  mayor: Scale,
  crew_member: UserCheck,
  joker: Drama,
  survivor: Compass,
  executioner: Target,
};

const INSTINCT_ICON_MAP: Record<InstinctCardId, LucideIcon> = {
  last_witness: Eye,
  self_defense: Shield,
  observation: Search,
  anonymous_tip: Send,
};

const FACTION_ICON_TONE: Record<Faction, string> = {
  imposter: 'text-[#EE8C93] border-[#8F353B]/70 bg-[#2E1E22]',
  crew: 'text-[#95BCE5] border-[#5E86B0]/65 bg-[#1D2530]',
  independent: 'text-[#D7B273] border-[#B58A4A]/65 bg-[#2B241B]',
};

const ROLE_TONE_OVERRIDE: Partial<Record<RoleId, string>> = {
  doctor: 'text-[#8ED0A6] border-[#5F9E78]/65 bg-[#1D2C24]',
  bodyguard: 'text-[#8ED0A6] border-[#5F9E78]/65 bg-[#1D2C24]',
  mayor: 'text-[#D7B273] border-[#B58A4A]/65 bg-[#2B241B]',
  crew_member: 'text-[#E8D9B7] border-[#555666] bg-[#24262E]',
};

export function RoleIconBadge({
  roleId,
  faction,
  size = 'md',
}: {
  roleId: RoleId;
  faction: Faction;
  size?: 'sm' | 'md' | 'lg';
}) {
  const Icon = ROLE_ICON_MAP[roleId];
  const tone = ROLE_TONE_OVERRIDE[roleId] ?? FACTION_ICON_TONE[faction];
  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9'
      : size === 'lg'
        ? 'w-12 h-12'
        : 'w-10 h-10';
  const iconClass =
    size === 'sm'
      ? 'w-4 h-4'
      : size === 'lg'
        ? 'w-6 h-6'
        : 'w-5 h-5';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-[2px] border-2 shrink-0 ${sizeClass} ${tone}`}
      aria-hidden="true"
    >
      <Icon className={iconClass} strokeWidth={1.75} />
    </span>
  );
}

export function InstinctCardIcon({
  cardId,
  className = 'w-4 h-4 text-[#D7B273] shrink-0',
}: {
  cardId: InstinctCardId;
  className?: string;
}) {
  const Icon = INSTINCT_ICON_MAP[cardId];
  return <Icon className={className} strokeWidth={1.75} aria-hidden="true" />;
}
