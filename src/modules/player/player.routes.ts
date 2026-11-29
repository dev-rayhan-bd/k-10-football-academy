import { Router } from 'express';
import { validateRequest } from '@/middlewares/validateRequest';
import { auth, optionalAuth } from '@/middlewares/auth.middleware';
import {
  createPlayerProfileZodSchema,
  updatePlayerProfileZodSchema,
  updatePlayerAttributesZodSchema,
  createMatchRecordZodSchema,
  updatePlayerStylesZodSchema,
  updateClubHistoryZodSchema,
  updatePitchMapZodSchema,
  requestCoachGameReportZodSchema,
  completeCoachGameReportZodSchema,
  updateGameReportStatusZodSchema,
} from './player.validation';
import {
  getPlatformPublicStats,
  getCvAnalysisStats,
  getPlayerStyleOptions,
  createPlayerProfile,
  getPlayerProfile,
  getPlayerCV,
  getAllPlayerProfiles,
  updatePlayerProfile,
  updatePlayerAttributes,
  getPlayerAttributes,
  updatePlayerStyles,
  updateClubHistory,
  addClubHistoryItem,
  updateClubHistoryItem,
  deleteClubHistoryItem,
  updatePitchMap,
  addMatchRecord,
  getMatchRecords,
  uploadHighlightVideo,
  uploadMediaGallery,
  getMediaGallery,
  addClubInterest,
  uploadPlayerDocuments,
  deletePlayerDocument,
  requestPlayerCvValidation,
  verifyCvValidationPayment,
  getPlayerDocuments,
  updatePlayerDocument,
  getPlayerAnalytics,
  updatePlayerPotential,
  updatePlayerMental,
  getMyPlayerEvaluations,
  linkParent,
} from './player.controller';
import {
  createSelfGameReport,
  completeSelfGameReport,
  requestCoachGameReport,
  getCoachPendingReports,
  getCoachAllGameReports,
  completeCoachGameReport,
  verifyGameReportPayment,
  getPlayerGameReports,
  getGameReportDetails,
  updateGameReportStatus,
  updateMatchInfo,
  getReportByAccessLink,
  respondToAccessLink,
  submitReportByAccessLink,
  reassignGameReport,
  downloadGameReportPdf,
} from './game-report.controller';

import { upload } from '@/middlewares/multer';
import {
  gateClubOrAgentIfAuthenticated,
  requireClubOrAgentAccess,
  requirePlayerSubscription,
  requireCoachSubscription,
} from '@/middlewares/clubAgentGate.middleware';

const router = Router();

router.post(
  '/',
  auth('PLAYER', 'SUPER_ADMIN', 'COACH', 'ACADEMY'),
  upload.any() as any,
  validateRequest(createPlayerProfileZodSchema),
  createPlayerProfile,
);
// Public Platform Overview Stats (Home Page & Services Page)
router.get('/public-stats', getPlatformPublicStats);
router.get('/style-options', getPlayerStyleOptions);

// Public CVs Page Analytics (Formation Pitch Breakdown, Nationality & Age charts)
router.get('/cv-analytics', getCvAnalysisStats);

router.get('/', optionalAuth(), gateClubOrAgentIfAuthenticated(), getAllPlayerProfiles);
router.get('/me', auth(), getPlayerProfile);
router.get('/me/cv', auth(), getPlayerCV);
router.get('/me/analytics', auth(), getPlayerAnalytics);
router.patch('/me/analytics/potential', auth(), updatePlayerPotential);
router.patch('/me/analytics/mental', auth(), updatePlayerMental);
router.patch(
  '/me',
  auth(),
  upload.any() as any,
  validateRequest(updatePlayerProfileZodSchema),
  updatePlayerProfile,
);

