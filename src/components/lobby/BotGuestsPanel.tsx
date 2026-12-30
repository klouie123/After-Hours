import { Bot, UserPlus } from 'lucide-react';
import type {
  BotDifficulty,
  BotLanguage,
  BotPersonality,
} from '../../../shared/types.ts';
import {
  BOT_DIFFICULTIES,
  BOT_DIFFICULTY_LABELS,
  BOT_LANGUAGES,
  BOT_LANGUAGE_LABELS,
  BOT_PERSONALITIES,
  BOT_PERSONALITY_LABELS,
} from '../../../shared/botConfig.ts';
import { PixelButton, PixelPanel } from '../ui/PixelUI.tsx';

export interface BotGuestsPanelProps {
  playerCount: number;
  minPlayers: number;
  maxPlayers: number;
  busy: boolean;
  difficulty: BotDifficulty;
  personality: BotPersonality;
  language: BotLanguage;
  onDifficultyChange: (difficulty: BotDifficulty) => void;
  onPersonalityChange: (personality: BotPersonality) => void;
  onLanguageChange: (language: BotLanguage) => void;
  onAddBot: () => void;
  onFillBotsToMin: () => void;
  panelClassName?: string;
}

/**
 * Shared host-only Bot Guests panel used identically by both 2D and 3D lobbies.
 * Never rendered for guests, bots, or Display mode.
 */
export function BotGuestsPanel({
  playerCount,
  minPlayers,
  maxPlayers,
  busy,
  difficulty,
  personality,
  language,
  onDifficultyChange,
  onPersonalityChange,
  onLanguageChange,
  onAddBot,
  onFillBotsToMin,
  panelClassName = '',
}: BotGuestsPanelProps) {
  const fillTarget = Math.min(minPlayers, maxPlayers);

  return (
    <PixelPanel
      tone="deep"
      className={`shrink-0 p-2.5 sm:p-4 space-y-2.5 ${panelClassName}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
            <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Bot Guests</span>
          </div>
          <p className="text-[11px] sm:text-xs text-[#A9A9B1] hidden sm:block">
            Host-only settings. Bot matches remain excluded from archives and player stats.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          <PixelButton
            variant="secondary"
            size="sm"
            disabled={busy || playerCount >= maxPlayers}
            onClick={onAddBot}
            className="whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Bot Guest</span>
          </PixelButton>
          {playerCount < minPlayers && (
            <PixelButton
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={onFillBotsToMin}
              className="whitespace-nowrap"
            >
              Fill to {fillTarget}
            </PixelButton>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-[10px] font-mono uppercase tracking-wider text-[#A9A9B1]">
          <span>Difficulty</span>
          <select
            aria-label="Default bot difficulty"
            disabled={busy}
            value={difficulty}
            onChange={(e) => onDifficultyChange(e.target.value as BotDifficulty)}
            className="min-h-[40px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs font-sans normal-case tracking-normal text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
          >
            {BOT_DIFFICULTIES.map((level) => (
              <option key={level} value={level}>
                {BOT_DIFFICULTY_LABELS[level]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[10px] font-mono uppercase tracking-wider text-[#A9A9B1]">
          <span>Personality</span>
          <select
            aria-label="Default bot personality"
            disabled={busy}
            value={personality}
            onChange={(e) => onPersonalityChange(e.target.value as BotPersonality)}
            className="min-h-[40px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs font-sans normal-case tracking-normal text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
          >
            {BOT_PERSONALITIES.map((trait) => (
              <option key={trait} value={trait}>
                {BOT_PERSONALITY_LABELS[trait]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[10px] font-mono uppercase tracking-wider text-[#A9A9B1]">
          <span>Language</span>
          <select
            aria-label="Bot conversation language"
            disabled={busy}
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as BotLanguage)}
            className="min-h-[40px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs font-sans normal-case tracking-normal text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
          >
            {BOT_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {BOT_LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </PixelPanel>
  );
}
