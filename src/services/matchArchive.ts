import type {
  ArchiveMatchSummary,
  AvatarId,
  PlayerStatsDTO,
} from '../../shared/types.ts';
import { getSupabaseAccessToken } from './supabaseAuth.ts';
import { buildApiUrl } from './apiConfig.ts';
import { getMemorySessionToken } from './gameApi.ts';

export interface LoadedArchiveResponse {
  profile: { displayName: string; preferredAvatar: AvatarId } | null;
  stats: PlayerStatsDTO;
  matches: ArchiveMatchSummary[];
}

export async function saveCompletedMatchToArchive(params: {
  roomCode: string;
  displayName?: string;
  preferredAvatar: AvatarId;
}): Promise<boolean> {
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) return false;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
  const playerToken = getMemorySessionToken();
  if (playerToken) {
    headers['X-Player-Session'] = playerToken;
  }

  const res = await fetch(buildApiUrl('/api/archive/save'), {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({
      roomCode: params.roomCode,
      displayName: params.displayName,
      preferredAvatar: params.preferredAvatar,
    }),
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

  const res = await fetch(buildApiUrl('/api/archive'), {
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

  const res = await fetch(buildApiUrl(`/api/archive/${encodeURIComponent(matchId)}`), {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  return res.ok;
}
