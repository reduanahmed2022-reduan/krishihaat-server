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

const SEED_IMAGE_DOC = 'Unsplash (Unsplash License) and Wikimedia Commons (per-file licenses) - see README image credits';

const cropSeeds: CropSeed[] = [
  { name: 'Himsagar Mango', category: 'Fruit', image: 'https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=1200&h=800&q=80', season: 'May to July', description: 'Sweet Himsagar mangoes from northern Bangladesh, popular for pre-order during peak harvest.', isActive: true },
  { name: 'Summer Tomato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to March', description: 'Fresh field tomatoes grown for household cooking and local market supply.', isActive: true },
  { name: 'Aman Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to December', description: 'Seasonal aman rice harvested and prepared by farmer groups for direct pre-order.', isActive: true },
  { name: 'Deshi Potato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80', season: 'January to March', description: 'Local potatoes suitable for everyday meals, sourced directly from grower groups.', isActive: true },
  { name: 'Katra Litchi', category: 'Fruit', image: 'https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?auto=format&fit=crop&w=1200&h=800&q=80', season: 'May to June', description: 'Juicy litchi from seasonal orchards, packed carefully for short-haul delivery.', isActive: true },
  { name: 'Dry Red Chilli', category: 'Spice', image: 'https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80', season: 'February to April', description: 'Sun-dried red chilli from farmer groups, sorted for clean kitchen use.', isActive: true },
  { name: 'Mustard Honey', category: 'Honey & Dairy', image: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=1200&h=800&q=80', season: 'December to February', description: 'Natural mustard flower honey collected by trusted local producers.', isActive: true },
  { name: 'River Fish (Rui)', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/d/d1/Labeo_rohita.JPG', season: 'Year-round (peak winter)', description: 'Freshwater rui (rohu) fish from responsible local producers, prepared for scheduled delivery.', isActive: true },
  { name: 'Katla Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/3/38/Catla_catla_India.jpg', season: 'Year-round (peak winter)', description: 'Freshwater katla fish, a popular carp for Bangladeshi family meals and market orders.', isActive: true },
  { name: 'Hilsa Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/2/26/Tenualosa_ilisha_%28%E0%A6%87%E0%A6%B2%E0%A6%BF%E0%A6%B6%29%2C_taken_from_Chandpur_Fish_Market_%284%29.jpg', season: 'June to September (peak)', description: 'Prized hilsa (ilish) from river sources, handled carefully for scheduled pre-order delivery.', isActive: true },
  { name: 'Pangas Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/4/48/Pangasianodon_hypophthalmus_in_Dong_Nai_river%2C_Vietnam.png', season: 'Year-round', description: 'Farm-raised pangas fish, a common choice for everyday cooking and bulk orders.', isActive: true },
  { name: 'Tilapia Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/b/b3/Oreochromis-niloticus-Nairobi.JPG', season: 'Year-round', description: 'Fresh tilapia fish from local pond farms, suitable for regular household meals.', isActive: true },
  { name: 'Koi Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/Anabas_testudineus.png', season: 'Year-round (peak monsoon)', description: 'Deshi koi (climbing perch), a traditional freshwater fish favored in Bangladeshi kitchens.', isActive: true },
  { name: 'Shing Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/5/5a/Heteropneustes_fossilis_%28Stinging_catfish%29.jpg', season: 'Year-round (peak monsoon)', description: 'Fresh shing (stinging catfish), commonly sourced from local ponds and freshwater suppliers.', isActive: true },
  { name: 'Pabda Fish', category: 'Fish', image: 'https://upload.wikimedia.org/wikipedia/commons/7/7d/Ompok_pabda_20020400.jpg', season: 'Year-round (peak monsoon)', description: 'Pabda catfish, a small freshwater fish popular for light curry and everyday meals.', isActive: true },
  // 15 new products
  { name: 'Miniket Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1516684732162-798a0062be99?auto=format&fit=crop&w=1200&h=800&q=80', season: 'May to June', description: 'Fine miniket rice from local mills, cleaned and packed for everyday family meals.', isActive: true },
  { name: 'Nazirshail Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to January', description: 'Fragrant nazirshail rice preferred for regular cooking and special dishes.', isActive: true },
  { name: 'Kataribhog Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1596560548464-f010549b84d7?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to January', description: 'Aromatic kataribhog rice from Dinajpur-side growers, known for its natural fragrance.', isActive: true },
  { name: 'BRRI Dhan28 Rice', category: 'Rice & Grain', image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=1200&h=800&q=80', season: 'April to May', description: 'Popular BRRI Dhan28 parboiled rice, a dependable staple for Bangladeshi households.', isActive: true },
  { name: 'Red Onion', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=1200&h=800&q=80', season: 'March to May', description: 'Fresh red onions from Pabna-area farms, sorted for cooking and storage.', isActive: true },
  { name: 'Potato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80', season: 'January to March', description: 'Freshly harvested potatoes suitable for daily cooking and small retail orders.', isActive: true },
  { name: 'Tomato', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80', season: 'November to March', description: 'Ripe field tomatoes for home kitchens, sourced directly from local growers.', isActive: true },
  { name: 'Brinjal', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1615484477778-ca3b77940c25?auto=format&fit=crop&w=1200&h=800&q=80', season: 'October to March', description: 'Fresh brinjal (eggplant) harvested for household cooking and local delivery.', isActive: true },
  { name: 'Cauliflower', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?auto=format&fit=crop&w=1200&h=800&q=80', season: 'December to February', description: 'Clean cauliflower heads grown in winter vegetable fields for pre-order.', isActive: true },
  { name: 'Cabbage', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1594282486552-05b4d80fbb9f?auto=format&fit=crop&w=1200&h=800&q=80', season: 'December to February', description: 'Fresh green cabbage from winter harvest, suitable for family and bulk orders.', isActive: true },
  { name: 'Carrot', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=1200&h=800&q=80', season: 'December to February', description: 'Sweet carrots from winter growers, cleaned and ready for delivery after harvest.', isActive: true },
  { name: 'Cucumber', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1449300079323-02e209d9d3a6?auto=format&fit=crop&w=1200&h=800&q=80', season: 'March to June', description: 'Fresh green cucumbers from field growers, ideal for everyday household use.', isActive: true },
  { name: 'Green Chili', category: 'Spice', image: 'https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80', season: 'Year-round (peak winter)', description: 'Fresh green chili harvested for regular kitchen use and local market supply.', isActive: true },
  { name: 'Pumpkin', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1570586437263-ab629fccc818?auto=format&fit=crop&w=1200&h=800&q=80', season: 'October to February', description: 'Mature pumpkins from local farms, suitable for family orders and longer storage.', isActive: true },
  { name: 'Okra', category: 'Vegetable', image: 'https://images.unsplash.com/photo-1425543103986-22abb7d7e8d2?auto=format&fit=crop&w=1200&h=800&q=80', season: 'March to June', description: 'Tender okra picked fresh from grower fields for quick household delivery.', isActive: true },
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
    { title: 'Patuakhali River Fish (Rui) - Morning Catch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'River Fish (Rui)', description: 'Freshwater rui from local sources, scheduled for careful delivery after harvest window.', image: 'https://upload.wikimedia.org/wikipedia/commons/d/d1/Labeo_rohita.JPG', district: 'Patuakhali', harvestOffsetDays: 7, totalKg: 150, availableKg: 90, pricePerKg: 480, minOrderKg: 2, deliveryCharge: 140, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Rajshahi Himsagar Mango - Dispatched Batch', operatorEmail, cropName: 'Himsagar Mango', description: 'Previous mango batch that has been dispatched to buyers after confirmation.', image: 'https://images.unsplash.com/photo-1591073113125-e46713c829ed?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Rajshahi', harvestOffsetDays: -5, totalKg: 200, availableKg: 150, pricePerKg: 175, minOrderKg: 5, deliveryCharge: 120, status: 'dispatched', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Barishal Mustard Honey - Delivered Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Mustard Honey', description: 'Completed honey batch delivered to buyers from the previous harvest window.', image: 'https://images.unsplash.com/photo-1558642452-9d2a7deb7f62?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Barishal', harvestOffsetDays: -12, totalKg: 80, availableKg: 70, pricePerKg: 620, minOrderKg: 1, deliveryCharge: 100, status: 'delivered', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    // 15 new open harvest batches (requested products)
    { title: 'Sherpur Miniket Rice - Clean Grain Lot', operatorEmail, cropName: 'Miniket Rice', description: 'Clean miniket rice from Sherpur growers, polished and packed for pre-order delivery.', image: 'https://images.unsplash.com/photo-1516684732162-798a0062be99?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Sherpur', harvestOffsetDays: 21, totalKg: 1200, availableKg: 1200, pricePerKg: 78, minOrderKg: 10, deliveryCharge: 160, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Naogaon Nazirshail Rice - Aromatic Batch', operatorEmail, cropName: 'Nazirshail Rice', description: 'Nazirshail rice with natural aroma, sourced from Naogaon farmer groups for home kitchens.', image: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Naogaon', harvestOffsetDays: 24, totalKg: 900, availableKg: 900, pricePerKg: 92, minOrderKg: 10, deliveryCharge: 150, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Dinajpur Kataribhog Rice - Fragrant Harvest', operatorEmail, cropName: 'Kataribhog Rice', description: 'Fragrant Kataribhog rice from Dinajpur-side growers, carefully dried and sorted for pre-order.', image: 'https://images.unsplash.com/photo-1596560548464-f010549b84d7?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Dinajpur', harvestOffsetDays: 30, totalKg: 600, availableKg: 600, pricePerKg: 135, minOrderKg: 5, deliveryCharge: 160, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Kushtia BRRI Dhan28 Rice - Parboiled Lot', operatorEmail, cropName: 'BRRI Dhan28 Rice', description: 'BRRI Dhan28 parboiled rice from Kushtia growers, a reliable staple for daily meals.', image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Kushtia', harvestOffsetDays: 18, totalKg: 1500, availableKg: 1500, pricePerKg: 68, minOrderKg: 10, deliveryCharge: 170, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Pabna Red Onion - Field Fresh Lot', operatorEmail, cropName: 'Red Onion', description: 'Fresh red onions from Pabna fields, cured and sorted for cooking and storage.', image: 'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Pabna', harvestOffsetDays: 12, totalKg: 1000, availableKg: 1000, pricePerKg: 65, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Joypurhat Potato - Winter Harvest', operatorEmail, cropName: 'Potato', description: 'Winter-harvest potatoes from Joypurhat, graded for household cooking and small shops.', image: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Joypurhat', harvestOffsetDays: 15, totalKg: 1200, availableKg: 1200, pricePerKg: 40, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Jashore Tomato - Ripe Field Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Tomato', description: 'Ripe red tomatoes picked from Jashore fields, suitable for everyday cooking needs.', image: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Jashore', harvestOffsetDays: 9, totalKg: 500, availableKg: 500, pricePerKg: 60, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Narsingdi Brinjal - Fresh Morning Lot', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Brinjal', description: 'Fresh brinjal harvested in Narsingdi, selected for size and freshness before delivery.', image: 'https://images.unsplash.com/photo-1615484477778-ca3b77940c25?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Narsingdi', harvestOffsetDays: 8, totalKg: 350, availableKg: 350, pricePerKg: 55, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Tangail Cauliflower - Winter Field Lot', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Cauliflower', description: 'Fresh cauliflower heads from Tangail winter fields, packed for scheduled delivery.', image: 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Tangail', harvestOffsetDays: 11, totalKg: 400, availableKg: 400, pricePerKg: 50, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Rangpur Cabbage - Green Harvest', operatorEmail, cropName: 'Cabbage', description: 'Firm green cabbage from Rangpur winter farms, suitable for family and bulk orders.', image: 'https://images.unsplash.com/photo-1594282486552-05b4d80fbb9f?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Rangpur', harvestOffsetDays: 13, totalKg: 700, availableKg: 700, pricePerKg: 35, minOrderKg: 5, deliveryCharge: 130, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Manikganj Carrot - Sweet Winter Batch', operatorEmail, cropName: 'Carrot', description: 'Sweet winter carrots from Manikganj, washed and sorted for direct pre-order.', image: 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Manikganj', harvestOffsetDays: 17, totalKg: 450, availableKg: 450, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Comilla Cucumber - Fresh Field Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Cucumber', description: 'Crisp green cucumbers from Comilla growers, picked close to harvest for freshness.', image: 'https://images.unsplash.com/photo-1449300079323-02e209d9d3a6?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Comilla', harvestOffsetDays: 10, totalKg: 300, availableKg: 300, pricePerKg: 45, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Bogra Green Chili - Fresh Spice Lot', operatorEmail, cropName: 'Green Chili', description: 'Fresh green chili from Bogura fields, packed for regular kitchen use.', image: 'https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Bogura', harvestOffsetDays: 6, totalKg: 200, availableKg: 200, pricePerKg: 120, minOrderKg: 1, deliveryCharge: 80, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Gazipur Pumpkin - Mature Harvest Lot', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Pumpkin', description: 'Mature pumpkins from Gazipur farms, selected for size and good storage life.', image: 'https://images.unsplash.com/photo-1570586437263-ab629fccc818?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Gazipur', harvestOffsetDays: 14, totalKg: 800, availableKg: 800, pricePerKg: 35, minOrderKg: 5, deliveryCharge: 100, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Mymensingh Okra - Tender Green Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Okra', description: 'Tender okra from Mymensingh growers, harvested fresh for home delivery pre-orders.', image: 'https://images.unsplash.com/photo-1425543103986-22abb7d7e8d2?auto=format&fit=crop&w=1200&h=800&q=80', district: 'Mymensingh', harvestOffsetDays: 9, totalKg: 250, availableKg: 250, pricePerKg: 60, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    // 7 new fish batches (Wikimedia Commons exact-species photos; Rui batch above updated)
    { title: 'Rajshahi Padma Katla - Fresh Pond Lot', operatorEmail, cropName: 'Katla Fish', description: 'Fresh katla carp sourced from Padma-side pond growers, cleaned and scheduled for delivery.', image: 'https://upload.wikimedia.org/wikipedia/commons/3/38/Catla_catla_India.jpg', district: 'Rajshahi', harvestOffsetDays: 6, totalKg: 180, availableKg: 180, pricePerKg: 420, minOrderKg: 2, deliveryCharge: 140, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Chandpur Padma Hilsa - River Catch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Hilsa Fish', description: 'River-caught hilsa from Chandpur area, handled with care for pre-order delivery after collection.', image: 'https://upload.wikimedia.org/wikipedia/commons/2/26/Tenualosa_ilisha_%28%E0%A6%87%E0%A6%B2%E0%A6%BF%E0%A6%B6%29%2C_taken_from_Chandpur_Fish_Market_%284%29.jpg', district: 'Chandpur', harvestOffsetDays: 5, totalKg: 120, availableKg: 120, pricePerKg: 1800, minOrderKg: 1, deliveryCharge: 180, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Mymensingh Pangas - Pond Harvest', operatorEmail, cropName: 'Pangas Fish', description: 'Farm-raised pangas from Mymensingh pond growers, prepared for regular household orders.', image: 'https://upload.wikimedia.org/wikipedia/commons/4/48/Pangasianodon_hypophthalmus_in_Dong_Nai_river%2C_Vietnam.png', district: 'Mymensingh', harvestOffsetDays: 8, totalKg: 300, availableKg: 300, pricePerKg: 220, minOrderKg: 2, deliveryCharge: 130, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Jashore Tilapia - Fresh Farm Batch', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Tilapia Fish', description: 'Fresh tilapia from Jashore pond farms, a practical choice for everyday family cooking.', image: 'https://upload.wikimedia.org/wikipedia/commons/b/b3/Oreochromis-niloticus-Nairobi.JPG', district: 'Jashore', harvestOffsetDays: 7, totalKg: 250, availableKg: 250, pricePerKg: 260, minOrderKg: 2, deliveryCharge: 120, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Khulna Deshi Koi - Pond Collection', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Koi Fish', description: 'Deshi koi (climbing perch) collected from Khulna-area ponds for traditional home cooking.', image: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/Anabas_testudineus.png', district: 'Khulna', harvestOffsetDays: 6, totalKg: 100, availableKg: 100, pricePerKg: 650, minOrderKg: 1, deliveryCharge: 130, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
    { title: 'Sylhet Shing - Freshwater Batch', operatorEmail, cropName: 'Shing Fish', description: 'Fresh shing catfish from Sylhet-side freshwater sources, sorted for small pre-orders.', image: 'https://upload.wikimedia.org/wikipedia/commons/5/5a/Heteropneustes_fossilis_%28Stinging_catfish%29.jpg', district: 'Sylhet', harvestOffsetDays: 9, totalKg: 80, availableKg: 80, pricePerKg: 700, minOrderKg: 1, deliveryCharge: 150, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Faridpur Pabda - River Pond Lot', operatorEmail: 'seed.operator.south@krishihaat.local', cropName: 'Pabda Fish', description: 'Small pabda catfish from Faridpur local sources, prepared for careful scheduled delivery.', image: 'https://upload.wikimedia.org/wikipedia/commons/7/7d/Ompok_pabda_20020400.jpg', district: 'Faridpur', harvestOffsetDays: 7, totalKg: 90, availableKg: 90, pricePerKg: 750, minOrderKg: 1, deliveryCharge: 140, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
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
    { batchTitle: 'Bogura Summer Tomato - Morning Pick', tranId: 'SEED-ORDER-0004', quantityKg: 10, status: 'confirmed' as const, paymentStatus: 'paid' as const },
    { batchTitle: 'Naogaon Aman Rice - New Season', tranId: 'SEED-ORDER-0005', quantityKg: 20, status: 'confirmed' as const, paymentStatus: 'paid' as const },
    { batchTitle: 'Patuakhali River Fish (Rui) - Morning Catch', tranId: 'SEED-ORDER-0006', quantityKg: 5, status: 'confirmed' as const, paymentStatus: 'paid' as const },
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

  // Reconcile availableKg for batches referenced by seeded paid orders (idempotent; includes any paid non-seed orders for same batch)
  const seededBatchTitles = [...new Set(orderSeeds.map((o) => o.batchTitle))];
  for (const title of seededBatchTitles) {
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
