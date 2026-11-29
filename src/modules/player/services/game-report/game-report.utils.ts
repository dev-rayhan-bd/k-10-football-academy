import { Types } from 'mongoose';
import { AppError } from '@/utils/AppError';
import { PlayerProfile } from '@/modules/player/player.model';
import { User } from '@/modules/user/user.model';
import { MATCH_EVENTS } from '@/utils/ratingCalculator';

/**
 * Map legacy UI stats keys and camelCase/canonical event keys to MATCH_EVENTS
 */
export function mapStatsAndEventsToMatchEvents(
  stats: Record<string, any> = {},
  rawEvents: Array<{ eventId: string; count?: number }> = [],
): Array<{ eventId: string; count: number }> {
  const eventsMap: Record<string, number> = {};

  const legacyMapping: Record<string, string> = {
    goalScored: 'goal',
    assists: 'assist',
    shotsOnGoal: 'shot_on_target',
    shotsOffTarget: 'shot_off_target',
    passAccurate: 'key_pass',
    wrongPass: 'incomplete_pass',
    standTackle: 'tackle_won',
    slidingTackle: 'tackle_won',
    interception: 'interception',
    fault: 'foul_committed',
    yellowCard: 'yellow_card',
    redCard: 'red_card',
    savesAccurate: 'save',
    goalUnsave: 'goal_conceded',
    penaltiesTaken: 'penalty_won',
    penaltiesSaves: 'save',
    reflex: 'big_save',
    aerialAbility: 'aerial_duel_won',
    punching: 'cross_claimed',
    handling: 'save',
    reactions: 'recovery',
    freeKick: 'free_kick_won',
    cornerKick: 'cross_completed',
    save: 'save',
    bigSave: 'big_save',
    save1v1: 'save_1v1',
    '1v1Save': 'save_1v1',
    '1v1_save': 'save_1v1',
    goalConceded: 'goal_conceded',
    cleanSheet: 'clean_sheet',
    crossClaimed: 'cross_claimed',
    crossMissed: 'cross_missed',
    distributionCompleted: 'distribution_completed',
    distributionFailed: 'distribution_failed',
    ballRetentionUnderPressure: 'ball_retention',
    turnoverPossessionLost: 'turnover',
    possessionLost: 'turnover',
    fouledFreeKickWon: 'free_kick_won',
    freeKickWon: 'free_kick_won',
    fouled: 'free_kick_won',
  };

  // 1. Process legacy mapped fields from stats
  for (const [key, targetEvent] of Object.entries(legacyMapping)) {
    if (stats[key] !== undefined && stats[key] !== null) {
      const val = Number(stats[key]) || 0;
      if (val > 0) {
        eventsMap[targetEvent] = (eventsMap[targetEvent] || 0) + val;
      }
    }
  }

  // 2. Process direct or camelCase MATCH_EVENTS from stats
  for (const [rawKey, rawVal] of Object.entries(stats)) {
    if (rawVal === undefined || rawVal === null) continue;
    const num = Number(rawVal);
    if (isNaN(num) || num <= 0) continue;

    // Direct snake_case key matching MATCH_EVENTS (e.g. "shot_on_target", "aerial_duel_won")
    if (MATCH_EVENTS[rawKey] && !legacyMapping[rawKey]) {
      eventsMap[rawKey] = (eventsMap[rawKey] || 0) + num;
      continue;
    }

    // camelCase to snake_case converter (e.g. "bigChanceCreated" -> "big_chance_created")
    const snakeKey = rawKey.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    if (MATCH_EVENTS[snakeKey] && !legacyMapping[rawKey]) {
      eventsMap[snakeKey] = (eventsMap[snakeKey] || 0) + num;
    }
  }

  // 3. Process rawEvents array if passed
  if (Array.isArray(rawEvents)) {
    for (const ev of rawEvents) {
      if (ev && ev.eventId) {
        const c = Number(ev.count) || 1;
        eventsMap[ev.eventId] = (eventsMap[ev.eventId] || 0) + c;
      }
    }
  }

  return Object.entries(eventsMap).map(([eventId, count]) => ({
    eventId,
    count,
  }));
}