// Dedicated /me sub-routes (takes player identity directly from Token)
router.get('/me/attributes', auth(), getPlayerAttributes);
router.patch(
  '/me/attributes',
  auth(),
  validateRequest(updatePlayerAttributesZodSchema),
  updatePlayerAttributes,
);
router.patch(
  '/me/styles',
  auth(),
  validateRequest(updatePlayerStylesZodSchema),
  updatePlayerStyles,
);
router.patch(
  '/me/clubs',
  auth(),
  upload.any() as any,
  validateRequest(updateClubHistoryZodSchema),
  updateClubHistory,
);
router.post('/me/clubs', auth(), upload.any() as any, addClubHistoryItem);
router.patch('/me/clubs/:clubId', auth(), upload.any() as any, updateClubHistoryItem);
router.delete('/me/clubs/:clubId', auth(), deleteClubHistoryItem);
router.post('/me/link-parent', auth('PLAYER', 'SUPER_ADMIN'), linkParent);
router.patch('/me/pitch-map', auth(), validateRequest(updatePitchMapZodSchema), updatePitchMap);
router.post(
  '/me/request-cv-validation',
  auth('PLAYER', 'PARENT', 'SUPER_ADMIN'),
  requestPlayerCvValidation,
);
router.get('/me/cv-validation/verify-payment', optionalAuth(), verifyCvValidationPayment);
router.get('/me/matches', auth(), getMatchRecords);
router.post(
  '/me/matches',
  auth(),
  requirePlayerSubscription(),
  validateRequest(createMatchRecordZodSchema),
  addMatchRecord,
);

// Dedicated Game Report Flows (Screen 1 & 2 vs Screen 3, 4, 5)
router.post(
  '/me/game-reports/self',
  auth('PLAYER', 'PARENT', 'SUPER_ADMIN'),
  requirePlayerSubscription(),
  validateRequest(createMatchRecordZodSchema),
  createSelfGameReport,
);
router.patch(
  '/me/game-reports/:reportId/complete-self',
  auth('PLAYER', 'PARENT', 'SUPER_ADMIN'),
  completeSelfGameReport,
);
router.patch(
  '/me/game-reports/:reportId/match-info',
  auth('PLAYER', 'PARENT', 'SUPER_ADMIN'),
  updateMatchInfo,
);
router.post(
  '/me/game-reports/request-coach',
  auth('PLAYER', 'SUPER_ADMIN', 'PARENT'),
  requirePlayerSubscription(),
  validateRequest(requestCoachGameReportZodSchema),
  requestCoachGameReport,
);
router.get('/me/game-reports', auth(), getPlayerGameReports);
router.get('/me/game-reports/verify-payment', optionalAuth(), verifyGameReportPayment);
router.get('/me/game-reports/:reportId', auth(), getGameReportDetails);
router.get('/game-reports/:reportId', auth(), getGameReportDetails);
router.get('/me/game-reports/:reportId/pdf', auth(), downloadGameReportPdf);
router.get('/game-reports/:reportId/pdf', optionalAuth(), downloadGameReportPdf);
router.get('/me/evaluations', auth('PLAYER', 'SUPER_ADMIN'), getMyPlayerEvaluations);
router.get(
  '/coach/game-reports',
  auth('SUPER_ADMIN', 'COACH'),
  requireCoachSubscription(),
  getCoachAllGameReports,
);
router.get(
  '/coach/game-reports/pending',
  auth('SUPER_ADMIN', 'COACH'),
  requireCoachSubscription(),
  getCoachPendingReports,
);
router.patch(
  '/coach/game-reports/:reportId/complete',
  auth('SUPER_ADMIN', 'COACH'),
  validateRequest(completeCoachGameReportZodSchema),
  completeCoachGameReport,
);
router.patch(
  '/coach/game-reports/:reportId/status',
  auth('SUPER_ADMIN', 'COACH', 'ACADEMY'),
  validateRequest(updateGameReportStatusZodSchema),
  updateGameReportStatus,
);
router.patch(
  '/game-reports/:reportId/status',
  auth('SUPER_ADMIN', 'COACH', 'ACADEMY', 'PLAYER', 'PARENT'),
  validateRequest(updateGameReportStatusZodSchema),
  updateGameReportStatus,
);

// Option B: Public Secure Access Link (Zero login required for external evaluator)
router.get('/game-report/access-link/:token', getReportByAccessLink);
router.post('/game-report/access-link/:token/respond', respondToAccessLink);
router.patch('/game-report/access-link/:token/submit', submitReportByAccessLink);

