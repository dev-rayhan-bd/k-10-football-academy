/**
 * One-time migration: backfill academyId + userId on ShopProduct documents.
 * Run with:
 *   ts-node -r tsconfig-paths/register src/scripts/fix-shop-products-academy-link.ts
 */
import mongoose from 'mongoose';
import { env } from '@/config/env';

async function run() {
  await mongoose.connect(env.DATABASE_URL);
  console.log('Connected to MongoDB');

  const { ShopProduct } = await import('@/modules/shop/shop.model');
  const { AcademyProfile } = await import('@/modules/academy/academy.model');

  // Case 1: products with userId but no academyId → resolve academy from userId
  const withUserOnly = await ShopProduct.find({
    userId: { $exists: true, $ne: null },
    $or: [{ academyId: { $exists: false } }, { academyId: null }],
  })
    .select('_id userId')
    .lean();

  console.log(`Products with userId but no academyId: ${withUserOnly.length}`);
  for (const prod of withUserOnly) {
    const profile = await AcademyProfile.findOne({ userId: (prod as any).userId })
      .select('_id')
      .lean();
    if (!profile) continue;
    await ShopProduct.findByIdAndUpdate(prod._id, { $set: { academyId: (profile as any)._id } });
    console.log(`  Fixed ${prod._id}: academyId = ${(profile as any)._id}`);
  }

  // Case 2: products with academyId but no userId → resolve userId from academy profile
  const withAcademyOnly = await ShopProduct.find({
    academyId: { $exists: true, $ne: null },
    $or: [{ userId: { $exists: false } }, { userId: null }],
  })
    .select('_id academyId')
    .lean();

  console.log(`Products with academyId but no userId: ${withAcademyOnly.length}`);
  for (const prod of withAcademyOnly) {
    const profile = await AcademyProfile.findById((prod as any).academyId)
      .select('userId')
      .lean();
    if (!profile || !(profile as any).userId) continue;
    await ShopProduct.findByIdAndUpdate(prod._id, { $set: { userId: (profile as any).userId } });
    console.log(`  Fixed ${prod._id}: userId = ${(profile as any).userId}`);
  }

  // Case 3: products with neither — report count so user knows
  const orphaned = await ShopProduct.countDocuments({
    $or: [{ userId: { $exists: false } }, { userId: null }],
    $and: [{ $or: [{ academyId: { $exists: false } }, { academyId: null }] }],
  });
  if (orphaned > 0) {
    console.log(
      `\n⚠️  ${orphaned} products have neither userId nor academyId — cannot auto-fix. ` +
        `Pass --force-academy=<academyId> to assign them to a specific academy.`,
    );

    // If --force-academy=<id> is passed, assign all orphaned products to that academy
    const forceArg = process.argv.find((a) => a.startsWith('--force-academy='));
    if (forceArg) {
      const forceAcademyId = forceArg.split('=')[1];
      if (!mongoose.Types.ObjectId.isValid(forceAcademyId)) {
        console.error('Invalid academyId in --force-academy flag');
      } else {
        const profile = await AcademyProfile.findById(forceAcademyId).select('_id userId').lean();
        if (!profile) {
          console.error('Academy not found for id:', forceAcademyId);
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
          console.log(
            `  Force-assigned ${r.modifiedCount} orphaned products to academy ${forceAcademyId}`,
          );
        }
      }
    }
  }

  console.log('\nMigration complete.');
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
