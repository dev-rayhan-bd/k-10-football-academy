import { z } from 'zod';
export const createPlayerProfileZodSchema = z.object({
  body: z.object({
    fullName: z.string().min(2, 'Full name must be at least 2 characters'),
    position: z.string().min(1, 'Primary position is required'),
    secondaryPositions: z.array(z.string()).optional(),
    age: z.number().min(5).max(50),
    dateOfBirth: z.string().or(z.date()),
    country: z.string().min(2),
    dualNationality: z.string().optional(),
    currentClub: z.string().optional(),
    contractUntil: z.string().or(z.date()).optional(),
    marketValue: z.number().optional(),
    height: z.number().optional(),
    weight: z.number().optional(),
    preferredFoot: z.enum(['RIGHT', 'LEFT', 'BOTH']).optional(),
    profileViews: z.number().optional(),
    totalLikes: z.number().optional(),
  }),
});

// Update Player Profile
export const updatePlayerProfileZodSchema = z.object({
  body: z.object({
    fullName: z.string().optional(),
    position: z.string().optional(),
    profileImage: z.string().optional(),
    coverPhoto: z.string().optional(),
    coverImage: z.string().optional(),
    cardImage: z.string().optional(),
    cardPhoto: z.string().optional(),
    highlightVideo: z.string().optional(),
    secondaryPositions: z.union([z.array(z.string()), z.string()]).optional(),
    age: z.union([z.number(), z.string()]).optional(),
    dateOfBirth: z.string().or(z.date()).optional(),
    country: z.string().optional(),
    dualNationality: z.string().optional(),
    currentClub: z.string().optional(),
    academy: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional(),
    contractUntil: z.string().or(z.date()).optional(),
    marketValue: z.union([z.number(), z.string()]).optional(),
    height: z.union([z.number(), z.string()]).optional(),
    weight: z.union([z.number(), z.string()]).optional(),
    preferredFoot: z.union([z.enum(['RIGHT', 'LEFT', 'BOTH']), z.string()]).optional(),
    academyLocation: z.string().optional(),
    rightFootDominance: z.union([z.number(), z.string()]).optional(),
    leftFootDominance: z.union([z.number(), z.string()]).optional(),
    website: z.string().optional(),
    playerStyles: z.union([z.array(z.string()), z.string()]).optional(),
    languages: z.union([z.array(z.any()), z.string()]).optional(),
    accomplishments: z.union([z.array(z.any()), z.string()]).optional(),
    clubHistory: z.union([z.array(z.any()), z.string()]).optional(),
    positionMap: z.union([z.array(z.any()), z.string()]).optional(),
    futsalMap: z.union([z.array(z.any()), z.string()]).optional(),
    agentStatus: z.string().optional(),
    agentName: z.string().optional(),
    agencyName: z.string().optional(),
    clubStatus: z.string().optional(),
    transferStatus: z.union([z.record(z.any()), z.string()]).optional(),
    playerEvaluation: z.union([z.record(z.any()), z.string()]).optional(),
    coachVerification: z.union([z.record(z.any()), z.string()]).optional(),
    perceptionMetrics: z.union([z.record(z.any()), z.string()]).optional(),
    visionMetrics: z.union([z.record(z.any()), z.string()]).optional(),
    profileViews: z.union([z.number(), z.string()]).optional(),
    totalLikes: z.union([z.number(), z.string()]).optional(),
    documents: z.union([z.array(z.any()), z.string()]).optional(),
    data: z.union([z.record(z.any()), z.string()]).optional(),
    coachName: z.string().optional(),
    licenseNumber: z.string().optional(),
    clubManaged: z.string().optional(),
    rightFoot: z.union([z.number(), z.string()]).optional(),
    leftFoot: z.union([z.number(), z.string()]).optional(),
    clubLogo: z.string().optional(),
    clubName: z.string().optional(),
    period: z.string().optional(),
    isCurrent: z.union([z.boolean(), z.string()]).optional(),
    addClub: z.union([z.record(z.any()), z.string()]).optional(),
    attributes: z.union([z.record(z.any()), z.string()]).optional(),
    strengths: z.union([z.record(z.any()), z.string()]).optional(),
    analysisOfPlayerAttributes: z.union([z.record(z.any()), z.string()]).optional(),
    categories: z.union([z.record(z.any()), z.string()]).optional(),
  }),
});

export const updatePlayerStylesZodSchema = z.object({
  body: z.object({
    playerStyles: z
      .array(z.string())
      .max(4, 'Maximum 4 player styles can be selected simultaneously'),
  }),
});