// Re-assign Rejected Game Report to another coach ($0 charge)
router.post(
  '/game-reports/:reportId/reassign',
  auth('PARENT', 'PLAYER', 'SUPER_ADMIN'),
  reassignGameReport,
);

router.get('/me/media', auth(), getMediaGallery);
router.post(
  '/me/media',
  auth(),
  requirePlayerSubscription(),
  upload.any() as any,
  uploadMediaGallery,
);
router.post(
  '/me/videos',
  auth(),
  requirePlayerSubscription(),
  upload.any() as any,
  uploadHighlightVideo,
);
router.get('/me/documents', auth(), getPlayerDocuments);
router.post('/me/documents', auth(), upload.any() as any, uploadPlayerDocuments);
router.patch('/me/documents/:documentId', auth(), upload.any() as any, updatePlayerDocument);
router.put('/me/documents/:documentId', auth(), upload.any() as any, updatePlayerDocument);
router.delete('/me/documents/:documentId', auth(), deletePlayerDocument);

router.get('/share/:id', optionalAuth(), gateClubOrAgentIfAuthenticated(), getPlayerCV);
router.get('/:id/cv', optionalAuth(), gateClubOrAgentIfAuthenticated(), getPlayerCV);
router.get('/:id', optionalAuth(), gateClubOrAgentIfAuthenticated(), getPlayerProfile);
router.patch(
  '/:id',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER', 'PARENT', 'GUARDIAN'),
  upload.any() as any,
  validateRequest(updatePlayerProfileZodSchema),
  updatePlayerProfile,
);

router.post(
  '/:playerId/videos',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  uploadHighlightVideo,
);

router.post(
  '/:playerId/media',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  uploadMediaGallery,
);

router.get('/:playerId/media', optionalAuth(), getMediaGallery);

router.get('/:playerId/attributes', optionalAuth(), getPlayerAttributes);
router.patch(
  '/:playerId/attributes',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  validateRequest(updatePlayerAttributesZodSchema),
  updatePlayerAttributes,
);

router.patch(
  '/:playerId/styles',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  validateRequest(updatePlayerStylesZodSchema),
  updatePlayerStyles,
);
router.patch(
  '/:playerId/clubs',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  validateRequest(updateClubHistoryZodSchema),
  updateClubHistory,
);
router.post(
  '/:playerId/clubs',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  addClubHistoryItem,
);
router.patch(
  '/:playerId/clubs/:clubId',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  updateClubHistoryItem,
);
router.delete(
  '/:playerId/clubs/:clubId',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  deleteClubHistoryItem,
);
router.patch(
  '/:playerId/pitch-map',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  validateRequest(updatePitchMapZodSchema),
  updatePitchMap,
);

router.post(
  '/:playerId/matches',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  validateRequest(createMatchRecordZodSchema),
  addMatchRecord,
);
router.get('/:playerId/matches', optionalAuth(), getMatchRecords);
router.post(
  '/:playerId/interest',
  auth('SUPER_ADMIN', 'CLUB', 'AGENT', 'COACH', 'PLAYER'),
  requireClubOrAgentAccess(),
  addClubInterest,
);

router.get('/:playerId/documents', optionalAuth(), getPlayerDocuments);
router.post(
  '/:playerId/documents',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  uploadPlayerDocuments,
);
router.patch(
  '/:playerId/documents/:documentId',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  updatePlayerDocument,
);
router.put(
  '/:playerId/documents/:documentId',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  upload.any() as any,
  updatePlayerDocument,
);
router.delete(
  '/:playerId/documents/:documentId',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  deletePlayerDocument,
);

router.get('/:playerId/game-reports', auth(), getPlayerGameReports);
router.get('/:playerId/game-reports/:reportId', auth(), getGameReportDetails);

router.get('/:playerId/analytics', optionalAuth(), getPlayerAnalytics);
router.patch(
  '/:playerId/analytics/potential',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  updatePlayerPotential,
);
router.patch(
  '/:playerId/analytics/mental',
  auth('SUPER_ADMIN', 'COACH', 'PLAYER'),
  updatePlayerMental,
);

export const PlayerRoutes = router;
