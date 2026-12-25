import crypto from 'node:crypto';
import mongoose from 'mongoose';

import { buildAuth } from '../config/auth';
import { connectDB } from '../config/db';
import { env } from '../config/env';
import { BatchModel } from '../modules/batch/batch.model';
import { CropModel } from '../modules/crop/crop.model';
import { OrderModel } from '../modules/order/order.model';
import { PaymentModel } from '../modules/payment/payment.model';

export type SeedBatch = {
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

export type SeedUser = {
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

export type CropSeed = { name: string; category: string; image: string; season: string; description: string; isActive: boolean };

export type BatchSeed = {
  title: string;
  operatorEmail: string;
  cropName: string;
  category: string;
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
  displayGroup?: 'homepage' | 'harvest';
};

export const SEED_IMAGE_DOC = 'Local verified crop images in krishihaat-client/public/images/crops (see PHOTO_SOURCES.md for licenses/attribution)';

const IMG = (file: string) => `/images/crops/${file}`;

export const cropSeeds: CropSeed[] = [
  { name: 'Tomato', category: 'Vegetable', image: IMG('tomatoes-fresh.jpg'), season: 'November to March', description: 'Ripe field tomatoes for home kitchens, sourced directly from local growers.', isActive: true },
  { name: 'Potato', category: 'Vegetable', image: IMG('potatoes-fresh.jpg'), season: 'January to March', description: 'Freshly harvested potatoes suitable for daily cooking and small retail orders.', isActive: true },
  { name: 'Brinjal', category: 'Vegetable', image: IMG('eggplant-fresh.jpg'), season: 'October to March', description: 'Fresh brinjal harvested for household cooking and local delivery.', isActive: true },
  { name: 'Cauliflower', category: 'Vegetable', image: IMG('cauliflower-fresh.jpg'), season: 'December to February', description: 'Clean cauliflower heads grown in winter vegetable fields for pre-order.', isActive: true },
  { name: 'Cabbage', category: 'Vegetable', image: IMG('cabbage-fresh.jpg'), season: 'December to February', description: 'Fresh green cabbage from winter harvest, suitable for family and bulk orders.', isActive: true },
  { name: 'Carrot', category: 'Vegetable', image: IMG('carrots-fresh.jpg'), season: 'December to February', description: 'Sweet carrots from winter growers, cleaned and ready for delivery after harvest.', isActive: true },
  { name: 'Pumpkin', category: 'Vegetable', image: IMG('pumpkins-fresh.jpg'), season: 'October to February', description: 'Mature pumpkins from local farms, suitable for family orders and longer storage.', isActive: true },
  { name: 'Himsagar Mango', category: 'Fruit', image: IMG('mangoes-fresh.jpg'), season: 'May to July', description: 'Sweet Himsagar mangoes from northern Bangladesh, popular for pre-order during peak harvest.', isActive: true },
  { name: 'Aman Rice', category: 'Rice & Grain', image: IMG('rice-harvested.jpg'), season: 'November to December', description: 'Seasonal aman rice harvested and prepared by farmer groups for direct pre-order.', isActive: true },
  { name: 'Green Chili', category: 'Spice', image: IMG('green-chili-fresh.jpg'), season: 'Year-round (peak winter)', description: 'Fresh green chili harvested for regular kitchen use and local market supply.', isActive: true },
  { name: 'Red Onion', category: 'Vegetable', image: IMG('onion-red.jpg'), season: 'March to May', description: 'Fresh red onions from Pabna-area farms, sorted for cooking and storage.', isActive: true },
  { name: 'Cucumber', category: 'Vegetable', image: IMG('cucumber-fresh.jpg'), season: 'March to June', description: 'Fresh green cucumbers from field growers, ideal for everyday household use.', isActive: true },
  { name: 'Sweet Corn', category: 'Vegetable', image: IMG('corn-fresh.jpg'), season: 'August to October', description: 'Fresh sweet corn cobs harvested for family meals and local delivery.', isActive: true },
  { name: 'Garlic', category: 'Spice', image: IMG('garlic-fresh.jpg'), season: 'March to April', description: 'Locally grown garlic bulbs, cured and sorted for cooking and storage.', isActive: true },
  { name: 'Spinach', category: 'Vegetable', image: IMG('spinach-fresh.jpg'), season: 'November to February', description: 'Fresh green spinach leaves harvested for quick household delivery.', isActive: true },
  { name: 'Green Peas', category: 'Vegetable', image: IMG('green-peas-fresh.jpg'), season: 'December to February', description: 'Fresh green peas in pods, picked for home cooking and seasonal orders.', isActive: true },
  { name: 'Radish', category: 'Vegetable', image: IMG('radish-fresh.jpg'), season: 'November to February', description: 'Crisp radishes from winter growers, cleaned for local delivery.', isActive: true },
  { name: 'Bottle Gourd', category: 'Vegetable', image: IMG('bottle-gourd-fresh.jpg'), season: 'Year-round (peak summer)', description: 'Fresh bottle gourd harvested from local farms for everyday cooking.', isActive: true },
  { name: 'Green Beans', category: 'Vegetable', image: IMG('green-beans-fresh.jpg'), season: 'November to March', description: 'Tender green beans picked fresh for household orders.', isActive: true },
  { name: 'Papaya', category: 'Fruit', image: IMG('papaya-fresh.jpg'), season: 'Year-round', description: 'Fresh papaya from local growers, suitable for family meals and ripening at home.', isActive: true },
  { name: 'Watermelon', category: 'Fruit', image: IMG('watermelon-fresh.jpg'), season: 'March to June', description: 'Sweet watermelon harvested in season and sorted for delivery.', isActive: true },
  { name: 'Wheat Grain', category: 'Rice & Grain', image: IMG('wheat-grains.jpg'), season: 'March to April', description: 'Clean wheat grain from local growers, packed for household use.', isActive: true },
  { name: 'Masoor Lentil', category: 'Rice & Grain', image: IMG('lentils-masoor.jpg'), season: 'February to March', description: 'Masoor lentils cleaned and packed for everyday cooking.', isActive: true },
  { name: 'Mustard Seeds', category: 'Spice', image: IMG('mustard-seeds.jpg'), season: 'January to March', description: 'Mustard seeds from local farms, cleaned for cooking and oil making.', isActive: true },
  { name: 'Rui Fish', category: 'Fish', image: IMG('rui-fish.jpg'), season: 'Year-round (peak winter)', description: 'Freshwater rui fish from responsible local producers, prepared for scheduled delivery.', isActive: true },
  { name: 'Hilsa Fish', category: 'Fish', image: IMG('hilsa-fish.jpg'), season: 'June to September (peak)', description: 'Prized hilsa from river sources, handled carefully for scheduled pre-order delivery.', isActive: true },
  { name: 'Banana', category: 'Fruit', image: IMG('banana-fresh.jpg'), season: 'Year-round', description: 'Fresh bananas harvested from local gardens for regular household supply.', isActive: true },
  { name: 'Guava', category: 'Fruit', image: IMG('guava-fresh.jpg'), season: 'July to September', description: 'Crisp local guava picked at maturity for fresh delivery.', isActive: true },
  { name: 'Pineapple', category: 'Fruit', image: IMG('pineapple-fresh.jpg'), season: 'June to August', description: 'Sweet pineapples from hill and plain growers, sorted for delivery.', isActive: true },
  { name: 'Jackfruit', category: 'Fruit', image: IMG('jackfruit-fresh.jpg'), season: 'June to August', description: 'Seasonal jackfruit harvested at peak ripeness for pre-order.', isActive: true },
  { name: 'Coconut', category: 'Fruit', image: IMG('coconut-fresh.jpg'), season: 'Year-round', description: 'Fresh coconuts from coastal and rural growers for household use.', isActive: true },
  { name: 'Lemon', category: 'Fruit', image: IMG('lemon-fresh.jpg'), season: 'Year-round (peak summer)', description: 'Fresh lemons for cooking and drinks, sourced from local gardens.', isActive: true },
  { name: 'Sweet Potato', category: 'Vegetable', image: IMG('sweet-potato-fresh.jpg'), season: 'November to February', description: 'Sweet potatoes harvested from sandy loam fields, cleaned for delivery.', isActive: true },
  { name: 'Pointed Gourd', category: 'Vegetable', image: IMG('pointed-gourd-fresh.jpg'), season: 'April to October', description: 'Fresh pointed gourd picked for everyday Bangladeshi cooking.', isActive: true },
  { name: 'Bitter Gourd', category: 'Vegetable', image: IMG('bitter-gourd-fresh.jpg'), season: 'April to September', description: 'Fresh bitter gourd harvested for household and market orders.', isActive: true },
  { name: 'Luffa Gourd', category: 'Vegetable', image: IMG('luffa-gourd-fresh.jpg'), season: 'April to September', description: 'Tender luffa gourd from local vines, picked for fresh delivery.', isActive: true },
  { name: 'Okra', category: 'Vegetable', image: IMG('okra-fresh.jpg'), season: 'March to June', description: 'Tender okra picked fresh from grower fields for quick household delivery.', isActive: true },
  { name: 'Yardlong Bean', category: 'Vegetable', image: IMG('yardlong-bean-fresh.jpg'), season: 'March to October', description: 'Fresh yardlong beans harvested for regular cooking.', isActive: true },
  { name: 'Ginger', category: 'Spice', image: IMG('ginger-fresh.jpg'), season: 'November to January', description: 'Fresh ginger rhizomes cleaned and sorted for kitchen use.', isActive: true },
  { name: 'Turmeric', category: 'Spice', image: IMG('turmeric-fresh.jpg'), season: 'January to March', description: 'Fresh turmeric roots from local growers, suitable for cooking and processing.', isActive: true },
  { name: 'Cumin Seeds', category: 'Spice', image: IMG('cumin-seeds.jpg'), season: 'March to April', description: 'Aromatic cumin seeds cleaned and packed for spice use.', isActive: true },
  { name: 'Coriander', category: 'Spice', image: IMG('coriander-fresh.jpg'), season: 'November to February', description: 'Fresh coriander leaves harvested for everyday cooking.', isActive: true },
  { name: 'Mustard Greens', category: 'Vegetable', image: IMG('mustard-greens-fresh.jpg'), season: 'November to February', description: 'Fresh mustard greens from winter fields, picked for local delivery.', isActive: true },
  { name: 'Mung Bean', category: 'Rice & Grain', image: IMG('mung-beans.jpg'), season: 'February to April', description: 'Clean mung beans packed for household cooking and sprouting.', isActive: true },
  { name: 'Black Gram', category: 'Rice & Grain', image: IMG('black-gram.jpg'), season: 'February to April', description: 'Black gram lentils cleaned and sorted for cooking.', isActive: true },
  { name: 'Chickpeas', category: 'Rice & Grain', image: IMG('chickpeas-dried.jpg'), season: 'March to April', description: 'Dried chickpeas from local growers, packed for household use.', isActive: true },
  { name: 'Bell Pepper', category: 'Vegetable', image: IMG('bell-pepper-fresh.jpg'), season: 'December to March', description: 'Fresh bell peppers harvested for salads and cooking.', isActive: true },
  { name: 'Lettuce', category: 'Vegetable', image: IMG('lettuce-fresh.jpg'), season: 'November to February', description: 'Fresh lettuce heads grown for salads and quick household delivery.', isActive: true },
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

export function buildSeedUsers(adminEmail: string, adminPassword: string, operatorEmail: string, operatorPassword: string, userEmail: string, userPassword: string): SeedUser[] {
  return [
    { email: adminEmail, password: adminPassword, name: 'KrishiHaat Admin', role: 'admin', phone: '01711000001', district: 'Dhaka', address: 'Dhaka, Bangladesh', isVerified: false },
    { email: operatorEmail, password: operatorPassword, name: 'Rahim Agro Group', role: 'operator', phone: '01711000002', district: 'Rajshahi', address: 'Paba, Rajshahi', farmName: 'Rahim Agro Group', isVerified: true },
    { email: userEmail, password: userPassword, name: 'Nadia Rahman', role: 'user', phone: '01711000003', district: 'Dhaka', address: 'Mirpur, Dhaka', isVerified: false },
    { email: 'seed.operator.south@krishihaat.local', password: `Aa1!${crypto.randomBytes(24).toString('hex')}`, name: 'Barisal Fresh Collective', role: 'operator', phone: '01711000004', district: 'Barishal', address: 'Babuganj, Barishal', farmName: 'Barisal Fresh Collective', isVerified: true },
  ];
}

export function buildOpenBatchSeeds(operatorEmail: string): BatchSeed[] {
  const south = 'seed.operator.south@krishihaat.local';
  return [
    // Homepage (24)
    { title: 'Bogura Summer Tomato - Morning Pick', operatorEmail, cropName: 'Tomato', category: 'Vegetable', description: 'Fresh tomatoes picked for regular kitchen use, suitable for small and medium pre-orders.', image: IMG('tomatoes-fresh.jpg'), district: 'Bogura', harvestOffsetDays: 10, totalKg: 400, availableKg: 260, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Munshiganj Deshi Potato - Field Lot', operatorEmail, cropName: 'Potato', category: 'Vegetable', description: 'Freshly harvested deshi potatoes, sorted for home delivery and small shop orders.', image: IMG('potatoes-fresh.jpg'), district: 'Munshiganj', harvestOffsetDays: 14, totalKg: 800, availableKg: 800, pricePerKg: 45, minOrderKg: 5, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Narsingdi Brinjal - Fresh Morning Lot', operatorEmail: south, cropName: 'Brinjal', category: 'Vegetable', description: 'Fresh brinjal harvested in Narsingdi, selected for size and freshness before delivery.', image: IMG('eggplant-fresh.jpg'), district: 'Narsingdi', harvestOffsetDays: 8, totalKg: 350, availableKg: 350, pricePerKg: 55, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Tangail Cauliflower - Winter Field Lot', operatorEmail: south, cropName: 'Cauliflower', category: 'Vegetable', description: 'Fresh cauliflower heads from Tangail winter fields, packed for scheduled delivery.', image: IMG('cauliflower-fresh.jpg'), district: 'Tangail', harvestOffsetDays: 11, totalKg: 400, availableKg: 400, pricePerKg: 50, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Rangpur Cabbage - Green Harvest', operatorEmail, cropName: 'Cabbage', category: 'Vegetable', description: 'Firm green cabbage from Rangpur winter farms, suitable for family and bulk orders.', image: IMG('cabbage-fresh.jpg'), district: 'Rangpur', harvestOffsetDays: 13, totalKg: 700, availableKg: 700, pricePerKg: 35, minOrderKg: 5, deliveryCharge: 130, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Manikganj Carrot - Sweet Winter Batch', operatorEmail, cropName: 'Carrot', category: 'Vegetable', description: 'Sweet winter carrots from Manikganj, washed and sorted for direct pre-order.', image: IMG('carrots-fresh.jpg'), district: 'Manikganj', harvestOffsetDays: 17, totalKg: 450, availableKg: 450, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Gazipur Pumpkin - Mature Harvest Lot', operatorEmail: south, cropName: 'Pumpkin', category: 'Vegetable', description: 'Mature pumpkins from Gazipur farms, selected for size and good storage life.', image: IMG('pumpkins-fresh.jpg'), district: 'Gazipur', harvestOffsetDays: 14, totalKg: 800, availableKg: 800, pricePerKg: 35, minOrderKg: 5, deliveryCharge: 100, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Rajshahi Himsagar Mango - Early Harvest', operatorEmail, cropName: 'Himsagar Mango', category: 'Fruit', description: 'Hand-picked Himsagar mangoes from Rajshahi orchards. Pre-order now for scheduled delivery after harvest.', image: IMG('mangoes-fresh.jpg'), district: 'Rajshahi', harvestOffsetDays: 20, totalKg: 500, availableKg: 320, pricePerKg: 180, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Naogaon Aman Rice - New Season', operatorEmail, cropName: 'Aman Rice', category: 'Rice & Grain', description: 'Cleaned aman rice from Naogaon growers, available for pre-order before delivery.', image: IMG('rice-harvested.jpg'), district: 'Naogaon', harvestOffsetDays: 18, totalKg: 1000, availableKg: 760, pricePerKg: 75, minOrderKg: 10, deliveryCharge: 150, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Bogra Green Chili - Fresh Spice Lot', operatorEmail, cropName: 'Green Chili', category: 'Spice', description: 'Fresh green chili from Bogura fields, packed for regular kitchen use.', image: IMG('green-chili-fresh.jpg'), district: 'Bogura', harvestOffsetDays: 6, totalKg: 200, availableKg: 200, pricePerKg: 120, minOrderKg: 1, deliveryCharge: 80, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Pabna Red Onion - Field Fresh Lot', operatorEmail, cropName: 'Red Onion', category: 'Vegetable', description: 'Fresh red onions from Pabna fields, cured and sorted for cooking and storage.', image: IMG('onion-red.jpg'), district: 'Pabna', harvestOffsetDays: 12, totalKg: 1000, availableKg: 1000, pricePerKg: 65, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Comilla Cucumber - Fresh Field Batch', operatorEmail: south, cropName: 'Cucumber', category: 'Vegetable', description: 'Crisp green cucumbers from Comilla growers, picked close to harvest for freshness.', image: IMG('cucumber-fresh.jpg'), district: 'Comilla', harvestOffsetDays: 10, totalKg: 300, availableKg: 300, pricePerKg: 45, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Dinajpur Sweet Corn - Golden Cob Lot', operatorEmail, cropName: 'Sweet Corn', category: 'Vegetable', description: 'Sweet corn cobs harvested at the right stage for boiling and grilling.', image: IMG('corn-fresh.jpg'), district: 'Dinajpur', harvestOffsetDays: 15, totalKg: 350, availableKg: 350, pricePerKg: 60, minOrderKg: 5, deliveryCharge: 110, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Natore Garlic - Cured Bulb Batch', operatorEmail, cropName: 'Garlic', category: 'Spice', description: 'Cured garlic bulbs from Natore, sorted for strong flavor and storage.', image: IMG('garlic-fresh.jpg'), district: 'Natore', harvestOffsetDays: 22, totalKg: 250, availableKg: 250, pricePerKg: 160, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Jashore Spinach - Leafy Morning Lot', operatorEmail: south, cropName: 'Spinach', category: 'Vegetable', description: 'Fresh spinach leaves harvested in the morning for quick delivery.', image: IMG('spinach-fresh.jpg'), district: 'Jashore', harvestOffsetDays: 5, totalKg: 180, availableKg: 180, pricePerKg: 40, minOrderKg: 2, deliveryCharge: 70, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Rajshahi Green Peas - Pod Fresh Batch', operatorEmail, cropName: 'Green Peas', category: 'Vegetable', description: 'Fresh green peas in pods from Rajshahi winter fields, picked for sweetness.', image: IMG('green-peas-fresh.jpg'), district: 'Rajshahi', harvestOffsetDays: 16, totalKg: 220, availableKg: 220, pricePerKg: 90, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Tangail Radish - Crisp Winter Lot', operatorEmail: south, cropName: 'Radish', category: 'Vegetable', description: 'Crisp white radish from Tangail winter farms, cleaned for delivery.', image: IMG('radish-fresh.jpg'), district: 'Tangail', harvestOffsetDays: 9, totalKg: 400, availableKg: 400, pricePerKg: 30, minOrderKg: 5, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Mymensingh Bottle Gourd - Tender Harvest', operatorEmail: south, cropName: 'Bottle Gourd', category: 'Vegetable', description: 'Tender bottle gourds picked fresh from Mymensingh farms for home cooking.', image: IMG('bottle-gourd-fresh.jpg'), district: 'Mymensingh', harvestOffsetDays: 7, totalKg: 500, availableKg: 500, pricePerKg: 35, minOrderKg: 5, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Chuadanga Green Beans - Tender Lot', operatorEmail, cropName: 'Green Beans', category: 'Vegetable', description: 'Tender green beans from Chuadanga fields, sorted for freshness.', image: IMG('green-beans-fresh.jpg'), district: 'Chuadanga', harvestOffsetDays: 11, totalKg: 260, availableKg: 260, pricePerKg: 80, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Faridpur Papaya - Garden Fresh Batch', operatorEmail: south, cropName: 'Papaya', category: 'Fruit', description: 'Fresh papayas from Faridpur gardens, suitable for family orders.', image: IMG('papaya-fresh.jpg'), district: 'Faridpur', harvestOffsetDays: 8, totalKg: 300, availableKg: 300, pricePerKg: 50, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Noakhali Watermelon - Summer Sweet Lot', operatorEmail: south, cropName: 'Watermelon', category: 'Fruit', description: 'Sweet summer watermelons from Noakhali fields, selected for ripeness.', image: IMG('watermelon-fresh.jpg'), district: 'Noakhali', harvestOffsetDays: 25, totalKg: 1200, availableKg: 1200, pricePerKg: 35, minOrderKg: 10, deliveryCharge: 160, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'homepage' },
    { title: 'Pabna Wheat Grain - Clean Harvest', operatorEmail, cropName: 'Wheat Grain', category: 'Rice & Grain', description: 'Clean wheat grain from Pabna growers, dried and packed for household use.', image: IMG('wheat-grains.jpg'), district: 'Pabna', harvestOffsetDays: 30, totalKg: 1500, availableKg: 1500, pricePerKg: 55, minOrderKg: 10, deliveryCharge: 160, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Jhenaidah Masoor Lentil - Sorted Dal Lot', operatorEmail, cropName: 'Masoor Lentil', category: 'Rice & Grain', description: 'Sorted masoor lentils from Jhenaidah, cleaned for daily cooking.', image: IMG('lentils-masoor.jpg'), district: 'Jhenaidah', harvestOffsetDays: 19, totalKg: 600, availableKg: 600, pricePerKg: 130, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },
    { title: 'Sirajganj Mustard Seeds - Oilseed Batch', operatorEmail, cropName: 'Mustard Seeds', category: 'Spice', description: 'Clean mustard seeds from Sirajganj, suitable for oil making and cooking.', image: IMG('mustard-seeds.jpg'), district: 'Sirajganj', harvestOffsetDays: 21, totalKg: 300, availableKg: 300, pricePerKg: 110, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'homepage' },

    // Harvest (24) - includes exactly 2 fish: Rui and Hilsa
    { title: 'Patuakhali River Fish (Rui) - Morning Catch', operatorEmail: south, cropName: 'Rui Fish', category: 'Fish', description: 'Freshwater rui from local sources, scheduled for careful delivery after harvest window.', image: IMG('rui-fish.jpg'), district: 'Patuakhali', harvestOffsetDays: 7, totalKg: 150, availableKg: 90, pricePerKg: 480, minOrderKg: 2, deliveryCharge: 140, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Chandpur Padma Hilsa - River Catch', operatorEmail: south, cropName: 'Hilsa Fish', category: 'Fish', description: 'River-caught hilsa from Chandpur area, handled with care for pre-order delivery after collection.', image: IMG('hilsa-fish.jpg'), district: 'Chandpur', harvestOffsetDays: 5, totalKg: 120, availableKg: 120, pricePerKg: 1800, minOrderKg: 1, deliveryCharge: 180, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Narsingdi Banana - Garden Bunch Lot', operatorEmail: south, cropName: 'Banana', category: 'Fruit', description: 'Fresh banana bunches from Narsingdi gardens, harvested for local delivery.', image: IMG('banana-fresh.jpg'), district: 'Narsingdi', harvestOffsetDays: 6, totalKg: 500, availableKg: 500, pricePerKg: 60, minOrderKg: 5, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Barishal Guava - Crisp Orchard Batch', operatorEmail: south, cropName: 'Guava', category: 'Fruit', description: 'Crisp guavas from Barishal orchards, picked at the right maturity.', image: IMG('guava-fresh.jpg'), district: 'Barishal', harvestOffsetDays: 9, totalKg: 300, availableKg: 300, pricePerKg: 80, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Tangail Pineapple - Sweet Hill Lot', operatorEmail, cropName: 'Pineapple', category: 'Fruit', description: 'Sweet pineapples from Tangail-side growers, sorted for size and ripeness.', image: IMG('pineapple-fresh.jpg'), district: 'Tangail', harvestOffsetDays: 18, totalKg: 700, availableKg: 700, pricePerKg: 55, minOrderKg: 5, deliveryCharge: 130, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Gazipur Jackfruit - Seasonal Harvest', operatorEmail: south, cropName: 'Jackfruit', category: 'Fruit', description: 'Seasonal jackfruit from Gazipur, selected for sweet ripe segments.', image: IMG('jackfruit-fresh.jpg'), district: 'Gazipur', harvestOffsetDays: 24, totalKg: 900, availableKg: 900, pricePerKg: 70, minOrderKg: 10, deliveryCharge: 150, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Lakshmipur Coconut - Coastal Fresh Lot', operatorEmail: south, cropName: 'Coconut', category: 'Fruit', description: 'Fresh coconuts from Lakshmipur coastal growers, sorted for delivery.', image: IMG('coconut-fresh.jpg'), district: 'Lakshmipur', harvestOffsetDays: 12, totalKg: 400, availableKg: 400, pricePerKg: 70, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Sylhet Lemon - Garden Citrus Batch', operatorEmail, cropName: 'Lemon', category: 'Fruit', description: 'Fresh lemons from Sylhet gardens, packed for cooking and household use.', image: IMG('lemon-fresh.jpg'), district: 'Sylhet', harvestOffsetDays: 8, totalKg: 200, availableKg: 200, pricePerKg: 90, minOrderKg: 2, deliveryCharge: 110, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Bogura Sweet Potato - Winter Field Lot', operatorEmail, cropName: 'Sweet Potato', category: 'Vegetable', description: 'Sweet potatoes from Bogura fields, cleaned and graded for delivery.', image: IMG('sweet-potato-fresh.jpg'), district: 'Bogura', harvestOffsetDays: 16, totalKg: 700, availableKg: 700, pricePerKg: 45, minOrderKg: 5, deliveryCharge: 110, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Kushtia Pointed Gourd - Vine Fresh Batch', operatorEmail, cropName: 'Pointed Gourd', category: 'Vegetable', description: 'Fresh pointed gourds picked from Kushtia vines for everyday cooking.', image: IMG('pointed-gourd-fresh.jpg'), district: 'Kushtia', harvestOffsetDays: 7, totalKg: 280, availableKg: 280, pricePerKg: 55, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Cumilla Bitter Gourd - Fresh Green Lot', operatorEmail: south, cropName: 'Bitter Gourd', category: 'Vegetable', description: 'Fresh bitter gourds harvested for healthy home cooking and local orders.', image: IMG('bitter-gourd-fresh.jpg'), district: 'Comilla', harvestOffsetDays: 9, totalKg: 220, availableKg: 220, pricePerKg: 60, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Patuakhali Luffa Gourd - Tender Vine Lot', operatorEmail: south, cropName: 'Luffa Gourd', category: 'Vegetable', description: 'Tender luffa gourds from Patuakhali farms, picked for fresh delivery.', image: IMG('luffa-gourd-fresh.jpg'), district: 'Patuakhali', harvestOffsetDays: 8, totalKg: 260, availableKg: 260, pricePerKg: 45, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Mymensingh Okra - Tender Green Batch', operatorEmail: south, cropName: 'Okra', category: 'Vegetable', description: 'Tender okra from Mymensingh growers, harvested fresh for home delivery pre-orders.', image: IMG('okra-fresh.jpg'), district: 'Mymensingh', harvestOffsetDays: 9, totalKg: 250, availableKg: 250, pricePerKg: 60, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Khulna Yardlong Bean - Fresh Vine Lot', operatorEmail: south, cropName: 'Yardlong Bean', category: 'Vegetable', description: 'Fresh yardlong beans from Khulna-area growers, picked for tenderness.', image: IMG('yardlong-bean-fresh.jpg'), district: 'Khulna', harvestOffsetDays: 7, totalKg: 240, availableKg: 240, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 100, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Rangamati Ginger - Fresh Rhizome Lot', operatorEmail, cropName: 'Ginger', category: 'Spice', description: 'Fresh ginger rhizomes from hill-area growers, cleaned for cooking use.', image: IMG('ginger-fresh.jpg'), district: 'Rangamati', harvestOffsetDays: 20, totalKg: 300, availableKg: 300, pricePerKg: 180, minOrderKg: 2, deliveryCharge: 140, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Natore Turmeric - Golden Root Batch', operatorEmail, cropName: 'Turmeric', category: 'Spice', description: 'Fresh turmeric roots from Natore, sorted for home and small business use.', image: IMG('turmeric-fresh.jpg'), district: 'Natore', harvestOffsetDays: 23, totalKg: 260, availableKg: 260, pricePerKg: 160, minOrderKg: 2, deliveryCharge: 110, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Naogaon Cumin Seeds - Aromatic Spice Lot', operatorEmail, cropName: 'Cumin Seeds', category: 'Spice', description: 'Aromatic cumin seeds cleaned and packed for household spice use.', image: IMG('cumin-seeds.jpg'), district: 'Naogaon', harvestOffsetDays: 26, totalKg: 150, availableKg: 150, pricePerKg: 420, minOrderKg: 1, deliveryCharge: 100, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Jashore Coriander - Fresh Leaf Batch', operatorEmail: south, cropName: 'Coriander', category: 'Spice', description: 'Fresh coriander leaves from Jashore growers, harvested for aroma and freshness.', image: IMG('coriander-fresh.jpg'), district: 'Jashore', harvestOffsetDays: 6, totalKg: 120, availableKg: 120, pricePerKg: 90, minOrderKg: 1, deliveryCharge: 70, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Kushtia Mustard Greens - Winter Leaf Lot', operatorEmail, cropName: 'Mustard Greens', category: 'Vegetable', description: 'Fresh mustard greens from Kushtia winter fields, picked for same-week delivery.', image: IMG('mustard-greens-fresh.jpg'), district: 'Kushtia', harvestOffsetDays: 7, totalKg: 220, availableKg: 220, pricePerKg: 35, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Patuakhali Mung Bean - Clean Dal Lot', operatorEmail: south, cropName: 'Mung Bean', category: 'Rice & Grain', description: 'Clean mung beans from Patuakhali growers, packed for cooking and sprouting.', image: IMG('mung-beans.jpg'), district: 'Patuakhali', harvestOffsetDays: 28, totalKg: 400, availableKg: 400, pricePerKg: 140, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Rajbari Black Gram - Sorted Dal Batch', operatorEmail, cropName: 'Black Gram', category: 'Rice & Grain', description: 'Sorted black gram lentils from Rajbari, cleaned for household use.', image: IMG('black-gram.jpg'), district: 'Rajbari', harvestOffsetDays: 27, totalKg: 350, availableKg: 350, pricePerKg: 150, minOrderKg: 5, deliveryCharge: 110, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Ishwardi Chickpeas - Dry Grain Lot', operatorEmail, cropName: 'Chickpeas', category: 'Rice & Grain', description: 'Dried chickpeas from Ishwardi fields, cleaned and packed for delivery.', image: IMG('chickpeas-dried.jpg'), district: 'Pabna', harvestOffsetDays: 29, totalKg: 500, availableKg: 500, pricePerKg: 125, minOrderKg: 5, deliveryCharge: 120, status: 'open', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group', displayGroup: 'harvest' },
    { title: 'Jessore Bell Pepper - Colorful Harvest', operatorEmail: south, cropName: 'Bell Pepper', category: 'Vegetable', description: 'Fresh bell peppers from Jessore growers, selected for color and firmness.', image: IMG('bell-pepper-fresh.jpg'), district: 'Jashore', harvestOffsetDays: 13, totalKg: 180, availableKg: 180, pricePerKg: 160, minOrderKg: 2, deliveryCharge: 90, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
    { title: 'Gazipur Lettuce - Fresh Leaf Lot', operatorEmail: south, cropName: 'Lettuce', category: 'Vegetable', description: 'Fresh lettuce heads from Gazipur growers, harvested for crisp salads.', image: IMG('lettuce-fresh.jpg'), district: 'Gazipur', harvestOffsetDays: 6, totalKg: 160, availableKg: 160, pricePerKg: 70, minOrderKg: 2, deliveryCharge: 80, status: 'open', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective', displayGroup: 'harvest' },
  ];
}

export function buildHistoryBatchSeeds(operatorEmail: string): BatchSeed[] {
  const south = 'seed.operator.south@krishihaat.local';
  return [
    { title: 'Rajshahi Himsagar Mango - Dispatched Batch', operatorEmail, cropName: 'Himsagar Mango', category: 'Fruit', description: 'Previous mango batch that has been dispatched to buyers after confirmation.', image: IMG('mangoes-fresh.jpg'), district: 'Rajshahi', harvestOffsetDays: -5, totalKg: 200, availableKg: 150, pricePerKg: 175, minOrderKg: 5, deliveryCharge: 120, status: 'dispatched', operatorName: 'Rahim Agro Group', farmName: 'Rahim Agro Group' },
    { title: 'Barishal Mustard Honey - Delivered Batch', operatorEmail: south, cropName: 'Mustard Seeds', category: 'Spice', description: 'Completed mustard seed batch delivered to buyers from the previous harvest window.', image: IMG('mustard-seeds.jpg'), district: 'Barishal', harvestOffsetDays: -12, totalKg: 80, availableKg: 70, pricePerKg: 620, minOrderKg: 1, deliveryCharge: 100, status: 'delivered', operatorName: 'Barisal Fresh Collective', farmName: 'Barisal Fresh Collective' },
  ];
}

export const orderSeeds = [
  { batchTitle: 'Rajshahi Himsagar Mango - Dispatched Batch', tranId: 'SEED-ORDER-0001', quantityKg: 10, status: 'dispatched' as const, paymentStatus: 'paid' as const },
  { batchTitle: 'Barishal Mustard Honey - Delivered Batch', tranId: 'SEED-ORDER-0002', quantityKg: 2, status: 'delivered' as const, paymentStatus: 'paid' as const },
  { batchTitle: 'Rajshahi Himsagar Mango - Early Harvest', tranId: 'SEED-ORDER-0003', quantityKg: 10, status: 'confirmed' as const, paymentStatus: 'paid' as const },
  { batchTitle: 'Bogura Summer Tomato - Morning Pick', tranId: 'SEED-ORDER-0004', quantityKg: 10, status: 'confirmed' as const, paymentStatus: 'paid' as const },
  { batchTitle: 'Naogaon Aman Rice - New Season', tranId: 'SEED-ORDER-0005', quantityKg: 20, status: 'confirmed' as const, paymentStatus: 'paid' as const },
  { batchTitle: 'Patuakhali River Fish (Rui) - Morning Catch', tranId: 'SEED-ORDER-0006', quantityKg: 5, status: 'confirmed' as const, paymentStatus: 'paid' as const },
];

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

export function assertSafeDevDatabase(uri: string): string {
  let dbName = '';
  try {
    const parsed = new URL(uri);
    dbName = (parsed.pathname || '').replace(/^\//, '').trim();
  } catch {
    // mongodb+srv URIs parse fine as URL in Node; if not, leave unknown.
  }
  const normalized = dbName.toLowerCase();
  const allowed = ['krishihaat_dev', 'krishihaat_development', 'krishihaat_local', 'krishihaat_test', 'krishihaat_sandbox'];
  const looksDev = allowed.includes(normalized) || /(^|[_-])(dev|development|local|test|sandbox)([_-]|$)/.test(normalized);
  if (!dbName || !looksDev) {
    throw new Error(
      `Refusing to seed: database name ${dbName || '(unknown)'} is not positively identified as development. Allowed explicit dev names: ${allowed.join(', ')} (or names containing dev/development/local/test/sandbox). No data was written.`
    );
  }
  if (!process.argv.includes('--confirm-dev-seed')) {
    throw new Error('Refusing to seed without explicit confirmation. Re-run with --confirm-dev-seed after verifying the target development database. No data was written.');
  }
  return dbName;
}

export function getSeedPlan(operatorEmail: string) {
  const open = buildOpenBatchSeeds(operatorEmail);
  const history = buildHistoryBatchSeeds(operatorEmail);
  return { cropSeeds, openBatches: open, historyBatches: history, batches: [...open, ...history], orderSeeds };
}

async function main(): Promise<void> {
  const adminEmail = required('SEED_ADMIN_EMAIL').toLowerCase();
  const adminPassword = required('SEED_ADMIN_PASSWORD');
  const operatorEmail = required('SEED_OPERATOR_EMAIL').toLowerCase();
  const operatorPassword = required('SEED_OPERATOR_PASSWORD');
  const userEmail = required('SEED_USER_EMAIL').toLowerCase();
  const userPassword = required('SEED_USER_PASSWORD');

  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  const safeDbName = assertSafeDevDatabase(env.MONGODB_URI);
  console.log('[seed] Dev database verified (name only):', safeDbName);
  console.log('[seed] Explicit confirmation flag present: --confirm-dev-seed');
  await connectDB(env.MONGODB_URI);
  const auth = buildAuth();

  const users = buildSeedUsers(adminEmail, adminPassword, operatorEmail, operatorPassword, userEmail, userPassword);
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

  const { batches: batchSeeds } = getSeedPlan(operatorEmail);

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
          ...(b.displayGroup ? { displayGroup: b.displayGroup } : {}),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
  }

  // Seed a few paid orders + VALID payment records tied to deterministic tranIds
  const buyer = await mongoose.connection.db!.collection('user').findOne({ email: userEmail.toLowerCase() });
  if (!buyer) throw new Error('Seed buyer not found after upsert.');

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

if (require.main === module) {
  main().catch((error) => {
    console.error('[seed] failed:', error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  });
}
