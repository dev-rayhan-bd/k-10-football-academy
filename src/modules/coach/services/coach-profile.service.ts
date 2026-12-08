import { Types } from 'mongoose';
import { AppError } from '@/utils/AppError';
import { UserModel } from '@/modules/user/user.model';
import QueryBuilder from '@/builder/QueryBuilder';
import { deleteFromStorage } from '@/utils/fileUpload.utils';
import {
  ICoachProfile,
  ITacticalFormation,
  ICoachTestimonial,
  ALLOWED_COACH_STYLES,
} from '../coach.interface';
import { CoachProfile, TacticalFormation, CoachTestimonial } from '../coach.model';
import { coachCvService, computeCoachProfileCompletion } from './coach-cv.service';
import { coachCacheService } from './coach-cache.service';
import { Media } from '@/modules/media/media.model';

const parseIfJson = (val: any) => {
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return val;
    }
  }
  return val;
};

/**
 * No club in the career timeline is marked current any more: drop the stale current
 * club so profile and FIFA card stop showing it. A coach linked to an academy keeps it.
 */
const clearCoachCurrentClub = (profile: any) => {
  if (profile.academyId) return;
  profile.currentClub = '';
  profile.clubLogo = '';
};

export class CoachProfileService {
  async createProfile(payload: Partial<ICoachProfile>) {
    const existing = await CoachProfile.findOne({ userId: payload.userId });
    if (existing) {
      throw new AppError(400, 'Coach profile already exists for this user');
    }
    const profile = await CoachProfile.create(payload);
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);
    return profile;
  }

  async getProfileById(id: string) {
    let profile = null;
    if (Types.ObjectId.isValid(id)) {
      profile = await CoachProfile.findById(id).populate('userId', 'name email avatar phone');
      if (!profile) {
        profile = await CoachProfile.findOne({ userId: id }).populate(
          'userId',
          'name email avatar phone',
        );
      }
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const [picturesCount, videosCount, formationCount] = await Promise.all([
      Media.countDocuments({ coachId: profile._id, mediaType: 'IMAGE' }).catch(() => 0),
      Media.countDocuments({ coachId: profile._id, mediaType: 'VIDEO' }).catch(() => 0),
      TacticalFormation.countDocuments({ coachId: profile._id }).catch(() => 0),
    ]);

    const { completionPercentage, autoTier } = computeCoachProfileCompletion(
      profile,
      (profile.userId as any)?.avatar,
      picturesCount,
      videosCount,
      formationCount > 0,
    );
    if (profile.profileCompletion !== completionPercentage || profile.cvTier !== autoTier) {
      profile.profileCompletion = completionPercentage;
      profile.cvTier = autoTier;
      await CoachProfile.updateOne(
        { _id: profile._id },
        { profileCompletion: completionPercentage, cvTier: autoTier },
      );
    }

    return profile;
  }

  async getMyProfile(userId: string) {
    let profile = await CoachProfile.findOne({ userId }).populate(
      'userId',
      'name email avatar phone',
    );
    if (!profile) {
      const user = await UserModel.findById(userId);
      if (user && user.role === 'COACH') {
        profile = await CoachProfile.create({
          userId: user._id,
          fullName: user.name,
          title: '',
          coachType: 'INDIVIDUAL_COACH',
          yearsExperience: 0,
          overallRatingScore: 0,
          licenseStatus: '',
          speciality: '',
          cvTier: 'BRONZE',
          status: 'ACTIVE',
        });
        await profile.populate('userId', 'name email avatar phone');
      }
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const [picturesCount, videosCount, formationCount] = await Promise.all([
      Media.countDocuments({ coachId: profile._id, mediaType: 'IMAGE' }).catch(() => 0),
      Media.countDocuments({ coachId: profile._id, mediaType: 'VIDEO' }).catch(() => 0),
      TacticalFormation.countDocuments({ coachId: profile._id }).catch(() => 0),
    ]);

    const { completionPercentage, autoTier } = computeCoachProfileCompletion(
      profile,
      (profile.userId as any)?.avatar,
      picturesCount,
      videosCount,
      formationCount > 0,
    );
    if (profile.profileCompletion !== completionPercentage || profile.cvTier !== autoTier) {
      profile.profileCompletion = completionPercentage;
      profile.cvTier = autoTier;
      await CoachProfile.updateOne(
        { _id: profile._id },
        { profileCompletion: completionPercentage, cvTier: autoTier },
      );
    }

    return profile;
  }

  async getAcademyCoachesDropdown(query: Record<string, unknown> = {}) {
    // Only coaches who can actually take a CV validation request: approved by an academy
    // (same rule as POST /players/me/request-cv-validation). A coach merely placed on a team,
    // or with a club name, is not academy-approved.
    const filter: any = {
      isVerifiedByAcademy: true,
      academyId: { $exists: true, $ne: null },
    };

    if (query.academyId !== undefined && query.academyId !== '') {
      if (!Types.ObjectId.isValid(String(query.academyId))) {
        throw new AppError(400, 'Invalid academyId');
      }
      filter.academyId = new Types.ObjectId(String(query.academyId));
    }

    if (query.search) {
      filter.fullName = {
        $regex: String(query.search)
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        $options: 'i',
      };
    }

    const coaches = await CoachProfile.find(filter)
      .populate('academyId', 'name logo category city country')
      .populate('userId', 'name email avatar phone')
      .sort({ overallRatingScore: -1, fullName: 1 })
      .lean();

    return coaches.map((c: any) => {
      const academy = c.academyId || {};
      const user = c.userId || {};
      const license =
        typeof c.licenseStatus === 'string'
          ? c.licenseStatus
          : c.licenseStatus?.level || c.licenseStatus?.type || '';

      return {
        _id: c._id,
        id: c._id,
        coachId: c._id,
        userId: user._id || c.userId,
        name: c.fullName || user.name || '',
        fullName: c.fullName || user.name || '',
        title: c.title || '',
        avatar: c.profileImage || user.avatar || '',
        academyId: academy._id || c.academyId || null,
        academyName: academy.name || '',
        academyLogo: academy.logo || c.clubLogo || '',
        isVerifiedByAcademy: Boolean(c.isVerifiedByAcademy),
        licenseStatus: license,
        yearsExperience: c.yearsExperience || 0,
        overallRatingScore: c.overallRatingScore || 0,
      };
    });
  }

  async getAllProfiles(query: Record<string, unknown> = {}) {
    const searchableFields = [
      'fullName',
      'title',
      'currentClub',
      'birthCountry',
      'speciality',
      'cvTier',
      'status',
    ];

    const coachQuery = new QueryBuilder(
      CoachProfile.find().populate('userId', 'name email avatar phone'),
      query,
    )
      .search(searchableFields)
      .filter()
      .sort()
      .paginate()
      .fields();

    const rawData = await coachQuery.modelQuery;
    const meta = await coachQuery.countTotal();

    const data = rawData.map((doc: any) => {
      const p = doc.toObject ? doc.toObject() : doc;
      const matchesCoached = Number(p.matchesCoached || 0);
      const totalWins = Number(p.totalWins || 0);
      const losses = Number(p.losses || 0);
      const draws = Number(p.draws || 0);
      const cleanSheets = Number(p.cleanSheets || 0);
      const winRate = matchesCoached > 0 ? Math.round((totalWins / matchesCoached) * 100) : 0;

      const rawCardStats = p.cardStats || {};
      // Stored values only: the client Excel spec defines no coach card formula (missing = 0)
      const tactics = Number(p.coachProfileAnalysis?.tactics ?? 0);
      const leadership = Number(p.coachProfileAnalysis?.leadership ?? 0);
      const communication = Number(p.coachProfileAnalysis?.communication ?? 0);
      const adaptability = Number(p.coachProfileAnalysis?.adaptability ?? 0);
      const discipline = Number(p.coachProfileAnalysis?.discipline ?? 0);
      const development = Number(p.coachProfileAnalysis?.development ?? 0);

      const att = Number(rawCardStats.att ?? 0);
      const tac = Number(rawCardStats.tac ?? 0);
      const def = Number(rawCardStats.def ?? 0);
      const imp = Number(rawCardStats.imp ?? 0);
      const exp = Number(rawCardStats.exp ?? 0);
      const lea = Number(rawCardStats.lea ?? 0);
      const overallScore = Number(rawCardStats.rating ?? p.overallRatingScore ?? 0);

      const cleanCoachCardImage =
        p.cardImage && !p.cardImage.includes('da1uxchgo')
          ? p.cardImage
          : p.cardPhoto && !p.cardPhoto.includes('da1uxchgo')
            ? p.cardPhoto
            : p.profileImage && !p.profileImage.includes('da1uxchgo')
              ? p.profileImage
              : p.userId?.avatar && !p.userId.avatar.includes('da1uxchgo')
                ? p.userId.avatar
                : '';

      const coachCardStats = {
        rating: overallScore,
        overallRating: overallScore,
        position: rawCardStats.role || 'MAN',
        role: rawCardStats.role || 'MAN',
        att,
        tac,
        def,
        imp,
        exp,
        lea,
        ATT: att,
        TAC: tac,
        DEF: def,
        IMP: imp,
        EXP: exp,
        LEA: lea,
        cardImage: cleanCoachCardImage,
        cardPhoto: cleanCoachCardImage,
        matchesCoached,
        totalWins,
        losses,
        draws,
        cleanSheets,
        winRate,
        tactics,
        leadership,
        communication,
        adaptability,
        discipline,
        development,
      };

      return {
        ...p,
        rating: overallScore,
        cardImage: cleanCoachCardImage,
        cardPhoto: cleanCoachCardImage,
        cardStats: coachCardStats,
        coachCardStats,
        stats: coachCardStats,
      };
    });

    return { meta, data };
  }

  async updateProfile(identifier: string, rawPayload: any) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }

    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const payload = { ...rawPayload };

    // 1. Personal Information mapping
    const personalInfo = parseIfJson(payload.personalInformation);
    if (personalInfo && typeof personalInfo === 'object') {
      if (personalInfo.fullName !== undefined) profile.fullName = personalInfo.fullName;
      if (personalInfo.dateOfBirth !== undefined) profile.dateOfBirth = personalInfo.dateOfBirth;
      if (personalInfo.age !== undefined) profile.age = Number(personalInfo.age);
      if (personalInfo.birthCountry !== undefined) profile.birthCountry = personalInfo.birthCountry;
      if (personalInfo.birthCountryFlag !== undefined)
        profile.birthCountryFlag = personalInfo.birthCountryFlag;
      if (personalInfo.dualNationality !== undefined)
        profile.dualNationality = personalInfo.dualNationality;
      if (personalInfo.dualNationalityFlag !== undefined)
        profile.dualNationalityFlag = personalInfo.dualNationalityFlag;
    }

    // 2. Contact mapping
    const contact = parseIfJson(payload.contact);
    if (contact && typeof contact === 'object') {
      if (contact.email !== undefined) profile.email = contact.email;
      if (contact.phone !== undefined) profile.phone = contact.phone;
      if (contact.location !== undefined) profile.location = contact.location;
      if (contact.website !== undefined) profile.website = contact.website;
    }

    // 3. Season stats mapping
    const seasonStats = parseIfJson(payload.seasonStats);
    if (seasonStats && typeof seasonStats === 'object') {
      if (seasonStats.matchesCoached !== undefined)
        profile.matchesCoached = Number(seasonStats.matchesCoached);
      if (seasonStats.totalWins !== undefined) profile.totalWins = Number(seasonStats.totalWins);
      if (seasonStats.losses !== undefined) profile.losses = Number(seasonStats.losses);
      if (seasonStats.draws !== undefined) profile.draws = Number(seasonStats.draws);
      if (seasonStats.cleanSheets !== undefined)
        profile.cleanSheets = Number(seasonStats.cleanSheets);
    }

    // 4. Transfer status mapping
    const transferStatus = parseIfJson(payload.transferStatus);
    if (transferStatus && typeof transferStatus === 'object') {
      profile.transferStatus = {
        ...profile.transferStatus,
        ...transferStatus,
      };
    }

    // 4b. Card stats mapping (FIFA Manager card: ATT, TAC, DEF, IMP, EXP, LEA, role)
    const cardStats = parseIfJson(payload.cardStats);
    if (cardStats && typeof cardStats === 'object') {
      profile.cardStats = {
        ...(profile.cardStats || {}),
        ...cardStats,
      };
      profile.markModified('cardStats');
    }

    // 5. Direct root scalar fields
    const directFields = [
      'fullName',
      'title',
      'yearsExperience',
      'overallRatingScore',
      'licenseStatus',
      'speciality',
      'status',
      'cvTier',
      'coachType',
      'additionalNotes',
      'profileImage',
      'coverImage',
      'cardImage',
      'cardPhoto',
      'currentClub',
      'clubLogo',
      'dateOfBirth',
      'age',
      'birthCountry',
      'birthCountryFlag',
      'dualNationality',
      'dualNationalityFlag',
      'website',
      'phone',
      'email',
      'location',
      'validationStatus',
      'matchesCoached',
      'totalWins',
      'losses',
      'draws',
      'cleanSheets',
    ];

    for (const key of directFields) {
      if (payload[key] !== undefined) {
        (profile as any)[key] = payload[key];
      }
    }

    // Guard: Switching to CLUB_COACH requires an officially approved Academy affiliation
    if (payload.coachType === 'CLUB_COACH') {
      const isAffiliated = profile.isVerifiedByAcademy && profile.academyId;
      if (!isAffiliated) {
        throw new AppError(
          400,
          'Cannot switch to Club Coach mode without an officially approved affiliation from a registered Club or Academy.',
        );
      }
    }

    // 6. Sub-arrays
    if (payload.accomplishments !== undefined) {
      profile.accomplishments = parseIfJson(payload.accomplishments);
      profile.markModified('accomplishments');
    }
    if (payload.coachStyles !== undefined) {
      let styles = parseIfJson(payload.coachStyles);
      if (typeof styles === 'string') {
        styles = styles
          .split(',')
          .map((st: string) => st.trim())
          .filter(Boolean);
      }
      if (!Array.isArray(styles)) {
        throw new AppError(400, 'coachStyles must be an array of strings');
      }
      if (styles.length > 4) {
        throw new AppError(400, 'Maximum 4 coach styles can be selected');
      }
      for (const style of styles) {
        if (!ALLOWED_COACH_STYLES.includes(style)) {
          throw new AppError(
            400,
            `Invalid coach style: ${style}. Allowed: ${ALLOWED_COACH_STYLES.join(', ')}`,
          );
        }
      }
      profile.coachStyles = styles;
      profile.markModified('coachStyles');
    }
    if (payload.languages !== undefined) {
      profile.languages = parseIfJson(payload.languages);
      profile.markModified('languages');
    }
    if (payload.majorTrophies !== undefined) {
      profile.majorTrophies = parseIfJson(payload.majorTrophies);
      profile.markModified('majorTrophies');
    }
    if (payload.cupsPlayed !== undefined) {
      profile.cupsPlayed = parseIfJson(payload.cupsPlayed);
      profile.markModified('cupsPlayed');
    }
    if (payload.keySkills !== undefined) {
      profile.keySkills = parseIfJson(payload.keySkills);
      profile.markModified('keySkills');
    }
    if (payload.courses !== undefined) {
      profile.courses = parseIfJson(payload.courses);
      profile.markModified('courses');
    }
    if (payload.associations !== undefined) {
      profile.associations = parseIfJson(payload.associations);
      profile.markModified('associations');
    }
    if (payload.coachProfileAnalysis !== undefined) {
      profile.coachProfileAnalysis = {
        ...(profile.coachProfileAnalysis || {}),
        ...parseIfJson(payload.coachProfileAnalysis),
      };
      profile.markModified('coachProfileAnalysis');
    }
    if (payload.tournamentStats !== undefined) {
      profile.tournamentStats = {
        ...(profile.tournamentStats || {}),
        ...parseIfJson(payload.tournamentStats),
      };
      profile.markModified('tournamentStats');
    }
    if (payload.trophiesTable !== undefined) {
      profile.trophiesTable = parseIfJson(payload.trophiesTable);
      profile.markModified('trophiesTable');
    }
    if (payload.clubHistory !== undefined) {
      const history = parseIfJson(payload.clubHistory);
      if (Array.isArray(history)) {
        if (payload.clubLogosByIndex && typeof payload.clubLogosByIndex === 'object') {
          for (const [idxStr, logoUrl] of Object.entries(payload.clubLogosByIndex)) {
            const idx = parseInt(idxStr, 10);
            if (history[idx]) {
              history[idx].logoUrl = logoUrl as string;
            }
          }
        }
        if (Array.isArray(payload.clubLogosList)) {
          payload.clubLogosList.forEach((logoUrl: string, idx: number) => {
            if (history[idx]) {
              history[idx].logoUrl = logoUrl;
            }
          });
        }
        profile.clubHistory = history;
        profile.markModified('clubHistory');

        const current = history.find((c: any) => c.isCurrent);
        if (current) {
          profile.currentClub = current.clubName;
          if (current.logoUrl) profile.clubLogo = current.logoUrl;
        } else {
          clearCoachCurrentClub(profile);
        }
      }
    }

    // 7. Single club item addition helper
    if (payload.addClub) {
      const newClub = parseIfJson(payload.addClub);
      if (newClub && typeof newClub === 'object') {
        if (!profile.clubHistory) profile.clubHistory = [];
        const item = {
          _id: new Types.ObjectId(),
          clubName: newClub.clubName || 'Club',
          role: newClub.role || 'Head Coach',
          period: newClub.period || '2020 - Present',
          startYear: newClub.startYear,
          endYear: newClub.endYear,
          isCurrent: newClub.isCurrent ?? false,
          logoUrl: newClub.logoUrl || payload.clubLogo,
        };
        if (item.isCurrent) {
          profile.clubHistory.forEach((c) => (c.isCurrent = false));
          profile.currentClub = item.clubName;
          if (item.logoUrl) profile.clubLogo = item.logoUrl;
        }
        profile.clubHistory.push(item as any);
        profile.markModified('clubHistory');
      }
    }

    // 8. Top 3 Formations handling directly inside PATCH
    if (payload.formations !== undefined) {
      const formationsList = parseIfJson(payload.formations);
      if (Array.isArray(formationsList)) {
        for (const f of formationsList) {
          if (f.formationSlot) {
            await TacticalFormation.findOneAndUpdate(
              { coachId: profile._id, formationSlot: f.formationSlot },
              {
                coachId: profile._id,
                formationSlot: f.formationSlot,
                formationName: `FORMATION ${f.formationSlot}`,
                positionsJson:
                  typeof f.positionsJson === 'string'
                    ? f.positionsJson
                    : JSON.stringify(f.positions || f.positionsJson || []),
              },
              { upsert: true, new: true },
            );
          }
        }
      }
    }

    const formationCount = await TacticalFormation.countDocuments({ coachId: profile._id });
    const { completionPercentage, autoTier } = computeCoachProfileCompletion(
      {
        ...profile.toObject(),
        formations: formationCount > 0 ? [1] : [],
      },
      undefined,
    );
    profile.profileCompletion = completionPercentage;
    profile.cvTier = autoTier;

    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    // Return the updated full CV so the frontend UI updates immediately
    return coachCvService.getCoachCV(profile._id.toString());
  }

  async updateMyProfile(userId: string, payload: any) {
    return this.updateProfile(userId, payload);
  }

  async requestRevalidation(identifier: string) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }
    profile.revalidationRequested = true;
    profile.revalidationRequestedAt = new Date();
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      revalidationRequested: true,
      message: 'Re-validation request submitted successfully',
    };
  }

  async addClub(identifier: string, payload: any) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    if (!profile.clubHistory) profile.clubHistory = [];
    if (profile.clubHistory.length >= 6) {
      throw new AppError(400, 'Maximum 6 clubs allowed in career timeline');
    }

    const clubName = payload.clubName || payload.name || payload.club;
    if (!clubName) {
      throw new AppError(400, 'Club name is required');
    }

    const fromStr = payload.from !== undefined ? String(payload.from) : '';
    const toStr = payload.to !== undefined ? String(payload.to) : '';
    let isCurrent = payload.isCurrent;
    if (typeof isCurrent === 'string') {
      isCurrent = isCurrent.toLowerCase() === 'true';
    }
    if (toStr.toLowerCase() === 'present') {
      isCurrent = true;
    }

    let period = payload.period || payload.years || payload.duration;
    if (!period && (fromStr || toStr)) {
      period = `${fromStr || ''} - ${toStr || 'Present'}`;
    }

    const newClubItem = {
      _id: new Types.ObjectId(),
      clubName,
      role: payload.role || payload.position || 'Coach',
      from: fromStr || undefined,
      to: toStr || undefined,
      period: period || '2020 - Present',
      startYear: payload.startYear,
      endYear: payload.endYear,
      isCurrent: Boolean(isCurrent),
      logoUrl: payload.logoUrl || payload.clubLogo || '',
    };

    if (newClubItem.isCurrent) {
      profile.clubHistory.forEach((c: any) => {
        c.isCurrent = false;
        if (c.to && String(c.to).toLowerCase() === 'present') {
          c.to = newClubItem.from || String(new Date().getFullYear());
          c.period = `${c.from || ''} - ${c.to}`;
        }
      });
      profile.currentClub = newClubItem.clubName;
      if (newClubItem.logoUrl) {
        profile.clubLogo = newClubItem.logoUrl;
      }
    }

    profile.clubHistory.push(newClubItem as any);
    profile.markModified('clubHistory');
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      clubHistory: profile.clubHistory,
    };
  }

  async updateClub(identifier: string, clubId: string, payload: any) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const clubs = profile.clubHistory || [];
    const index = clubs.findIndex(
      (c: any) =>
        c._id?.toString() === clubId ||
        c.id === clubId ||
        c.clubName?.toLowerCase() === decodeURIComponent(clubId).toLowerCase(),
    );

    if (index === -1) {
      throw new AppError(404, 'Club not found in coach history');
    }

    const existing = clubs[index];
    const clubName = payload.clubName !== undefined ? payload.clubName : existing.clubName;
    const role = payload.role !== undefined ? payload.role : existing.role;
    const fromStr =
      payload.from !== undefined
        ? String(payload.from)
        : existing.from !== undefined
          ? String(existing.from)
          : '';
    const toStr =
      payload.to !== undefined
        ? String(payload.to)
        : existing.to !== undefined
          ? String(existing.to)
          : '';

    let isCurrent = payload.isCurrent !== undefined ? payload.isCurrent : existing.isCurrent;
    if (typeof isCurrent === 'string') {
      isCurrent = isCurrent.toLowerCase() === 'true';
    }
    if (toStr.toLowerCase() === 'present') {
      isCurrent = true;
    }

    let period = payload.period !== undefined ? payload.period : existing.period;
    if (payload.from !== undefined || payload.to !== undefined || payload.isCurrent !== undefined) {
      period = `${fromStr || ''} - ${toStr || (isCurrent ? 'Present' : '')}`;
    }

    let logoUrl = existing.logoUrl;
    if (payload.logoUrl) {
      if (existing.logoUrl && existing.logoUrl !== payload.logoUrl) {
        deleteFromStorage(existing.logoUrl).catch(() => {});
      }
      logoUrl = payload.logoUrl;
    }

    existing.clubName = clubName;
    existing.role = role;
    existing.from = fromStr || undefined;
    existing.to = toStr || undefined;
    existing.period = period;
    existing.isCurrent = Boolean(isCurrent);
    existing.logoUrl = logoUrl;

    if (existing.isCurrent) {
      clubs.forEach((c: any, i: number) => {
        if (i !== index) {
          c.isCurrent = false;
          if (c.to && String(c.to).toLowerCase() === 'present') {
            c.to = fromStr || String(new Date().getFullYear());
            c.period = `${c.from || ''} - ${c.to}`;
          }
        }
      });
      profile.currentClub = existing.clubName;
      if (existing.logoUrl) {
        profile.clubLogo = existing.logoUrl;
      }
    } else if (!clubs.some((c: any) => c.isCurrent)) {
      clearCoachCurrentClub(profile);
    }

    profile.markModified('clubHistory');
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      clubHistory: profile.clubHistory,
    };
  }

  async deleteClub(identifier: string, clubId: string) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const clubs = profile.clubHistory || [];
    const index = clubs.findIndex((c: any) => c._id?.toString() === clubId);
    if (index === -1) {
      throw new AppError(404, 'Club not found in coach history');
    }

    const removed = clubs[index];
    if (removed.logoUrl) {
      deleteFromStorage(removed.logoUrl).catch(() => {});
    }

    clubs.splice(index, 1);
    if (removed.isCurrent) {
      clearCoachCurrentClub(profile);
    }
    profile.markModified('clubHistory');
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      deletedClubId: clubId,
      clubHistory: profile.clubHistory,
    };
  }

  async getDocuments(identifier: string) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }
    return profile.documents || [];
  }

  async addDocument(
    identifier: string,
    payload: { title: string; fileUrl: string; fileType?: string },
  ) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    if (!profile.documents) {
      profile.documents = [];
    }

    const newDoc = {
      _id: new Types.ObjectId(),
      title: payload.title || 'Document',
      fileUrl: payload.fileUrl,
      fileType: payload.fileType || 'image/jpeg',
      uploadedAt: new Date(),
    } as any;

    profile.documents.push(newDoc);
    profile.markModified('documents');
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      addedDocument: newDoc,
      documents: profile.documents,
    };
  }

  async deleteDocument(identifier: string, docId: string) {
    let profile = null;
    if (Types.ObjectId.isValid(identifier)) {
      const objId = new Types.ObjectId(identifier);
      profile = await CoachProfile.findOne({
        $or: [{ _id: objId }, { userId: objId }],
      });
    }
    if (!profile) {
      throw new AppError(404, 'Coach profile not found');
    }

    const docs = profile.documents || [];
    const index = docs.findIndex((d: any) => d._id?.toString() === docId);
    if (index === -1) {
      throw new AppError(404, 'Document not found');
    }

    const removed = docs[index];
    if (removed.fileUrl) {
      deleteFromStorage(removed.fileUrl).catch(() => {});
    }

    docs.splice(index, 1);
    profile.markModified('documents');
    await profile.save();
    await coachCacheService.invalidateCoachCache(profile._id, profile.userId);

    return {
      coachId: profile._id,
      deletedDocumentId: docId,
      documents: profile.documents,
    };
  }

  async getTestimonials(identifier: string) {
    let coachId = identifier;
    if (Types.ObjectId.isValid(identifier)) {
      const coach = await CoachProfile.findOne({
        $or: [{ _id: new Types.ObjectId(identifier) }, { userId: new Types.ObjectId(identifier) }],
      });
      if (coach) {
        coachId = coach._id.toString();
      }
    }
    return CoachTestimonial.find({ coachId }).sort({ createdAt: -1 });
  }

  async addTestimonial(identifier: string, payload: Partial<ICoachTestimonial>) {
    let coachId = identifier;
    if (Types.ObjectId.isValid(identifier)) {
      const coach = await CoachProfile.findOne({
        $or: [{ _id: new Types.ObjectId(identifier) }, { userId: new Types.ObjectId(identifier) }],
      });
      if (coach) {
        coachId = coach._id.toString();
      }
    }
    return CoachTestimonial.create({ ...payload, coachId });
  }

  async updateTestimonial(
    identifier: string,
    testimonialId: string,
    payload: Partial<ICoachTestimonial>,
  ) {
    let coachId = identifier;
    if (Types.ObjectId.isValid(identifier)) {
      const coach = await CoachProfile.findOne({
        $or: [{ _id: new Types.ObjectId(identifier) }, { userId: new Types.ObjectId(identifier) }],
      });
      if (coach) {
        coachId = coach._id.toString();
      }
    }
    const testimonial = await CoachTestimonial.findOneAndUpdate(
      { _id: testimonialId, coachId },
      payload,
      { new: true, runValidators: true },
    );
    if (!testimonial) {
      throw new AppError(404, 'Testimonial not found');
    }
    return testimonial;
  }

  async deleteTestimonial(identifier: string, testimonialId: string) {
    let coachId = identifier;
    if (Types.ObjectId.isValid(identifier)) {
      const coach = await CoachProfile.findOne({
        $or: [{ _id: new Types.ObjectId(identifier) }, { userId: new Types.ObjectId(identifier) }],
      });
      if (coach) {
        coachId = coach._id.toString();
      }
    }
    const testimonial = await CoachTestimonial.findOneAndDelete({
      _id: testimonialId,
      coachId,
    });
    if (!testimonial) {
      throw new AppError(404, 'Testimonial not found');
    }
    if (testimonial.authorAvatar) {
      deleteFromStorage(testimonial.authorAvatar).catch(() => {});
    }
    return {
      deletedTestimonialId: testimonialId,
    };
  }

  async getTacticalFormations(coachId: string) {
    return TacticalFormation.find({ coachId }).sort({ formationSlot: 1 });
  }

  async saveTacticalFormation(coachId: string, payload: Partial<ITacticalFormation>) {
    return TacticalFormation.findOneAndUpdate(
      { coachId, formationSlot: payload.formationSlot },
      { ...payload, coachId },
      { new: true, upsert: true, runValidators: true },
    );
  }
}

export const coachProfileService = new CoachProfileService();
