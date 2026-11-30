import mongoose from 'mongoose';
import { env } from '@/config/env';

async function run() {
  await mongoose.connect(env.DATABASE_URL);
  const { AcademyProfile, AcademyFeePayment } = await import('@/modules/academy/academy.model');

  const profiles = await AcademyProfile.find({}).select('_id name').lean();

  // Find the game report model collection name dynamically
  const collections = await mongoose.connection.db!.listCollections().toArray();
  const grCollection = collections.find((c) => /gamereport|game_report/i.test(c.name));
  console.log(`Game report collection: ${grCollection?.name || 'not found'}\n`);

  for (const p of profiles as any[]) {
    let grCount = 0;
    if (grCollection) {
      grCount = await mongoose.connection
        .db!.collection(grCollection.name)
        .countDocuments({ academyId: p._id });
    }
    const feeCount = await AcademyFeePayment.countDocuments({ academyId: p._id });
    console.log(`${p.name} (${p._id})`);
    console.log(`   game reports:  ${grCount}`);
    console.log(`   fee payments:  ${feeCount}\n`);
  }

  await mongoose.disconnect();
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
