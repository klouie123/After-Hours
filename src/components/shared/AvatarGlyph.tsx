import {
  Bird,
  Clock,
  Compass,
  Crown,
  Eye,
  Feather,
  Flame,
  Flower2,
  Glasses,
  Hourglass,
  KeyRound,
  Lamp,
  Moon,
  Shield,
  Sparkles,
  Stamp,
  Sword,
  Theater,
  Wine,
  Circle,
} from 'lucide-react';
import type { AvatarId } from '../../../shared/types.ts';

const ICON_MAP: Record<AvatarId, typeof Lamp> = {
  lantern: Lamp,
  mask: Theater,
  raven: Bird,
  hourglass: Hourglass,
  key: KeyRound,
  quill: Feather,
  mirror: Sparkles,
  crown: Crown,
  rose: Flower2,
  compass: Compass,
  chalice: Wine,
  candle: Flame,
  moth: Moon,
  dagger: Sword,
  moon: Moon,
  chess: Shield,
  owl: Eye,
  pocketwatch: Clock,
  spectacles: Glasses,
  seal: Stamp,
};

export function AvatarGlyph({
  avatar,
  className = 'w-5 h-5',
}: {
  avatar: AvatarId;
  className?: string;
}) {
  const Icon = ICON_MAP[avatar] ?? Circle;
  return <Icon className={className} strokeWidth={1.6} aria-hidden="true" />;
}