/**
 * Derive the headline match summary fields (goals, assists, passes, cards, tackles)
 * from the mapped MATCH_EVENTS so they stay in sync regardless of whether the client
 * submitted legacy keys (goalScored, passAccurate...) or canonical event keys (goal, completedPass...).
 *
 * `stats` is only consulted for legacy `passAccurate`, which the event mapper routes to `key_pass`.
 */
export function deriveMatchSummaryFromEvents(
  events: Array<{ eventId: string; count: number }> = [],
  stats: Record<string, any> = {},
): {
  goals: number;
  assists: number;
  passes: number;
  passAccuracy: number;
  yellowCards: number;
  redCards: number;
  tackles: number;
} {
  const counts: Record<string, number> = {};
  for (const ev of events) {
    if (ev?.eventId) counts[ev.eventId] = (counts[ev.eventId] || 0) + (Number(ev.count) || 0);
  }

  const completedPasses = (counts.completed_pass || 0) + (Number(stats.passAccurate) || 0);
  const incompletePasses = counts.incomplete_pass || 0;
  const passes = completedPasses + incompletePasses;

  return {
    goals: counts.goal || 0,
    assists: counts.assist || 0,
    passes,
    passAccuracy: passes > 0 ? Math.round((completedPasses / passes) * 100) : 0,
    yellowCards: counts.yellow_card || 0,
    redCards: counts.red_card || 0,
    tackles: counts.tackle_won || 0,
  };
}

/**
 * Parse timer formatted as min:sec (e.g. "08:08", "76:30") or numeric minutes
 */
export function parseTimerInput(payload: {
  timer?: any;
  matchTime?: any;
  matchDuration?: any;
  minutesPlayed?: any;
}): { minutesPlayed: number; matchDuration: string } {
  const raw = payload.timer ?? payload.matchTime ?? payload.matchDuration ?? payload.minutesPlayed;

  if (raw === undefined || raw === null || raw === '') {
    throw new AppError(
      400,
      'Match timer is strictly required in min:sec format (e.g. "08:08" or "76:30"). Please provide the exact timer value.',
    );
  }

  if (typeof raw === 'number') {
    if (raw <= 0) {
      throw new AppError(400, 'Match timer must be greater than 0.');
    }
    const mins = Math.floor(raw);
    const secs = Math.round((raw - mins) * 60);
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return { minutesPlayed: Math.round(raw * 100) / 100, matchDuration: formatted };
  }

  const str = String(raw).trim();
  if (!str) {
    throw new AppError(
      400,
      'Match timer is strictly required in min:sec format (e.g. "08:08" or "76:30").',
    );
  }

  if (str.includes(':')) {
    const parts = str.split(':');
    if (parts.length === 2) {
      const mins = parseInt(parts[0], 10);
      const secs = parseInt(parts[1], 10);
      if (
        isNaN(mins) ||
        isNaN(secs) ||
        mins < 0 ||
        secs < 0 ||
        secs >= 60 ||
        (mins === 0 && secs === 0)
      ) {
        throw new AppError(
          400,
          'Invalid min:sec timer format. Format must be "mm:ss" (e.g. "08:08", "76:30") with seconds between 00-59 and time > 0.',
        );
      }
      const totalMinutes = Math.round((mins + secs / 60) * 100) / 100;
      const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      return { minutesPlayed: totalMinutes, matchDuration: formatted };
    }
  }

  const parsedNum = parseFloat(str);
  if (isNaN(parsedNum) || parsedNum <= 0) {
    throw new AppError(
      400,
      'Invalid timer input. Format must be min:sec (e.g., "08:08" or "76:30").',
    );
  }
  const mins = Math.floor(parsedNum);
  const secs = Math.round((parsedNum - mins) * 60);
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return { minutesPlayed: Math.round(parsedNum * 100) / 100, matchDuration: formatted };
}