export const updateClubHistoryZodSchema = z.object({
  body: z.object({
    clubHistory: z
      .array(
        z.object({
          clubName: z.string().min(1, 'Club name is required'),
          logoUrl: z.string().optional(),
          from: z.union([z.string(), z.number()]).optional(),
          to: z.union([z.string(), z.number()]).optional(),
          period: z.string().optional(),
          isCurrent: z.union([z.boolean(), z.string()]).optional(),
        }),
      )
      .max(6, 'Maximum 6 clubs allowed in career timeline')
      .refine(
        (items) => {
          const presentCount = items.filter((item) => {
            const isCurr =
              item.isCurrent === true || String(item.isCurrent).toLowerCase() === 'true';
            const toPresent = String(item.to || '').toLowerCase() === 'present';
            return isCurr || toPresent;
          }).length;
          return presentCount <= 1;
        },
        {
          message:
            'A player cannot have multiple current clubs. Only one club can have isCurrent: true or to: "Present".',
        },
      )
      .refine(
        (items) => {
          const currentYear = new Date().getFullYear();
          const parsed = items.map((item) => {
            let startYear: number | null = null;
            let endYear: number | null = null;
            if (item.from !== undefined && item.from !== null && String(item.from).trim()) {
              const m = String(item.from).match(/\b(19\d\d|20\d\d)\b/);
              if (m) startYear = parseInt(m[1], 10);
            }
            const isCurr =
              item.isCurrent === true || String(item.isCurrent).toLowerCase() === 'true';
            const toPresent = String(item.to || '').toLowerCase() === 'present';
            if (isCurr || toPresent) {
              endYear = currentYear;
            } else if (item.to !== undefined && item.to !== null && String(item.to).trim()) {
              const m = String(item.to).match(/\b(19\d\d|20\d\d)\b/);
              if (m) endYear = parseInt(m[1], 10);
            }
            return { clubName: item.clubName, startYear, endYear };
          });

          for (let i = 0; i < parsed.length; i++) {
            for (let j = i + 1; j < parsed.length; j++) {
              const a = parsed[i];
              const b = parsed[j];
              if (a.startYear && a.endYear && b.startYear && b.endYear) {
                if (
                  a.startYear === b.startYear ||
                  (a.startYear < b.startYear && b.startYear < a.endYear) ||
                  (b.startYear < a.startYear && a.startYear < b.endYear)
                ) {
                  return false;
                }
              }
            }
          }
          return true;
        },
        {
          message:
            'Career timeline overlap detected: clubs cannot have overlapping years in career history.',
        },
      ),
  }),
});

export const addClubHistoryItemZodSchema = z.object({
  body: z.object({
    clubName: z.string().optional(),
    logoUrl: z.string().optional(),
    from: z.union([z.string(), z.number()]).optional(),
    to: z.union([z.string(), z.number()]).optional(),
    period: z.string().optional(),
    isCurrent: z.union([z.boolean(), z.string()]).optional(),
    data: z.union([z.record(z.any()), z.string()]).optional(),
  }),
});

export const updatePitchMapZodSchema = z.object({
  body: z.object({
    positionMap: z
      .array(
        z.object({
          slot: z.string(),
          position: z.string().optional(),
          role: z.string().optional(),
          x: z.number().optional(),
          y: z.number().optional(),
        }),
      )
      .optional(),
    futsalMap: z
      .array(
        z.object({
          slot: z.string(),
          position: z.string().optional(),
          role: z.string().optional(),
          x: z.number().optional(),
          y: z.number().optional(),
        }),
      )
      .optional(),
  }),
});

