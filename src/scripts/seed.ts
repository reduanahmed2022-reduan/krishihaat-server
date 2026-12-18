import crypto from 'node:crypto';
import mongoose from 'mongoose';

import { buildAuth } from '../config/auth';
import { connectDB } from '../config/db';
import { env } from '../config/env';
import { BatchModel } from '../modules/batch/batch.model';
import { CropModel } from '../modules/crop/crop.model';
import { OrderModel } from '../modules/order/order.model';
import { PaymentModel } from '../modules/payment/payment.model';

type SeedBatch = {
  _id: mongoose.Types.ObjectId;
  title: string;
  cropName: string;
  image: string;
  harvestDate: Date;
  operatorEmail: string;
  farmName: string;
  totalKg: number;
  pricePerKg: number;
  deliveryCharge: number;
};

type SeedOrder = {
  _id: mongoose.Types.ObjectId;
};

type SeedUser = {
  email: string;
  password: string;
  name: string;
  role: 'admin' | 'operator' | 'user';
  phone: string;
  district: string;
  address: string;
  farmName?: string;
  isVerified: boolean;
};

type CropSeed = { name: string; category: string; image: string; season: string; description: string; isActive: boolean };

type BatchSeed = {
  title: string;
  operatorEmail: string;
  cropName: string;
  description: string;
  image: string;
  district: string;
  harvestOffsetDays: number;
  totalKg: number;
  availableKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: 'open' | 'dispatched' | 'delivered' | 'cancelled';
  operatorName: string;
  farmName: string;
};

const SEED_IMAGE_DOC = 'Unsplash (Unsplash License, free to use) - see README image credits';