/**
 * Helper to resolve PlayerProfile by userId or auto-create it from Screen 1 playerInfo
 */
export async function resolveOrCreatePlayerProfile(userId: string, payload: any) {
  let playerProfile = null;

  if (userId && Types.ObjectId.isValid(userId)) {
    playerProfile = await PlayerProfile.findOne({
      $or: [{ userId: new Types.ObjectId(userId) }, { _id: new Types.ObjectId(userId) }],
    });
  }

  if (!playerProfile && payload?.playerId && Types.ObjectId.isValid(payload.playerId)) {
    playerProfile = await PlayerProfile.findById(payload.playerId);
  }

  if (!playerProfile && userId && Types.ObjectId.isValid(userId)) {
    const user = await User.findById(userId);
    if (user) {
      playerProfile = await PlayerProfile.create({
        userId: user._id,
        fullName: payload.playerInfo?.playerName || user.name || 'Player',
        dateOfBirth: payload.playerInfo?.dateOfBirth
          ? new Date(payload.playerInfo.dateOfBirth)
          : undefined,
        position: payload.playerInfo?.position || 'CM',
        preferredFoot: payload.playerInfo?.foot?.toUpperCase() === 'LEFT' ? 'LEFT' : 'RIGHT',
        currentClub: payload.playerInfo?.clubName || 'Free Agent',
        weight: payload.playerInfo?.weight,
        height: payload.playerInfo?.height,
        playerStyles: payload.playerInfo?.characteristics || [],
      });
    }
  }

  if (!playerProfile) {
    throw new AppError(
      404,
      'Player profile not found for this user. Please ensure you are logged in as a valid player.',
    );
  }

  return playerProfile;
}

/**
 * Apply match information fields (scores, weather, temperature, result, location)
 * onto a MatchRecord document before PDF generation and persistence.
 */
export function applyMatchInfoFields(matchRecord: any, payload: any): void {
  if (!payload || typeof payload !== 'object') return;

  const newHomeScore = payload.ownTeamScore ?? payload.homeScore;
  const newAwayScore = payload.opponentTeamScore ?? payload.awayScore;

  if (newHomeScore !== undefined && newHomeScore !== null && newHomeScore !== '') {
    matchRecord.homeScore = Number(newHomeScore);
  }
  if (newAwayScore !== undefined && newAwayScore !== null && newAwayScore !== '') {
    matchRecord.awayScore = Number(newAwayScore);
  }
  if (payload.weather !== undefined && payload.weather !== '') {
    matchRecord.weather = payload.weather;
  }
  if (
    payload.temperature !== undefined &&
    payload.temperature !== null &&
    payload.temperature !== ''
  ) {
    matchRecord.temperature = Number(payload.temperature);
  }
  if (payload.scoutName) matchRecord.scoutName = payload.scoutName;
  if (payload.gameLocation || payload.location) {
    matchRecord.location = payload.gameLocation || payload.location;
    matchRecord.gameLocation = matchRecord.location;
  }

  if (newHomeScore !== undefined || newAwayScore !== undefined) {
    const hs = matchRecord.homeScore ?? 0;
    const as_ = matchRecord.awayScore ?? 0;
    matchRecord.result = hs > as_ ? 'W' : hs === as_ ? 'D' : 'L';
    matchRecord.matchResult =
      payload.matchResult && String(payload.matchResult).trim() !== ''
        ? String(payload.matchResult).trim()
        : `${matchRecord.homeTeam || 'Home'} ${hs}-${as_} ${matchRecord.awayTeam || 'Away'}`;
  } else if (payload.matchResult && String(payload.matchResult).trim() !== '') {
    matchRecord.matchResult = String(payload.matchResult).trim();
  }
}