export const updatePlayerAttributesZodSchema = z.object({
  body: z
    .object({
      ballControl: z.number().min(1).max(99).optional(),
      dribbling: z.number().min(1).max(99).optional(),
      shortPassing: z.number().min(1).max(99).optional(),
      longPassing: z.number().min(1).max(99).optional(),
      crossing: z.number().min(1).max(99).optional(),
      shooting: z.number().min(1).max(99).optional(),
      finishing: z.number().min(1).max(99).optional(),
      longShots: z.number().min(1).max(99).optional(),
      firstTouch: z.number().min(1).max(99).optional(),
      positioning: z.number().min(1).max(99).optional(),
      vision: z.number().min(1).max(99).optional(),
      anticipation: z.number().min(1).max(99).optional(),
      composure: z.number().min(1).max(99).optional(),
      teamwork: z.number().min(1).max(99).optional(),
      workRate: z.number().min(1).max(99).optional(),
      decisions: z.number().min(1).max(99).optional(),
      attPosition: z.number().min(1).max(99).optional(),
      acceleration: z.number().min(1).max(99).optional(),
      sprintSpeed: z.number().min(1).max(99).optional(),
      stamina: z.number().min(1).max(99).optional(),
      strength: z.number().min(1).max(99).optional(),
      balance: z.number().min(1).max(99).optional(),
      agility: z.number().min(1).max(99).optional(),
      reactions: z.number().min(1).max(99).optional(),
      jumping: z.number().min(1).max(99).optional(),
      aggression: z.number().min(1).max(99).optional(),
      interceptions: z.number().min(1).max(99).optional(),
      marking: z.number().min(1).max(99).optional(),
      leadership: z.number().min(1).max(99).optional(),
      bravery: z.number().min(1).max(99).optional(),
      determination: z.number().min(1).max(99).optional(),
      heading: z.number().min(1).max(99).optional(),
      influence: z.number().min(1).max(99).optional(),
      tackling: z.number().min(1).max(99).optional(),
      offTheBall: z.number().min(1).max(99).optional(),
      oneOnOneFinishing: z.number().min(1).max(99).optional(),
      aerialAbility: z.number().min(1).max(99).optional(),
      shotAccuracy: z.number().min(1).max(99).optional(),
      reflexes: z.number().min(1).max(99).optional(),
      aerialCommand: z.number().min(1).max(99).optional(),
      diving: z.number().min(1).max(99).optional(),
      kicking: z.number().min(1).max(99).optional(),
      handling: z.number().min(1).max(99).optional(),
      oneOnOne: z.number().min(0).max(100).optional(),
      oneOnOneAttacking: z.number().min(0).max(100).optional(),
      oneOnOneDefending: z.number().min(0).max(100).optional(),
      defensivePositioning: z.number().min(0).max(100).optional(),
      gkPositioning: z.number().min(0).max(100).optional(),
      attackingPositioning: z.number().min(0).max(100).optional(),
      decisionMaking: z.number().min(0).max(100).optional(),
      offTheBallMovement: z.number().min(0).max(100).optional(),
      crossClaiming: z.number().min(1).max(99).optional(),
      shotStopping: z.number().min(1).max(99).optional(),
      footwork: z.number().min(1).max(99).optional(),
      distribution: z.number().min(1).max(99).optional(),
      communication: z.number().min(1).max(99).optional(),
      defensiveAwareness: z.number().min(1).max(99).optional(),
      throughPassing: z.number().min(1).max(99).optional(),
      creativity: z.number().min(1).max(99).optional(),
      chanceCreation: z.number().min(1).max(99).optional(),
      linkUpPlay: z.number().min(1).max(99).optional(),
      awareness: z.number().min(1).max(99).optional(),
      composition: z.number().min(1).max(99).optional(),
      concentration: z.number().min(1).max(99).optional(),
      consistency: z.number().min(1).max(99).optional(),
      shotPower: z.number().min(1).max(99).optional(),
      curve: z.number().min(1).max(99).optional(),
      freeKick: z.number().min(1).max(99).optional(),
      penalties: z.number().min(1).max(99).optional(),
      volleys: z.number().min(1).max(99).optional(),
      headingAccuracy: z.number().min(1).max(99).optional(),
      weakFoot: z.number().min(1).max(99).optional(),
      standingTackle: z.number().min(1).max(99).optional(),
      pace: z.number().min(1).max(99).optional(),
      passing: z.number().min(1).max(99).optional(),
      strengths: z.record(z.any()).optional(),
      attributes: z.record(z.any()).optional(),
      slidingTackle: z.number().min(1).max(99).optional(),
      aerialDuels: z.number().min(1).max(99).optional(),
      clearance: z.number().min(1).max(99).optional(),
      pressing: z.number().min(1).max(99).optional(),

      // Support category-wise updates
      technical: z.record(z.any()).optional(),
      tactical: z.record(z.any()).optional(),
      physical: z.union([z.record(z.any()), z.number()]).optional(),
      mental: z.record(z.any()).optional(),
      attacking: z.record(z.any()).optional(),
      defending: z.union([z.record(z.any()), z.number()]).optional(),
      categories: z.record(z.any()).optional(),
    })
    .passthrough(),
});

