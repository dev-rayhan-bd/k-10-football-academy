/**
 * One-time migration: backfill academyId + userId on ShopProduct documents.
 *
 * Usage options:
 *   # Auto mode (safe when only one academy exists):
 *   ts-node -r tsconfig-paths/register src/scripts/fix-shop-products-academy-link.ts --auto
 *
 *   # Specify academy profile ID manually:
 *   ts-node -r tsconfig-paths/register src/scripts/fix-shop-products-academy-link.ts --force-academy=<academyProfileId>
 *
 *   # List all academy profiles (to pick the right ID):
 *   ts-node -r tsconfig-paths/register src/scripts/fix-shop-products-academy-link.ts --list
 */
import mongoose from 'mongoose';
import { env } from '@/config/env';

async function run() {
  await mongoose.connect(env.DATABASE_URL);
  console.log('Connected to MongoDB\n');

  const { ShopProduct } = await import('@/modules/shop/shop.model');
  const { AcademyProfile } = await import('@/modules/academy/academy.model');

  const args = process.argv.slice(2);
  const isAuto = args.includes('--auto');
  const isList = args.includes('--list');
  const forceArg = args.find((a) => a.startsWith('--force-academy='));
  const forceAcademyId = forceArg ? forceArg.split('=')[1] : null;

  // --list: show all academy profiles
  if (isList) {
    const profiles = await AcademyProfile.find({}).select('_id userId name').lean();
    console.log(`Found ${profiles.length} academy profile(s):\n`);
    profiles.forEach((p: any) => {
      console.log(`  _id (use this): ${p._id}`);
      console.log(`  userId:         ${p.userId}`);
      console.log(`  name:           ${p.name || '(no name)'}`);
      console.log('');
    });
    console.log('Re-run with: --force-academy=<_id above>');
    await mongoose.disconnect();
    return;
  }

  // Case 1: products with userId but no academyId
  const withUserOnly = await ShopProduct.find({
    userId: { $exists: true, $ne: null },
    $or: [{ academyId: { $exists: false } }, { academyId: null }],
  })
    .select('_id userId')
    .lean();

  console.log(`Case 1 — Products with userId but no academyId: ${withUserOnly.length}`);
  for (const prod of withUserOnly) {
    const profile = await AcademyProfile.findOne({ userId: (prod as any).userId })
      .select('_id')
      .lean();
    if (!profile) continue;
    await ShopProduct.findByIdAndUpdate(prod._id, { $set: { academyId: (profile as any)._id } });
    console.log(`  Fixed ${prod._id}: academyId = ${(profile as any)._id}`);
  }

  // Case 2: products with academyId but no userId
  const withAcademyOnly = await ShopProduct.find({
    academyId: { $exists: true, $ne: null },
    $or: [{ userId: { $exists: false } }, { userId: null }],
  })
    .select('_id academyId')
    .lean();

  console.log(`Case 2 — Products with academyId but no userId: ${withAcademyOnly.length}`);
  for (const prod of withAcademyOnly) {
    const profile = await AcademyProfile.findById((prod as any).academyId)
      .select('userId')
      .lean();
    if (!profile || !(profile as any).userId) continue;
    await ShopProduct.findByIdAndUpdate(prod._id, { $set: { userId: (profile as any).userId } });
    console.log(`  Fixed ${prod._id}: userId = ${(profile as any).userId}`);
  }

  // Case 3: products with neither userId nor academyId (the main bug)
  const orphanedCount = await ShopProduct.countDocuments({
    $or: [{ userId: { $exists: false } }, { userId: null }],
    $and: [{ $or: [{ academyId: { $exists: false } }, { academyId: null }] }],
  });

  console.log(`\nCase 3 — Orphaned products (no userId, no academyId): ${orphanedCount}`);

  if (orphanedCount === 0) {
    console.log('  Nothing to fix here.');
  } else {
    let targetAcademyId: string | null = forceAcademyId;

    // --auto: use the only academy profile if there is exactly one
    if (isAuto && !targetAcademyId) {
      const allProfiles = await AcademyProfile.find({}).select('_id userId').lean();
      if (allProfiles.length === 1) {
        targetAcademyId = (allProfiles[0] as any)._id.toString();
        console.log(`  --auto: found 1 academy profile, using it: ${targetAcademyId}`);
      } else {
        console.log(
          `  --auto requires exactly 1 academy profile but found ${allProfiles.length}.\n` +
            `  Run with --list to see profiles, then use --force-academy=<id>.`,
        );
      }
    }

    if (targetAcademyId) {
      if (!mongoose.Types.ObjectId.isValid(targetAcademyId)) {
        console.error(`  Invalid academyId: ${targetAcademyId}`);
      } else {
        const profile = await AcademyProfile.findById(targetAcademyId).select('_id userId').lean();
        if (!profile) {
          console.error(`  Academy profile not found for id: ${targetAcademyId}`);
        } else {
          const r = await ShopProduct.updateMany(
            {
              $or: [{ userId: { $exists: false } }, { userId: null }],
              $and: [{ $or: [{ academyId: { $exists: false } }, { academyId: null }] }],
            },
            {
              $set: {
                academyId: (profile as any)._id,
                userId: (profile as any).userId,
              },
            },
          );
          console.log(`  Fixed ${r.modifiedCount} orphaned products → academy ${targetAcademyId}`);
        }
      }
    } else if (!isAuto) {
      console.log(
        `\n  Run with --auto (single-academy setup) or --list then --force-academy=<id>.`,
      );
    }
  }

  console.log('\nMigration complete.');
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
