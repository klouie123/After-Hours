import type {
  ArchiveMatchSummary,
  AvatarId,
  Faction,
  PlayerStatsDTO,
  RoleId,
} from '../../shared/types.ts';
import { getSupabaseAccessToken } from './supabaseAuth.ts';

const apiOrigin = ((import.meta.env.VITE_API_ORIGIN as string | undefined) ?? '').replace(/\/$/, '');

export interface LoadedArchiveResponse {
  profile: { displayName: string; preferredAvatar: AvatarId } | null;
  stats: PlayerStatsDTO;
  matches: ArchiveMatchSummary[];
}

export async function saveCompletedMatchToArchive(params: {
  roomCode: string;
  playerCount: number;
  totalDays: number;
  winningFaction: Faction | 'none';
  myRoleId?: RoleId;
  myRoleName: string;
  myFaction: Faction;
  didWin: boolean;
  reason: string;
  displayName: string;
  preferredAvatar: AvatarId;
}): Promise<boolean> {
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) return false;

  const res = await fetch(`${apiOrigin}/api/archive/save`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Unable to save match archive.');
  }
  return true;
}

export async function loadMyArchivedMatches(): Promise<LoadedArchiveResponse> {
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) {
    return {
      profile: null,
      stats: {
        matchesPlayed: 0,
        wins: 0,
        crewWins: 0,
        imposterWins: 0,
        independentWins: 0,
        totalDaysSurvived: 0,
        roleCounts: {},
        favoriteRole: null,
      },
      matches: [],
    };
  }

  const res = await fetch(`${apiOrigin}/api/archive`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Unable to load match archive.');
  }
  return (await res.json()) as LoadedArchiveResponse;
}

export async function deleteArchivedMatch(matchId: string): Promise<boolean> {
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) return false;

  const res = await fetch(`${apiOrigin}/api/archive/${encodeURIComponent(matchId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  return res.ok;
}