export const createMatchRecordZodSchema = z.object({
  body: z.object({
    playerId: z.string().optional(),
    playerInfo: z
      .object({
        playerName: z.string().optional(),
        dateOfBirth: z.string().or(z.date()).optional(),
        clubName: z.string().optional(),
        position: z.string().optional(),
        foot: z.string().optional(),
        characteristics: z.array(z.string()).optional(),
        weight: z.number().optional(),
        height: z.number().optional(),
      })
      .optional(),
    gameType: z.string().optional(),
    gameDate: z.string().or(z.date()).optional(),
    gameLocation: z.string().optional(),
    matchResult: z.string().optional(),
    homeTeam: z.string().optional(),
    ownTeam: z.string().optional(),
    awayTeam: z.string().optional(),
    opponentTeam: z.string().optional(),
    homeScore: z.number().min(0).default(0).optional(),
    awayScore: z.number().min(0).default(0).optional(),
    result: z.enum(['W', 'D', 'L']).optional(),
    weather: z.string().optional(),
    temperature: z.number().optional(),
    scoutName: z.string().optional(),
    reportCompletionType: z.enum(['SELF', 'COACH', 'PARENT']).optional(),
    authorName: z.string().optional(),
    authorRole: z.string().optional(),
    childPlayerId: z.string().optional(),
    isProfessionallyVerified: z.boolean().optional(),
    playerRating: z.number().min(0).max(100).optional(),
    goals: z.number().optional(),
    assists: z.number().optional(),
    timer: z.string().optional(),
    matchTime: z.string().optional(),
    matchDuration: z.string().optional(),
    minutesPlayed: z
      .union([
        z.number().min(0.01, 'minutesPlayed must be greater than 0'),
        z.string().min(1, 'Timer / minutesPlayed is required'),
      ])
      .optional(),
    yellowCards: z.number().optional(),
    redCards: z.number().optional(),
    tackles: z.number().optional(),
    reportPdfUrl: z.string().optional(),
    stats: z.record(z.any()).optional(),
    accurateShots: z
      .array(
        z
          .object({
            x: z.number(),
            y: z.number(),
            target: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    accurateAssists: z
      .array(
        z
          .object({
            x: z.number().optional(),
            y: z.number().optional(),
            fromX: z.number().optional(),
            fromY: z.number().optional(),
            toX: z.number().optional(),
            toY: z.number().optional(),
            assistType: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    coachReview: z
      .object({
        coachId: z.string().optional(),
        coachEmail: z.string().email().optional(),
        coachName: z.string().optional(),
        paymentStatus: z.enum(['UNPAID', 'PAID', 'FREE']).optional(),
        paymentAmount: z.number().optional(),
        transactionId: z.string().optional(),
        status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'UNREQUESTED']).optional(),
      })
      .optional(),
    events: z
      .array(
        z.object({
          eventId: z.string(),
          count: z.number().min(0),
        }),
      )
      .optional(),
    plottedEventsJson: z.string().optional(),
  }),
});

export const requestCoachGameReportZodSchema = z.object({
  body: z.object({
    coachId: z.string().optional(),
    coachEmail: z.string().email('Valid coach email is required').optional(),
    coachName: z.string().optional(),
    playerInfo: z
      .object({
        playerName: z.string().optional(),
        dateOfBirth: z.string().or(z.date()).optional(),
        clubName: z.string().optional(),
        position: z.string().optional(),
        foot: z.string().optional(),
        characteristics: z.array(z.string()).optional(),
        weight: z.number().optional(),
        height: z.number().optional(),
      })
      .optional(),
    gameType: z.string().optional(),
    gameDate: z.string().or(z.date()).optional(),
    gameLocation: z.string().optional(),
    matchResult: z.string().optional(),
    homeTeam: z.string().optional(),
    ownTeam: z.string().optional(),
    awayTeam: z.string().optional(),
    opponentTeam: z.string().optional(),
    homeScore: z.number().min(0).default(0).optional(),
    awayScore: z.number().min(0).default(0).optional(),
    result: z.enum(['W', 'D', 'L']).optional(),
    weather: z.string().optional(),
    temperature: z.number().optional(),
    scoutName: z.string().optional(),
  }),
});

export const completeCoachGameReportZodSchema = z.object({
  body: z.object({
    timer: z.string().optional(),
    matchTime: z.string().optional(),
    matchDuration: z.string().optional(),
    minutesPlayed: z
      .union([
        z.number().min(0.01, 'minutesPlayed must be greater than 0'),
        z.string().min(1, 'Timer / minutesPlayed is required'),
      ])
      .optional(),
    stats: z.record(z.any()).optional(),
    events: z
      .array(
        z.object({
          eventId: z.string(),
          count: z.number().optional(),
        }),
      )
      .optional(),
    accurateShots: z
      .array(
        z
          .object({
            x: z.number(),
            y: z.number(),
            target: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    accurateAssists: z
      .array(
        z
          .object({
            x: z.number().optional(),
            y: z.number().optional(),
            fromX: z.number().optional(),
            fromY: z.number().optional(),
            toX: z.number().optional(),
            toY: z.number().optional(),
            assistType: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    coachFeedback: z.string().optional(),
  }),
});

export const updateGameReportStatusZodSchema = z.object({
  body: z.object({
    status: z.enum([
      'PENDING',
      'ACCEPTED',
      'REJECTED',
      'AWAITING_SCHEDULING',
      'SCHEDULED',
      'COMPLETED',
      'CANCELLED',
    ]),
    rejectionReason: z.string().optional(),
    matchDate: z.string().or(z.date()).optional(),
    matchTime: z.string().optional(),
    matchLocation: z.string().optional(),
  }),
});
