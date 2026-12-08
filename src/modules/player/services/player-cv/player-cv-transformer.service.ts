import {
  normalizePositionKey,
  formatCardPosition,
  POSITION_ATTRIBUTE_COEFFICIENTS,
  getInterpretationScore,
  formatAttributeLabel,
  formatMarketValue,
  calculateMetricGrade,
  resolvePositionAttributeValue,
  calculatePositionRating,
} from '@/utils/ratingCalculator';
import { playerAttributeService } from './../player-attribute.service';
import { computeProfileCompletion, computePlayerCardTier } from '../player-stats.service';
import { PlayerProfile } from '../../player.model';
import { getRevalidationStatus, isCoachValidationActive } from '../cv-validation-rules';

export class PlayerCvTransformerService {
  /**
   * Transforms the aggregated profile into the complete CV response
   */
  transformAggregatedProfile(aggregatedProfile: any): any {
    const rawAttrDoc = aggregatedProfile.attributesDoc || {};

    // 1. Format Attributes
    const formattedAttributes = aggregatedProfile.attributesDoc
      ? playerAttributeService.formatCategorizedAttributes(
          aggregatedProfile.attributesDoc,
          aggregatedProfile.position,
        )
      : null;

    // 2. Calculate 6 Category Averages for Radar & Skills Donut
    let categoryAverages = {
      Technical: 50,
      Tactical: 50,
      Physical: 50,
      Mental: 50,
      Attacking: 50,
      Defending: 50,
    };
    let skillsDonutScore = 50;

    if (formattedAttributes && formattedAttributes.categories) {
      const calcAvg = (cat: Record<string, number>) => {
        const vals = Object.values(cat).filter((v) => typeof v === 'number');
        if (vals.length === 0) return 50;
        return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      };

      categoryAverages = {
        Technical: calcAvg(formattedAttributes.categories.technical),
        Tactical: calcAvg(formattedAttributes.categories.tactical),
        Physical: calcAvg(formattedAttributes.categories.physical),
        Mental: calcAvg(formattedAttributes.categories.mental),
        Attacking: calcAvg(formattedAttributes.categories.attacking),
        Defending: calcAvg(formattedAttributes.categories.defending),
      };

      const avgVals = Object.values(categoryAverages);
      skillsDonutScore = Math.round(avgVals.reduce((a, b) => a + b, 0) / avgVals.length);
    }

    // 3. Top Key Positional Attributes based on client's Excel weights
    const normPos = normalizePositionKey(aggregatedProfile.position || 'CM');
    const posCoefficients = POSITION_ATTRIBUTE_COEFFICIENTS[normPos] || {};
    const excelOrderedCoeffs = Object.entries(posCoefficients);
    const sortedCoeffs = [...excelOrderedCoeffs].sort((a, b) => b[1] - a[1]);
    const positionOverall = calculatePositionRating(normPos, rawAttrDoc);

    const keyAttributes = sortedCoeffs.slice(0, 5).map(([attrKey, weight]) => {
      const val = resolvePositionAttributeValue(attrKey, rawAttrDoc);
      return {
        key: attrKey,
        label: formatAttributeLabel(attrKey, normPos),
        value: val,
        weight: Math.round(weight * 100),
      };
    });

    // 4. Complete Positional Co-efficients list for UI (in exact client Excel order)
    const positionalCoefficientsList: Array<{
      key: string;
      label: string;
      value: number;
      score: number;
      grade: string;
      weight: number;
      weightedScore: number;
    }> = excelOrderedCoeffs.map(([attrKey, weight]) => {
      const val = resolvePositionAttributeValue(attrKey, rawAttrDoc);
      return {
        key: attrKey,
        label: formatAttributeLabel(attrKey, normPos),
        value: val,
        score: val,
        grade: calculateMetricGrade(val),
        weight: Math.round(weight * 100),
        weightedScore: Math.round(val * weight * 100) / 100,
      };
    });

    // Positional attributes are strictly position-specific according to the client's Excel specification

    // 5. Foot Dominance
    const prefFoot = aggregatedProfile.preferredFoot || 'RIGHT';
    const rightFoot =
      aggregatedProfile.rightFootDominance ??
      (prefFoot === 'LEFT' ? 25 : prefFoot === 'BOTH' ? 50 : 80);
    const leftFoot = aggregatedProfile.leftFootDominance ?? 100 - rightFoot;
    const headingScore = rawAttrDoc.heading ?? rawAttrDoc.headingAccuracy ?? 70;
    const footOverallScore = Math.round((rightFoot + leftFoot + headingScore) / 3);

    const footDonut = {
      overall: footOverallScore,
      percentage: `${footOverallScore}%`,
      right: rightFoot,
      rightFoot,
      left: leftFoot,
      leftFoot,
      heading: headingScore,
      preferredFoot: prefFoot,
    };

    const technicalOverall = categoryAverages.Technical ?? 50;
    const tacticalOverall = categoryAverages.Tactical ?? 50;
    const physicalOverall = categoryAverages.Physical ?? 50;
    const mentalOverall = categoryAverages.Mental ?? 50;
    const attackingOverall = categoryAverages.Attacking ?? 50;
    const defendingOverall = categoryAverages.Defending ?? 50;

    const performanceAnalytics = {
      skills: {
        overall: skillsDonutScore,
        percentage: `${skillsDonutScore}%`,
        categories: {
          technical: technicalOverall,
          tactical: tacticalOverall,
          physical: physicalOverall,
          mental: mentalOverall,
          attacking: attackingOverall,
          defending: defendingOverall,
        },
      },
      foot: {
        overall: footOverallScore,
        percentage: `${footOverallScore}%`,
        rightFoot,
        leftFoot,
        heading: headingScore,
        preferredFoot: prefFoot,
      },
    };

    const techObj: Record<string, any> = formattedAttributes?.categories?.technical || {};
    const tactObj: Record<string, any> = formattedAttributes?.categories?.tactical || {};
    const physObj: Record<string, any> = formattedAttributes?.categories?.physical || {};
    const mentObj: Record<string, any> = formattedAttributes?.categories?.mental || {};
    const attObj: Record<string, any> = formattedAttributes?.categories?.attacking || {};
    const defObj: Record<string, any> = formattedAttributes?.categories?.defending || {};

    const analysisOfPlayerAttributes = {
      technical: {
        overallScore: technicalOverall,
        ballControl: techObj.ballControl ?? 50,
        dribbling: techObj.dribbling ?? 50,
        shortPassing: techObj.shortPassing ?? 50,
        longPassing: techObj.longPassing ?? 50,
      },
      tactical: {
        overallScore: tacticalOverall,
        positioning: tactObj.positioning ?? 50,
        vision: tactObj.vision ?? 50,
        anticipation: tactObj.anticipation ?? 50,
        composition: tactObj.composition ?? tactObj.composure ?? 50,
      },
      physical: {
        overallScore: physicalOverall,
        acceleration: physObj.acceleration ?? 50,
        sprintSpeed: physObj.sprintSpeed ?? 50,
        stamina: physObj.stamina ?? 50,
        strength: physObj.strength ?? 50,
      },
      mental: {
        overallScore: mentalOverall,
        aggression: mentObj.aggression ?? 50,
        concentration: mentObj.concentration ?? 50,
        consistency: mentObj.consistency ?? 50,
        interceptions: defObj.interception ?? 50,
        marking: defObj.marking ?? 50,
        leadership: mentObj.leadership ?? 50,
      },
      attacking: {
        overallScore: attackingOverall,
        firstTouch: attObj.firstTouch ?? 50,
        shotPower: attObj.shotPower ?? 50,
        curve: attObj.curve ?? 50,
        freeKick: attObj.freeKick ?? 50,
      },
      defending: {
        overallScore: defendingOverall,
        standingTackle: defObj.standingTackle ?? 50,
        slidingTackle: defObj.slidingTackle ?? 50,
        interception: defObj.interception ?? 50,
        marking: defObj.marking ?? 50,
      },
    };

    // 6. Fast memory aggregation for match metrics
    const matchRecords: any[] = aggregatedProfile.matchRecords || [];
    // Only finalized matches count towards performance metrics:
    // - game reports whose evaluation is COMPLETED
    // - manually logged matches (never sent for review => UNREQUESTED)
    // Paid-but-unsubmitted drafts (IN_PROGRESS / PENDING / ...) have no stats and must not
    // appear as played matches with a default rating.
    const playedMatches: any[] = matchRecords.filter((m) => {
      const status = m.coachReview?.status;
      return status === 'COMPLETED' || status === 'UNREQUESTED' || !status;
    });
    const totalMatches = playedMatches.length;
    let totalGoals = 0;
    let totalAssists = 0;
    let totalPasses = 0;
    let totalPassAccSum = 0;
    let totalTackles = 0;
    let totalSaves = 0;
    let totalBigSaves = 0;
    let totalGoodPass = 0;
    let totalBadPass = 0;
    let totalGoalsConceded = 0;
    let totalCleanSheets = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let sumNormalizedRatings = 0;

    const extractGKStatsFromMatch = (m: any) => {
      const evArr: Array<{ eventId: string; count: number }> = m.events || [];
      const c: Record<string, number> = {};
      for (const ev of evArr) {
        if (ev?.eventId) c[ev.eventId] = (c[ev.eventId] || 0) + (Number(ev.count) || 0);
      }
      return {
        saves: (c['save'] || 0) + (c['save_1v1'] || 0),
        bigSaves: c['big_save'] || 0,
        goodPass: c['distribution_completed'] || 0,
        badPass: c['distribution_failed'] || 0,
        goalsConceded: c['goal_conceded'] || 0,
        cleanSheet: c['clean_sheet'] || 0,
      };
    };

    for (let i = 0; i < totalMatches; i++) {
      const m = playedMatches[i];
      totalGoals += m.goals || 0;
      totalAssists += m.assists || 0;
      totalPasses += m.passes || 0;
      totalPassAccSum += m.passAccuracy || 0;
      totalTackles += m.tackles || 0;
      const gk = extractGKStatsFromMatch(m);
      totalSaves += gk.saves;
      totalBigSaves += gk.bigSaves;
      totalGoodPass += gk.goodPass;
      totalBadPass += gk.badPass;
      totalGoalsConceded += gk.goalsConceded;
      totalCleanSheets += gk.cleanSheet;
      if (m.result === 'W') wins++;
      else if (m.result === 'D') draws++;
      else if (m.result === 'L') losses++;
      const r = m.coachReview?.coachRating ?? m.playerRating ?? 0;
      sumNormalizedRatings += r <= 10 ? r * 10 : r;
    }

    // Specifically calculate stats for the LAST 4 MATCHES shown in the UI header card
    const last4 = playedMatches.slice(0, 4);
    let l4Goals = 0;
    let l4Assists = 0;
    let l4Passes = 0;
    let l4PassAccSum = 0;
    let l4Tackles = 0;
    let l4Wins = 0;
    let l4Draws = 0;
    let l4Losses = 0;
    let l4RatingSum = 0;

    for (const m of last4) {
      l4Goals += m.goals || 0;
      l4Assists += m.assists || 0;
      l4Passes += m.passes || 0;
      l4PassAccSum += m.passAccuracy || 0;
      l4Tackles += m.tackles || 0;
      const res =
        m.result || (m.homeScore > m.awayScore ? 'W' : m.homeScore === m.awayScore ? 'D' : 'L');
      if (res === 'W') l4Wins++;
      else if (res === 'D') l4Draws++;
      else if (res === 'L') l4Losses++;
      const r = m.coachReview?.coachRating ?? m.playerRating ?? 0;
      const r10 = r > 10 ? r / 10 : r;
      l4RatingSum += r10;
    }

    const l4Count = last4.length;
    const l4AvgRating = l4Count > 0 ? Math.round((l4RatingSum / l4Count) * 10) / 10 : 0;
    const l4AvgPassAcc = l4Count > 0 ? Math.round(l4PassAccSum / l4Count) : 0;
    const l4AvgTackles = l4Count > 0 ? Math.round((l4Tackles / l4Count) * 10) / 10 : 0;
    const l4FormGuide = last4
      .map(
        (m) =>
          m.result || (m.homeScore > m.awayScore ? 'W' : m.homeScore === m.awayScore ? 'D' : 'L'),
      )
      .reverse();

    // The "Game Summary (Last 4 Matches)" header must use the SAME 4 matches for every metric
    const avgPassAccuracy = l4AvgPassAcc;
    const avgTackles = l4AvgTackles;
    const avgMatchRating = l4AvgRating;
    const formGuide = l4FormGuide;

    // Career-wide averages (all finalized matches), exposed separately under careerTotals
    const careerAvgPassAccuracy = totalMatches > 0 ? Math.round(totalPassAccSum / totalMatches) : 0;
    const careerAvgTackles =
      totalMatches > 0 ? Math.round((totalTackles / totalMatches) * 10) / 10 : 0;
    const careerAvgRating =
      totalMatches > 0 ? Math.round((sumNormalizedRatings / totalMatches) * 10) / 100 : 0;

    const extractGKStats = (match: any) => {
      const eventsArr: Array<{ eventId: string; count: number }> = match.events || [];
      const counts: Record<string, number> = {};
      for (const ev of eventsArr) {
        if (ev?.eventId) counts[ev.eventId] = (counts[ev.eventId] || 0) + (Number(ev.count) || 0);
      }
      const saves = (counts['save'] || 0) + (counts['save_1v1'] || 0);
      const bigSaves = counts['big_save'] || 0;
      const goodPass = counts['distribution_completed'] || 0;
      const badPass = counts['distribution_failed'] || 0;
      const goalsConceded = counts['goal_conceded'] || 0;
      const cleanSheet = counts['clean_sheet'] || (goalsConceded === 0 && saves > 0 ? 1 : 0);
      return { saves, bigSaves, goodPass, badPass, goalsConceded, cleanSheet };
    };

    const recentMatches = playedMatches.slice(0, 4).map((match) => {
      const r = match.coachReview?.coachRating ?? match.playerRating ?? 0;
      const r10 = r > 10 ? Math.round((r / 10) * 10) / 10 : Math.round(r * 10) / 10;
      const r100 = r <= 10 ? Math.round(r * 10) : Math.round(r);

      let catRatings = match.categoryRatings;
      if (catRatings instanceof Map) {
        catRatings = Object.fromEntries(catRatings);
      } else if (!catRatings && match.categoryScores) {
        const scores =
          match.categoryScores instanceof Map
            ? Object.fromEntries(match.categoryScores)
            : match.categoryScores;
        catRatings = {};
        for (const [k, v] of Object.entries(scores)) {
          catRatings[k] = Math.min(100, Math.max(0, Math.round(50 + (Number(v) || 0))));
        }
      }

      const homeTeam =
        match.homeTeam ||
        match.playerInfo?.clubName ||
        aggregatedProfile.currentClub ||
        'FC Barcelona';
      const awayTeam =
        match.awayTeam && match.awayTeam !== 'Opponent'
          ? match.awayTeam
          : match.gameType || 'Opponent';
      const homeScore = match.homeScore ?? 0;
      const awayScore = match.awayScore ?? 0;
      const result =
        match.result || (homeScore > awayScore ? 'W' : homeScore === awayScore ? 'D' : 'L');
      const passAcc = match.passAccuracy ?? 0;

      let dateStr = '2024-01-15';
      const rawDate = match.matchDate || match.gameDate;
      if (rawDate) {
        try {
          dateStr = new Date(rawDate).toISOString().split('T')[0];
        } catch {
          dateStr = String(rawDate);
        }
      }

      const minutesFormatted =
        match.matchDuration ||
        (match.minutesPlayed
          ? `${String(Math.floor(match.minutesPlayed)).padStart(2, '0')}:00`
          : '00:00');

      const gkStats = extractGKStats(match);

      return {
        _id: match._id,
        title: awayTeam.toLowerCase().startsWith('vs') ? awayTeam : `vs ${awayTeam}`,
        date: dateStr,
        gameType: match.gameType || match.leagueType || 'FRIENDLY LEAGUE',
        isVerified: Boolean(
          match.isProfessionallyVerified ||
          (match.reportCompletionType === 'COACH' && match.coachReview?.status === 'COMPLETED'),
        ),
        isProfessionallyVerified: Boolean(
          match.isProfessionallyVerified ||
          (match.reportCompletionType === 'COACH' && match.coachReview?.status === 'COMPLETED'),
        ),
        authorName:
          match.authorName ||
          (match.reportCompletionType === 'PARENT'
            ? 'Parent'
            : match.reportCompletionType === 'COACH'
              ? match.coachReview?.coachName || 'Coach'
              : 'Player'),
        authorRole: match.authorRole || match.reportCompletionType || 'SELF',
        reportCompletionType: match.reportCompletionType || 'SELF',
        verificationBadge:
          match.isProfessionallyVerified ||
          (match.reportCompletionType === 'COACH' && match.coachReview?.status === 'COMPLETED')
            ? 'PROFESSIONALLY_VERIFIED'
            : match.reportCompletionType === 'PARENT'
              ? 'PARENT_SUBMISSION'
              : 'SELF_SUBMISSION',
        rating: r10,
        homeTeam,
        awayTeam,
        homeScore,
        awayScore,
        score: `${homeScore}-${awayScore}`,
        matchResult: `${homeTeam} ${homeScore}-${awayScore} ${awayTeam}`,
        result,
        winningTeam: result === 'W' ? homeTeam : result === 'L' ? awayTeam : 'DRAW',
        location: match.gameLocation || match.location || 'London',
        goals: match.goals ?? 0,
        assists: match.assists ?? 0,
        passes: match.passes ?? 0,
        minutes: minutesFormatted,
        yellowCards: match.yellowCards ?? 0,
        redCards: match.redCards ?? 0,
        accuracy: `${passAcc}%`,
        tackles: match.tackles ?? 0,
        saves: gkStats.saves,
        bigSaves: gkStats.bigSaves,
        goodPass: gkStats.goodPass,
        badPass: gkStats.badPass,
        goalsConceded: gkStats.goalsConceded,
        cleanSheet: gkStats.cleanSheet,
        reportPdfUrl: match.reportPdfUrl || null,
        playerInfo: match.playerInfo || null,
        coachReview: match.coachReview || null,
        stats: match.stats || {},
        accurateShots: match.accurateShots || [],
        accurateAssists: match.accurateAssists || [],
        interpretation: match.interpretation || getInterpretationScore(r100),
        categoryRatings: catRatings || {
          Attack: 50,
          Passing: 50,
          Possession: 50,
          Defending: 50,
          Discipline: 50,
          Goalkeeping: 50,
        },
      };
    });

    // 7. Coach and Professional Reports mapping
    const professionalReports: any[] = aggregatedProfile.professionalReports || [];
    const mappedProfessionalReports = professionalReports.map((report) => ({
      _id: report._id,
      title: 'Requested from Coach',
      rating: report.coachRating || 'N/A',
      amount: report.coachReviewPrice ? `$${report.coachReviewPrice}` : 'FREE',
      paymentStatus: report.coachReviewPrice ? 'PAID' : 'FREE',
      date: report.matchDate,
      status:
        report.coachReviewStatus === 'PENDING'
          ? 'Pending'
          : report.coachReviewStatus === 'EVALUATED'
            ? 'Completed'
            : 'N/A',
      action: report.coachReviewStatus === 'PENDING' ? 'Waiting...' : 'View',
    }));

    const coachGameReports = matchRecords
      .filter(
        (m) =>
          (m.reportCompletionType === 'COACH' || Boolean(m.coachReview)) &&
          (m.coachReview?.paymentStatus === 'PAID' || m.coachReview?.status === 'COMPLETED'),
      )
      .map((m) => {
        const opponent =
          m.awayTeam && m.awayTeam !== 'Opponent' ? m.awayTeam : m.gameType || 'Opponent';
        const formattedTitle = opponent.toLowerCase().startsWith('vs')
          ? `${opponent} (Coach Review)`
          : `vs ${opponent} (Coach Review)`;

        return {
          _id: m._id,
          title: formattedTitle,
          rating:
            m.coachReview?.status === 'COMPLETED'
              ? m.coachReview?.coachRating || m.playerRating
              : 'N/A',
          coachName: m.coachReview?.coachName || 'Coach',
          coachFeedback: m.coachReview?.coachFeedback || '',
          amount: m.coachReview?.paymentAmount ? `$${m.coachReview.paymentAmount}` : '$3.99',
          paymentStatus: m.coachReview?.paymentStatus || 'UNPAID',
          date: m.matchDate || m.gameDate,
          status:
            m.coachReview?.status === 'COMPLETED'
              ? 'Completed'
              : m.coachReview?.paymentStatus === 'PAID'
                ? 'Pending'
                : 'Awaiting Payment',
          action: m.coachReview?.status === 'COMPLETED' ? 'View' : 'Waiting...',
        };
      });

    const allProfessionalReports = [...mappedProfessionalReports, ...coachGameReports];

    // Minimalistic array for the "NEW GAME REPORTS" UI card
    const newGameReports: { title: string; rating: number }[] = matchRecords
      .filter((m) => {
        // Only paid or completed match reports can ever appear on the Player CV
        return m.coachReview?.paymentStatus === 'PAID' || m.coachReview?.status === 'COMPLETED';
      })
      .map((m) => {
        const opponent =
          m.awayTeam && m.awayTeam !== 'Opponent' ? m.awayTeam : m.gameType || 'Opponent';
        const title = opponent.toLowerCase().startsWith('vs') ? opponent : `vs ${opponent}`;

        const rawRating: any =
          m.coachReview?.status === 'COMPLETED'
            ? (m.coachReview?.coachRating ?? m.playerRating)
            : m.playerRating;

        let rating = 6.0;
        if (rawRating !== undefined && rawRating !== null && !isNaN(Number(rawRating))) {
          const num = Number(rawRating);
          if (num > 10) {
            rating = Math.round((num / 10) * 10) / 10;
          } else if (num > 0) {
            rating = Math.round(num * 10) / 10;
          }
        }

        return {
          title,
          rating,
        };
      });

    if (
      aggregatedProfile.professionalReports &&
      Array.isArray(aggregatedProfile.professionalReports)
    ) {
      for (const r of aggregatedProfile.professionalReports) {
        if (r.coachRating) {
          const num = Number(r.coachRating);
          const rating = num > 10 ? Math.round((num / 10) * 10) / 10 : Math.round(num * 10) / 10;
          const opp = r.opponent || r.awayTeam || r.matchTitle || 'Opponent';
          newGameReports.push({
            title: opp.toLowerCase().startsWith('vs') ? opp : `vs ${opp}`,
            rating,
          });
        }
      }
    }

    // 8. Player Evaluation and Market Value
    const userObj = aggregatedProfile.user || {};
    const userPhone = userObj.phone || '';
    const userEmail = userObj.email || '';
    const profileViews = aggregatedProfile.profileViews ?? 0;
    const favLikes = aggregatedProfile.favouriteLikes?.[0]?.count ?? 0;
    const academyLikes = aggregatedProfile.academyLikes?.[0]?.count ?? 0;
    const totalLikes = favLikes + academyLikes;
    const calculatedReports = totalMatches + mappedProfessionalReports.length;
    const totalReportsCount =
      aggregatedProfile.reports !== undefined &&
      aggregatedProfile.reports !== null &&
      aggregatedProfile.reports > 0
        ? aggregatedProfile.reports
        : calculatedReports;

    const overallRating = aggregatedProfile.overallRating ?? 50;
    const overallInterpretation = getInterpretationScore(overallRating);

    const profileObj = { ...aggregatedProfile };
    delete profileObj.reports;
    delete profileObj.totalReports;
    delete profileObj.user;
    delete profileObj.attributesDoc;
    delete profileObj.fifaCardDoc;
    delete profileObj.matchRecords;
    delete profileObj.professionalReports;

    const academyName =
      aggregatedProfile.academyDoc?.name ||
      aggregatedProfile.academy ||
      aggregatedProfile.academyName ||
      '';
    const academyId =
      aggregatedProfile.academyId ||
      aggregatedProfile.academyDoc?._id ||
      aggregatedProfile.teamDoc?.academyId ||
      null;
    const academyLogo = aggregatedProfile.academyDoc?.logo || '';
    const hasAcademy = Boolean(academyName && academyName.trim());

    const coachEvaluationsList = (aggregatedProfile.coachEvaluations || []).map((ev: any) => ({
      _id: ev._id,
      evaluationDate: ev.evaluationDate || ev.createdAt,
      status: ev.status || 'EVALUATED',
      overallRating: ev.overallRating || 0,
      technicalScore: ev.technicalScore || 0,
      physicalScore: ev.physicalScore || 0,
      mentalScore: ev.mentalScore || 0,
      techniques:
        ev.techniques instanceof Map ? Object.fromEntries(ev.techniques) : ev.techniques || {},
      characteristics:
        ev.characteristics instanceof Map
          ? Object.fromEntries(ev.characteristics)
          : ev.characteristics || {},
      physical: ev.physical instanceof Map ? Object.fromEntries(ev.physical) : ev.physical || {},
      coachFeedback: ev.coachFeedback || ev.notes || '',
      nextEvaluationDue: ev.nextEvaluationDue || null,
    }));
    const latestCoachEvaluation = coachEvaluationsList[0] || null;

    const rawAgentStatus =
      aggregatedProfile.agentStatus ||
      aggregatedProfile.playerEvaluation?.agentStatus ||
      'UNREPRESENTED';
    const normAgent = String(rawAgentStatus).toUpperCase();
    const hasAgent = normAgent.includes('REPRESENTED') && !normAgent.includes('UNREPRESENTED');

    const rawClubStatus =
      aggregatedProfile.clubStatus ||
      aggregatedProfile.playerEvaluation?.clubStatus ||
      (hasAcademy ? 'SIGNED' : 'WITHOUT_CLUB');
    const normClub = String(rawClubStatus).toUpperCase();
    const hasClub =
      (normClub.includes('SIGNED') ||
        Boolean(aggregatedProfile.currentClub && aggregatedProfile.currentClub.trim()) ||
        hasAcademy) &&
      !normClub.includes('WITHOUT');

    const currentClub = aggregatedProfile.currentClub || (hasAcademy ? academyName : '');

    const canSpecifyMarketValue = hasAgent || hasClub;
    const marketValNumber = canSpecifyMarketValue ? Number(aggregatedProfile.marketValue ?? 0) : 0;
    const mvObj = formatMarketValue(marketValNumber);

    const playerEvaluation = {
      agentStatus: hasAgent ? 'REPRESENTED' : 'UNREPRESENTED',
      agentStatusLabel: hasAgent ? 'Represented by an agent' : 'Unrepresented (no agent)',
      hasAgent,
      agentName: aggregatedProfile.agentName || aggregatedProfile.playerEvaluation?.agentName || '',
      agencyName:
        aggregatedProfile.agencyName || aggregatedProfile.playerEvaluation?.agencyName || '',
      clubStatus: hasClub ? 'SIGNED' : 'WITHOUT_CLUB',
      clubStatusLabel: hasClub
        ? hasAcademy
          ? `Registered with ${academyName}`
          : 'Signed to a club'
        : 'Without a club',
      hasClub,
      currentClub,
      academy: academyName,
      academyId,
      contractUntil: aggregatedProfile.contractUntil || null,
      marketValue: marketValNumber,
      marketValueFormatted: mvObj.formatted,
      canSpecifyMarketValue,
      overallRating: latestCoachEvaluation?.overallRating || overallRating || 0,
      lastEvaluationDate:
        latestCoachEvaluation?.evaluationDate ||
        (aggregatedProfile.playerEvaluation as any)?.lastEvaluationDate ||
        null,
      latestEvaluation: latestCoachEvaluation,
    };

    // 9. FIFA Card Face Stats and Strength
    const fifaDoc = aggregatedProfile.fifaCardDoc || {};
    const defaultStat = overallRating || 0;
    const pacScore =
      fifaDoc.pac ??
      (rawAttrDoc.acceleration !== undefined || rawAttrDoc.sprintSpeed !== undefined
        ? Math.round(
            (Number(rawAttrDoc.acceleration ?? 0) + Number(rawAttrDoc.sprintSpeed ?? 0)) / 2,
          )
        : defaultStat);
    const shoScore =
      fifaDoc.sho ??
      (rawAttrDoc.finishing !== undefined ||
      rawAttrDoc.shotPower !== undefined ||
      rawAttrDoc.longShots !== undefined
        ? Math.round(
            Number(rawAttrDoc.finishing ?? 0) * 0.4 +
              Number(rawAttrDoc.shotPower ?? 0) * 0.3 +
              Number(rawAttrDoc.longShots ?? 0) * 0.3,
          )
        : defaultStat);
    const pasScore =
      fifaDoc.pas ??
      (rawAttrDoc.shortPassing !== undefined || rawAttrDoc.vision !== undefined
        ? Math.round(
            Number(rawAttrDoc.shortPassing ?? 0) * 0.4 +
              Number(rawAttrDoc.vision ?? 0) * 0.3 +
              Number(rawAttrDoc.longPassing ?? 0) * 0.2 +
              Number(rawAttrDoc.crossing ?? 0) * 0.1,
          )
        : defaultStat);
    const driScore =
      fifaDoc.dri ??
      (rawAttrDoc.dribbling !== undefined || rawAttrDoc.ballControl !== undefined
        ? Math.round(
            Number(rawAttrDoc.dribbling ?? 0) * 0.5 +
              Number(rawAttrDoc.ballControl ?? 0) * 0.3 +
              Number(rawAttrDoc.agility ?? 0) * 0.2,
          )
        : defaultStat);
    const defScore =
      fifaDoc.def ??
      (rawAttrDoc.marking !== undefined || rawAttrDoc.standingTackle !== undefined
        ? Math.round(
            Number(rawAttrDoc.marking ?? 0) * 0.35 +
              Number(rawAttrDoc.standingTackle ?? 0) * 0.35 +
              Number(rawAttrDoc.interceptions ?? 0) * 0.3,
          )
        : defaultStat);
    const phyScore =
      fifaDoc.phy ??
      (rawAttrDoc.strength !== undefined || rawAttrDoc.stamina !== undefined
        ? Math.round(
            Number(rawAttrDoc.strength ?? 0) * 0.5 +
              Number(rawAttrDoc.stamina ?? 0) * 0.3 +
              Number(rawAttrDoc.jumping ?? 0) * 0.2,
          )
        : defaultStat);
    const headingScoreVal = headingScore || defaultStat;

    const isGK =
      String(aggregatedProfile.position).toUpperCase().includes('GK') ||
      String(aggregatedProfile.position).toUpperCase().includes('GOAL');

    const strength = {
      pace: pacScore,
      shooting: shoScore,
      passing: pasScore,
      dribbling: driScore,
      defending: defScore,
      physical: phyScore,
      heading: headingScoreVal,
      ...(isGK
        ? {
            reflexes: driScore,
            handling: shoScore,
            positioning: phyScore,
            speed: defScore,
            diving: pacScore,
            kicking: pasScore,
            communication: headingScoreVal,
          }
        : {}),
      items: isGK
        ? [
            { key: 'reflexes', label: 'REFLEXES', value: driScore },
            { key: 'handling', label: 'HANDLING', value: shoScore },
            { key: 'positioning', label: 'POSITIONING', value: phyScore },
            { key: 'speed', label: 'SPEED', value: defScore },
            { key: 'diving', label: 'DIVING', value: pacScore },
            { key: 'kicking', label: 'KICKING', value: pasScore },
            { key: 'communication', label: 'COMMUNICATION', value: headingScoreVal },
          ]
        : [
            { key: 'pace', label: 'PACE', value: pacScore },
            { key: 'shooting', label: 'SHOOTING', value: shoScore },
            { key: 'passing', label: 'PASSING', value: pasScore },
            { key: 'dribbling', label: 'DRIBBLING', value: driScore },
            { key: 'defending', label: 'DEFENDING', value: defScore },
            { key: 'physical', label: 'PHYSICAL', value: phyScore },
            { key: 'heading', label: 'HEADING', value: headingScoreVal },
          ],
    };

    const cleanCardImageForCard =
      aggregatedProfile.cardImage && !aggregatedProfile.cardImage.includes('da1uxchgo')
        ? aggregatedProfile.cardImage
        : aggregatedProfile.cardPhoto && !aggregatedProfile.cardPhoto.includes('da1uxchgo')
          ? aggregatedProfile.cardPhoto
          : aggregatedProfile.profileImage && !aggregatedProfile.profileImage.includes('da1uxchgo')
            ? aggregatedProfile.profileImage
            : aggregatedProfile.user?.avatar && !aggregatedProfile.user.avatar.includes('da1uxchgo')
              ? aggregatedProfile.user.avatar
              : '';

    // The club marked current in the career timeline is the one shown on the card/profile
    const currentClubEntry = (aggregatedProfile.clubHistory || []).find((c: any) => c.isCurrent);
    const cardClubName = currentClubEntry?.clubName || currentClub || '';
    const cardClubLogo = currentClubEntry?.logoUrl || aggregatedProfile.clubLogo || '';

    const fifaCardStats = {
      overallRating,
      currentClub: cardClubName,
      clubLogo: cardClubLogo,
      position: formatCardPosition(aggregatedProfile.position || ''),
      pac: pacScore,
      sho: shoScore,
      pas: pasScore,
      dri: driScore,
      def: defScore,
      phy: phyScore,
      heading: headingScoreVal,
      isGoalkeeper: isGK,
      div: isGK ? pacScore : undefined,
      han: isGK ? shoScore : undefined,
      kic: isGK ? pasScore : undefined,
      ref: isGK ? driScore : undefined,
      spd: isGK ? defScore : undefined,
      spe: isGK ? defScore : undefined,
      pos: isGK ? phyScore : undefined,
      cardImage: cleanCardImageForCard,
      cardPhoto: cleanCardImageForCard,
    };

    const hasAttributes = Boolean(aggregatedProfile.attributesDoc);
    const galleryVideosCount = Array.isArray(aggregatedProfile.mediaGallery)
      ? aggregatedProfile.mediaGallery.filter((m: any) => m.mediaType === 'VIDEO').length
      : 0;
    const galleryPhotosCount = Array.isArray(aggregatedProfile.mediaGallery)
      ? aggregatedProfile.mediaGallery.filter((m: any) => m.mediaType === 'IMAGE').length
      : 0;
    const videoCount =
      (aggregatedProfile.highlightVideo ? 1 : 0) +
      galleryVideosCount +
      (Array.isArray(aggregatedProfile.videos) ? aggregatedProfile.videos.length : 0);
    const photoCount =
      (aggregatedProfile.profileImage ? 1 : 0) +
      galleryPhotosCount +
      (Array.isArray(aggregatedProfile.photos) ? aggregatedProfile.photos.length : 0);

    const completionPercentage = computeProfileCompletion(
      aggregatedProfile,
      hasAttributes,
      videoCount > 0,
    );

    const threeMonthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const isUpdatedRecently =
      !aggregatedProfile.updatedAt || new Date(aggregatedProfile.updatedAt) >= threeMonthsAgo;
    // A coach validation counts for the tier only while it is active (1 year from verifiedAt)
    const isCoachValidated = isCoachValidationActive(aggregatedProfile);
    const revalidation = getRevalidationStatus(aggregatedProfile);

    const { cvTier: autoTier, tierChecklist } = computePlayerCardTier({
      completion: completionPercentage,
      overallRating,
      matchCount: totalMatches,
      videoCount,
      photoCount,
      isUpdatedRecently,
      isCoachValidated,
    });

    // 9b. Calculate accurate age from dateOfBirth if available
    let accurateAge = aggregatedProfile.age;
    if (aggregatedProfile.dateOfBirth) {
      const dobDate = new Date(aggregatedProfile.dateOfBirth);
      if (!isNaN(dobDate.getTime())) {
        const today = new Date();
        let calculatedAge = today.getFullYear() - dobDate.getFullYear();
        const m = today.getMonth() - dobDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < dobDate.getDate())) {
          calculatedAge--;
        }
        accurateAge = Math.max(0, calculatedAge);
      }
    }

    const updatesToPersist: Record<string, any> = {};
    if (
      aggregatedProfile.cvTier !== autoTier ||
      aggregatedProfile.profileCompletion !== completionPercentage
    ) {
      updatesToPersist.cvTier = autoTier;
      updatesToPersist.profileCompletion = completionPercentage;
    }
    if (aggregatedProfile.dateOfBirth && aggregatedProfile.age !== accurateAge) {
      updatesToPersist.age = accurateAge;
    }
    if (totalLikes !== (aggregatedProfile.totalLikes ?? 0)) {
      updatesToPersist.totalLikes = totalLikes;
    }
    if (Object.keys(updatesToPersist).length > 0) {
      PlayerProfile.updateOne({ _id: aggregatedProfile._id }, updatesToPersist)
        .exec()
        .catch(() => {});
    }

    const cleanCover =
      aggregatedProfile.coverPhoto && !aggregatedProfile.coverPhoto.includes('da1uxchgo')
        ? aggregatedProfile.coverPhoto
        : aggregatedProfile.coverImage && !aggregatedProfile.coverImage.includes('da1uxchgo')
          ? aggregatedProfile.coverImage
          : aggregatedProfile.user?.coverPhoto &&
              !aggregatedProfile.user.coverPhoto.includes('da1uxchgo')
            ? aggregatedProfile.user.coverPhoto
            : '';

    const cleanAvatar =
      aggregatedProfile.profileImage && !aggregatedProfile.profileImage.includes('da1uxchgo')
        ? aggregatedProfile.profileImage
        : aggregatedProfile.user?.avatar && !aggregatedProfile.user.avatar.includes('da1uxchgo')
          ? aggregatedProfile.user.avatar
          : '';

    const cleanCardImage = cleanCardImageForCard;

    // 10. Assemble complete final profile
    const finalProfile = {
      ...profileObj,
      playerId: aggregatedProfile._id,
      coverPhoto: cleanCover,
      coverImage: cleanCover,
      profileImage: cleanAvatar,
      cardImage: cleanCardImage || cleanAvatar,
      cardPhoto: cleanCardImage || cleanAvatar,
      cardPosition: formatCardPosition(aggregatedProfile.position || 'Forward'),
      totalLikes,
      profileViews,
      age: accurateAge,
      cvTier: autoTier,
      profileCompletion: completionPercentage,
      completionPercentage,
      tierStatus: {
        currentTier: autoTier,
        profileCompletion: completionPercentage,
        completionPercentage,
        checklist: tierChecklist,
        label:
          autoTier === 'GOLD'
            ? 'GOLD TIER UNLOCKED — ALL SECTIONS VERIFIED'
            : 'COMPLETE ALL SECTIONS TO UNLOCK GOLD TIER STATUS',
        // Re-validation button: driven by payment + validity state (see cv-validation-rules)
        canRequestRevalidation: revalidation.canRequestRevalidation,
        revalidationState: revalidation.state,
        revalidationAction: revalidation.action,
        requiresPayment: revalidation.requiresPayment,
        validationValidUntil: revalidation.validUntil,
      },
      revalidation,
      agentStatus: playerEvaluation.agentStatus,
      clubStatus: playerEvaluation.clubStatus,
      playerEvaluation,
      academy: academyName,
      academyId,
      academyDetails: hasAcademy
        ? {
            _id: academyId,
            name: academyName,
            logo: academyLogo,
            city: aggregatedProfile.academyDoc?.city || '',
            country: aggregatedProfile.academyDoc?.country || '',
          }
        : null,
      team: aggregatedProfile.teamDoc
        ? {
            _id: aggregatedProfile.teamDoc._id,
            teamName: aggregatedProfile.teamDoc.teamName,
            ageGroup: aggregatedProfile.teamDoc.ageGroup || '',
          }
        : null,
      teamId: aggregatedProfile.teamId || aggregatedProfile.teamDoc?._id || null,
      teamName: aggregatedProfile.teamDoc?.teamName || '',
      coachEvaluations: coachEvaluationsList,
      latestCoachEvaluation,
      marketValue: marketValNumber,
      marketValueFormatted: mvObj.formatted,
      phone: userPhone,
      email: userEmail,
      overallRating,
      positionOverall,
      interpretation: overallInterpretation,
      preferredFoot: prefFoot,
      rightFootDominance: rightFoot,
      leftFootDominance: leftFoot,
      footDonut,
      website: aggregatedProfile.website || '',
      playerStyles: aggregatedProfile.playerStyles || [],
      languages: aggregatedProfile.languages || [],
      accomplishments: aggregatedProfile.accomplishments || [],
      currentClub: cardClubName,
      clubLogo: cardClubLogo,
      clubHistory: (aggregatedProfile.clubHistory || []).map((c: any) => {
        let from = c.from;
        let to = c.to;
        if (!from && !to && c.period && c.period.includes('-')) {
          const parts = c.period.split('-').map((s: string) => s.trim());
          from = parts[0] || '';
          to = parts[1] || '';
        }
        return {
          _id: c._id,
          clubName: c.clubName,
          logoUrl: c.logoUrl,
          from: from || undefined,
          to: to || undefined,
          period: c.period || `${from || ''} - ${to || ''}`,
          isCurrent: Boolean(c.isCurrent),
        };
      }),
      positionMap: aggregatedProfile.positionMap || [],
      futsalMap: aggregatedProfile.futsalMap || [],
      transferStatus: aggregatedProfile.transferStatus || {
        status: 'Active',
        contractUntil: aggregatedProfile.contractUntil || null,
        agentName: '',
        agencyName: '',
      },
      coachVerification: {
        ...(aggregatedProfile.coachVerification?.toObject
          ? aggregatedProfile.coachVerification.toObject()
          : aggregatedProfile.coachVerification || {}),
        isVerified: Boolean(
          aggregatedProfile.isVerifiedByCoach || aggregatedProfile.coachVerification?.isVerified,
        ),
        coachName:
          aggregatedProfile.coachVerification?.coachName ||
          aggregatedProfile.verifyingCoachName ||
          '',
        licenseNumber:
          aggregatedProfile.coachVerification?.licenseNumber ||
          aggregatedProfile.verifyingCoachLicense ||
          '',
        clubManaged: aggregatedProfile.coachVerification?.clubManaged || '',
        verifiedAt: aggregatedProfile.coachVerification?.verifiedAt || null,
        validUntil: revalidation.validUntil,
        isActive: revalidation.isValidationActive,
        isExpired: revalidation.state === 'EXPIRED',
        // paid request whose coach left their academy → player must pick a new coach (no new charge)
        needsCoachReassignment:
          aggregatedProfile.coachVerification?.validationPaymentStatus === 'PAID' &&
          !aggregatedProfile.coachVerification?.coachId,
      },
      perceptionMetrics: {
        spaceAwareness: {
          score: aggregatedProfile.perceptionMetrics?.spaceAwareness?.score ?? 92,
          trend: aggregatedProfile.perceptionMetrics?.spaceAwareness?.trend ?? 3,
          grade:
            aggregatedProfile.perceptionMetrics?.spaceAwareness?.grade ||
            calculateMetricGrade(aggregatedProfile.perceptionMetrics?.spaceAwareness?.score ?? 92),
        },
        opponentReading: {
          score: aggregatedProfile.perceptionMetrics?.opponentReading?.score ?? 88,
          trend: aggregatedProfile.perceptionMetrics?.opponentReading?.trend ?? 5,
          grade:
            aggregatedProfile.perceptionMetrics?.opponentReading?.grade ||
            calculateMetricGrade(aggregatedProfile.perceptionMetrics?.opponentReading?.score ?? 88),
        },
        gameFlowUnderstanding: {
          score: aggregatedProfile.perceptionMetrics?.gameFlowUnderstanding?.score ?? 85,
          trend: aggregatedProfile.perceptionMetrics?.gameFlowUnderstanding?.trend ?? 2,
          grade:
            aggregatedProfile.perceptionMetrics?.gameFlowUnderstanding?.grade ||
            calculateMetricGrade(
              aggregatedProfile.perceptionMetrics?.gameFlowUnderstanding?.score ?? 85,
            ),
        },
        pressureHandling: {
          score: aggregatedProfile.perceptionMetrics?.pressureHandling?.score ?? 90,
          trend: aggregatedProfile.perceptionMetrics?.pressureHandling?.trend ?? 4,
          grade:
            aggregatedProfile.perceptionMetrics?.pressureHandling?.grade ||
            calculateMetricGrade(
              aggregatedProfile.perceptionMetrics?.pressureHandling?.score ?? 90,
            ),
        },
      },
      visionMetrics: {
        peripheralVision: {
          score: aggregatedProfile.visionMetrics?.peripheralVision?.score ?? 87,
          trend: aggregatedProfile.visionMetrics?.peripheralVision?.trend ?? 3,
          grade:
            aggregatedProfile.visionMetrics?.peripheralVision?.grade ||
            calculateMetricGrade(aggregatedProfile.visionMetrics?.peripheralVision?.score ?? 87),
        },
        focusControl: {
          score: aggregatedProfile.visionMetrics?.focusControl?.score ?? 85,
          trend: aggregatedProfile.visionMetrics?.focusControl?.trend ?? 2,
          grade:
            aggregatedProfile.visionMetrics?.focusControl?.grade ||
            calculateMetricGrade(aggregatedProfile.visionMetrics?.focusControl?.score ?? 85),
        },
        patternRecognition: {
          score: aggregatedProfile.visionMetrics?.patternRecognition?.score ?? 89,
          trend: aggregatedProfile.visionMetrics?.patternRecognition?.trend ?? 4,
          grade:
            aggregatedProfile.visionMetrics?.patternRecognition?.grade ||
            calculateMetricGrade(aggregatedProfile.visionMetrics?.patternRecognition?.score ?? 89),
        },
        decisionSpeed: {
          score: aggregatedProfile.visionMetrics?.decisionSpeed?.score ?? 91,
          trend: aggregatedProfile.visionMetrics?.decisionSpeed?.trend ?? 5,
          grade:
            aggregatedProfile.visionMetrics?.decisionSpeed?.grade ||
            calculateMetricGrade(aggregatedProfile.visionMetrics?.decisionSpeed?.score ?? 91),
        },
        visualAcuity: {
          score: aggregatedProfile.visionMetrics?.visualAcuity?.score ?? 86,
          trend: aggregatedProfile.visionMetrics?.visualAcuity?.trend ?? 1,
          grade:
            aggregatedProfile.visionMetrics?.visualAcuity?.grade ||
            calculateMetricGrade(aggregatedProfile.visionMetrics?.visualAcuity?.score ?? 86),
        },
        ...(aggregatedProfile.visionMetrics?.visionField
          ? { visionField: aggregatedProfile.visionMetrics.visionField }
          : {}),
        ...(aggregatedProfile.visionMetrics?.targetFinding
          ? { targetFinding: aggregatedProfile.visionMetrics.targetFinding }
          : {}),
      },
      overviewStats: {
        profileViews,
        totalLikes,
        reports: totalReportsCount,
      },
      totalReports: totalReportsCount,
      performanceAnalytics,
      analysisOfPlayerAttributes,
      attributes: formattedAttributes,
      categoryAverages,
      skillsDonutScore,
      keyAttributes,
      positionalCoefficients: positionalCoefficientsList,
      strength,
      fifaCardStats,
      performanceStats: {
        matches: totalMatches,
        goals: totalGoals,
        assists: totalAssists,
        reports: totalReportsCount,
      },
      matchSummary: {
        totalMatches,
        averageRating: avgMatchRating,
        avgMatchRating,
        last4Count: l4Count,
        totalGoals: l4Goals,
        totalAssists: l4Assists,
        totalPasses: l4Passes,
        avgPassAccuracy:
          typeof avgPassAccuracy === 'number' ? `${avgPassAccuracy}%` : avgPassAccuracy,
        averagePassAccuracy:
          typeof avgPassAccuracy === 'number' ? `${avgPassAccuracy}%` : avgPassAccuracy,
        avgPassAccuracyNum:
          typeof avgPassAccuracy === 'number'
            ? avgPassAccuracy
            : parseInt(String(avgPassAccuracy), 10) || 0,
        avgTackles,
        averageTackles: avgTackles,
        wins: l4Wins,
        draws: l4Draws,
        losses: l4Losses,
        formGuide,
        careerTotals: {
          totalMatches,
          totalGoals,
          totalAssists,
          totalPasses,
          averageRating: careerAvgRating,
          avgPassAccuracy: careerAvgPassAccuracy,
          avgTackles: careerAvgTackles,
          wins,
          draws,
          losses,
          totalSaves,
          totalBigSaves,
          totalGoodPass,
          totalBadPass,
          totalGoalsConceded,
          totalCleanSheets,
        },
      },
      recentMatches,
      newGameReports: newGameReports.slice(0, 4),
      professionalReports: allProfessionalReports,
      certificates: aggregatedProfile.documents || [],
      mediaGallery: aggregatedProfile.mediaGallery || [],
      gallery: aggregatedProfile.mediaGallery || [],
    };

    return finalProfile;
  }
}

export const playerCvTransformerService = new PlayerCvTransformerService();