const cropSeeds: CropSeed[] = [
  { name: 'Himsagar Mango', category: 'Fruit', image: 'https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=1200&h=800&q=80', season: 'May to July', description: 'Sweet Himsagar mangoes from northern Bangladesh, popular for pre-order during peak harvest.', isActive: true },
  { name: 'Summer Tomato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to March', description: 'Fresh field tomatoes grown for household cooking and local market supply.', isActive: true },
  { name: 'Aman Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to December', description: 'Seasonal aman rice harvested and prepared by farmer groups for direct pre-order.', isActive: true },
  { name: 'Deshi Potato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80', season: 'January to March', description: 'Local potatoes suitable for everyday meals, sourced directly from grower groups.', isActive: true },
  { name: 'Katra Litchi', category: 'Fruit', image: 'https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?auto=format&fit=crop&w=1200&h=800&q=80', season: 'May to June', description: 'Juicy litchi from seasonal orchards, packed carefully for short-haul delivery.', isActive: true },
  { name: 'Dry Red Chilli', category: 'Spice', image: 'https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80', season: 'February to April', description: 'Sun-dried red chilli from farmer groups, sorted for clean kitchen use.', isActive: true },
  { name: 'Mustard Honey', category: 'Honey & Dairy', image: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=1200&h=800&q=80', season: 'December to February', description: 'Natural mustard flower honey collected by trusted local producers.', isActive: true },
  { name: 'River Fish (Rui)', category: 'Fish', image: 'https://images.unsplash.com/photo-1534043464124-3be32fe000c9?auto=format&fit=crop&w=1200&h=800&q=80', season: 'Year-round (peak winter)', description: 'Freshwater rui fish from responsible local producers, prepared for scheduled delivery.', isActive: true },
];

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

function daysFromNow(days: number): Date {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
}

async function ensureUser(auth: ReturnType<typeof buildAuth>, seed: SeedUser): Promise<void> {
  const email = seed.email.toLowerCase().trim();
  const existing = await mongoose.connection.db!.collection('user').findOne({ email });
  if (!existing) {
    const result = await auth.api.signUpEmail({
      body: {
        name: seed.name,
        email,
        password: seed.password,
        role: seed.role === 'admin' ? 'user' : seed.role, // public signup does not allow admin
        phone: seed.phone,
        district: seed.district,
        address: seed.address,
        farmName: seed.role === 'operator' ? (seed.farmName ?? '') : '',
      },
    });
    const created = result && typeof result === 'object' && 'user' in result && result.user;
    if (!created) {
      const message =
        result && typeof result === 'object' && 'message' in result && typeof result.message === 'string'
          ? result.message
          : 'Sign-up did not create a user.';
      throw new Error(`Seed user creation failed for role ${seed.role}: ${message}`);
    }
  }
  await mongoose.connection.db!.collection('user').updateOne(
    { email },
    {
      $set: {
        name: seed.name,
        role: seed.role,
        phone: seed.phone,
        district: seed.district,
        address: seed.address,
        farmName: seed.role === 'operator' ? (seed.farmName ?? '') : '',
        isVerified: seed.role === 'operator' ? seed.isVerified : false,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
  );
}

async function main(): Promise<void> {
  const adminEmail = required('SEED_ADMIN_EMAIL').toLowerCase();
  const adminPassword = required('SEED_ADMIN_PASSWORD');
  const operatorEmail = required('SEED_OPERATOR_EMAIL').toLowerCase();
  const operatorPassword = required('SEED_OPERATOR_PASSWORD');
  const userEmail = required('SEED_USER_EMAIL').toLowerCase();
  const userPassword = required('SEED_USER_PASSWORD');

  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await connectDB(env.MONGODB_URI);
  const auth = buildAuth();

  const users: SeedUser[] = [
    { email: adminEmail, password: adminPassword, name: 'KrishiHaat Admin', role: 'admin', phone: '01711000001', district: 'Dhaka', address: 'Dhaka, Bangladesh', isVerified: false },
    { email: operatorEmail, password: operatorPassword, name: 'Rahim Agro Group', role: 'operator', phone: '01711000002', district: 'Rajshahi', address: 'Paba, Rajshahi', farmName: 'Rahim Agro Group', isVerified: true },
    { email: userEmail, password: userPassword, name: 'Nadia Rahman', role: 'user', phone: '01711000003', district: 'Dhaka', address: 'Mirpur, Dhaka', isVerified: false },
    { email: 'seed.operator.south@krishihaat.local', password: `Aa1!${crypto.randomBytes(24).toString('hex')}`, name: 'Barisal Fresh Collective', role: 'operator', phone: '01711000004', district: 'Barishal', address: 'Babuganj, Barishal', farmName: 'Barisal Fresh Collective', isVerified: true },
  ];

  for (const u of users) await ensureUser(auth, u);

  for (const c of cropSeeds) {
    await CropModel.updateOne(
      { name: c.name },
      { $set: { ...c }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
  }

  const crops = await CropModel.find({ name: { $in: cropSeeds.map((c) => c.name) } }).lean();
  const cropByName = new Map(crops.map((c) => [c.name, c]));

  const batchSeeds: BatchSeed[] = [
    { title: 'Rajshahi Himsagar Mango - Early Harvest', operatorEmail, cropName: 'Himsagar Mango', description: 'Hand-picked Himsagar mangoes from Rajshahi orchards. Pre-order now for scheduled delivery after harvest.', image: 'https://images.unsplash.com/photo-1605027990121-cbae9e0642df?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Rajshahi', harvestOffsetDays: 20, totalKg: 500, availableKg: 320, pricePerKg: 180, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Rajshahi Himsagar Mango - Family Pack', operatorEmail, cropName: 'Himsagar Mango', description: 'Sweet mango batch for family orders, harvested at peak ripeness and sorted before dispatch.', image: 'https://images.unsplash.com/photo-1601493700631-2b16ec4b4716?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Rajshahi', harvestOffsetDays: 28, totalKg: 300, availableKg: 0, pricePerKg: 190, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Bogura Summer Tomato - Morning Pick', operatorEmail, cropName: 'Summer Tomato', description: 'Fresh tomatoes picked for regular kitchen use, suitable for small and medium pre-orders.', image: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Bogura', harvestOffsetDays: 10, totalKg: 400, availableKg: 260, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Naogaon Aman Rice - New Season', operatorEmail, cropName: 'Aman Rice', description: 'Cleaned aman rice from Naogaon growers, available for pre-order before delivery.', image: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Naogaon', harvestOffsetDays: 18, totalKg: 1000, availableKg: 760, pricePerKg: 75, minOrderKg: 10, deliveryCharge: 150, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Munshiganj Deshi Potato - Field Lot', operatorEmail, cropName: 'Deshi Potato', description: 'Freshly harvested deshi potatoes, sorted for home delivery and small shop orders.', image: 'https://images.unsplash.com/photo-1590165482129-1b8b27698780?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Munshiganj', harvestOffsetDays: 14, totalKg: 800, availableKg: 800, pricePerKg: 45, minOrderKg: 5, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Dinajpur Katra Litchi - Orchard Batch', operatorEmail, cropName: 'Katra Litchi', description: 'Seasonal katra litchi from Dinajpur orchards with careful handling for freshness.', image: 'https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Dinajpur', harvestOffsetDays: 35, totalKg: 250, availableKg: 250, pricePerKg: 320, minOrderKg: 2, deliveryCharge: 150, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Barishal Mustard Honey - Winter Collection', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Mustard Honey', description: 'Mustard flower honey collected during winter season by Barishal producer group.', image: 'https://images.unsplash.com/photo-1471943311424-646960669fbc?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Barishal', harvestOffsetDays: 12, totalKg: 120, availableKg: 85, pricePerKg: 650, minOrderKg: 1, deliveryCharge: 100, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Jashore Dry Red Chilli - Sorted Lot', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Dry Red Chilli', description: 'Sun-dried red chilli, cleaned and sorted for regular household cooking needs.', image: 'https://images.unsplash.com/photo-1601648764658-cf37e8c89b70?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Jashore', harvestOffsetDays: 16, totalKg: 200, availableKg: 140, pricePerKg: 420, minOrderKg: 1, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Patuakhali River Fish (Rui) - Morning Catch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'River Fish (Rui)', description: 'Freshwater rui from local sources, scheduled for careful delivery after harvest window.', image: 'https://images.unsplash.com/photo-1510130387422-82bed34b37e9?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Patuakhali', harvestOffsetDays: 7, totalKg: 150, availableKg: 90, pricePerKg: 480, minOrderKg: 2, deliveryCharge: 140, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Rajshahi Himsagar Mango - Dispatched Batch', operatorEmail, cropName: 'Himsagar Mango', description: 'Previous mango batch that has been dispatched to buyers after confirmation.', image: 'https://images.unsplash.com/photo-1591073113125-e46713c829ed?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Rajshahi', harvestOffsetDays: -5, totalKg: 200, availableKg: 150, pricePerKg: 175, minOrderKg: 5, deliveryCharge: 120, status: 'dispatched', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Barishal Mustard Honey - Delivered Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Mustard Honey', description: 'Completed honey batch delivered to buyers from the previous harvest window.', image: 'https://images.unsplash.com/photo-1558642452-9d2a7deb7f62?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Barishal', harvestOffsetDays: -12, totalKg: 80, availableKg: 70, pricePerKg: 620, minOrderKg: 1, deliveryCharge: 100, status: 'delivered', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
  ];

  for (const b of batchSeeds) {
    const crop = cropByName.get(b.cropName);
    if (!crop) throw new Error(`Missing crop for seed batch: ${b.cropName}`);
    await BatchModel.updateOne(
      { title: b.title, operatorEmail: b.operatorEmail },
      {
        $set: {
          cropId: crop._id,
          cropName: crop.name,
          category: crop.category,
          title: b.title,
          description: b.description,
          image: b.image,
          district: b.district,
          harvestDate: daysFromNow(b.harvestOffsetDays),
          totalKg: b.totalKg,
          availableKg: b.availableKg,
          pricePerKg: b.pricePerKg,
          minOrderKg: b.minOrderKg,
          deliveryCharge: b.deliveryCharge,
          status: b.status,
          operatorName: b.operatorName,
          operatorEmail: b.operatorEmail,
          farmName: b.farmName,
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
  }

  // Seed a few paid orders + VALID payment records tied to deterministic tranIds
  const buyer = await mongoose.connection.db!.collection('user').findOne({ email: userEmail.toLowerCase() });
  if (!buyer) throw new Error('Seed buyer not found after upsert.');

  const orderSeeds = [
    { batchTitle: 'Rajshahi Himsagar Mango - Dispatched Batch', tranId: 'SEED-ORDER-0001', quantityKg: 10, status: 'dispatched' as const, paymentStatus: 'paid' as const },
    { batchTitle: 'Barishal Mustard Honey - Delivered Batch', tranId: 'SEED-ORDER-0002', quantityKg: 2, status: 'delivered' as const, paymentStatus: 'paid' as const },
    { batchTitle: 'Rajshahi Himsagar Mango - Early Harvest', tranId: 'SEED-ORDER-0003', quantityKg: 10, status: 'confirmed' as const, paymentStatus: 'paid' as const },
  ];

  for (const os of orderSeeds) {
    const batch = (await BatchModel.findOne({ title: os.batchTitle }).lean()) as unknown as SeedBatch | null;
    if (!batch) throw new Error(`Missing seeded batch: ${os.batchTitle}`);
    const totalAmount = os.quantityKg * batch.pricePerKg + batch.deliveryCharge;
    const orderDoc = {
      buyerEmail: userEmail,
      buyerName: (buyer.name as string) || 'Nadia Rahman',
      buyerPhone: (buyer.phone as string) || '01711000003',
      deliveryAddress: (buyer.address as string) || 'Mirpur, Dhaka',
      deliveryDistrict: (buyer.district as string) || 'Dhaka',
      batchId: batch._id,
      batchTitle: batch.title,
      cropName: batch.cropName,
      image: batch.image,
      harvestDate: batch.harvestDate,
      operatorEmail: batch.operatorEmail,
      farmName: batch.farmName,
      quantityKg: os.quantityKg,
      pricePerKg: batch.pricePerKg,
      deliveryCharge: batch.deliveryCharge,
      totalAmount,
      status: os.status,
      paymentStatus: os.paymentStatus,
      tranId: os.tranId,
      paymentGateway: 'sslcommerz',
      updatedAt: new Date(),
    };
    await OrderModel.updateOne(
      { tranId: os.tranId },
      { $set: orderDoc, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
    const order = (await OrderModel.findOne({ tranId: os.tranId }).lean()) as unknown as SeedOrder | null;
    if (!order) throw new Error('Order upsert failed');
    await PaymentModel.updateOne(
      { tranId: os.tranId },
      {
        $set: {
          orderId: order._id,
          batchId: batch._id,
          tranId: os.tranId,
          valId: `VAL-${os.tranId}`,
          amount: totalAmount,
          currency: 'BDT',
          status: 'VALID',
          cardType: 'VISA-Dutch Bangla',
          buyerEmail: userEmail,
          buyerName: (buyer.name as string) || 'Nadia Rahman',
          operatorEmail: batch.operatorEmail,
          farmName: batch.farmName,
          cropName: batch.cropName,
          batchTitle: batch.title,
          gatewayResponse: { seeded: true, note: 'Phase 10 seed record' },
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
  }

  // Reconcile seeded batch availableKg for batches with seeded paid orders (idempotent)
  for (const title of ['Rajshahi Himsagar Mango - Dispatched Batch', 'Barishal Mustard Honey - Delivered Batch', 'Rajshahi Himsagar Mango - Early Harvest']) {
    const batch = (await BatchModel.findOne({ title }).lean()) as unknown as SeedBatch | null;
    if (!batch) continue;
    const paid = await OrderModel.aggregate<{ soldKg: number }>([
      { $match: { batchId: batch._id, paymentStatus: 'paid', status: { $in: ['confirmed', 'dispatched', 'delivered'] } } },
      { $group: { _id: null, soldKg: { $sum: '$quantityKg' } } },
    ]);
    const soldKg = paid[0]?.soldKg ?? 0;
    const availableKg = Math.max(0, batch.totalKg - soldKg);
    await BatchModel.updateOne({ _id: batch._id }, { $set: { availableKg } });
  }

  // summary
  const [userCount, cropCount, batchCount, orderCount, paymentCount] = await Promise.all([
    mongoose.connection.db!.collection('user').countDocuments({}),
    CropModel.countDocuments({}),
    BatchModel.countDocuments({}),
    OrderModel.countDocuments({}),
    PaymentModel.countDocuments({}),
  ]);

  // eslint-disable-next-line no-console -- CLI seed summary output
  console.log(JSON.stringify({ ok: true, counts: { users: userCount, crops: cropCount, batches: batchCount, orders: orderCount, payments: paymentCount }, imageSource: SEED_IMAGE_DOC }));
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((error) => {
  console.error('[seed] failed:', error instanceof Error ? error.message : 'Unknown error');
  process.exit(1);
});
