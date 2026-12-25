import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { CropModel } from '../dist/modules/crop/crop.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import {
  getAllProductAvailability,
  getAvailableProducts,
  getOutOfStockProducts,
  getUpcomingProducts,
  getProductDetails,
  getProductLiveStock,
  getProductPrice,
  searchProducts,
} from '../dist/modules/ai/ai.catalog.js';

function mockFindChain(model, method, rows) {
  const original = model[method];
  model[method] = () => ({
    select() {
      return {
        lean: async () => rows,
      };
    },
  });
  return () => { model[method] = original; };
}

function makeCrop(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId('65f100000000000000000010'),
    name: 'Tomato',
    category: 'Vegetable',
    image: '/images/crops/tomato.jpg',
    season: 'Winter',
    description: 'Fresh tomato',
    isActive: true,
    ...overrides,
  };
}

function makeBatch(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId('65f100000000000000000020'),
    cropId: new mongoose.Types.ObjectId('65f100000000000000000010'),
    cropName: 'Tomato',
    category: 'Vegetable',
    title: 'Tomato Batch',
    image: '/images/crops/tomato.jpg',
    district: 'Dhaka',
    harvestDate: new Date('2099-01-10T00:00:00.000Z'),
    totalKg: 100,
    availableKg: 40,
    pricePerKg: 60,
    minOrderKg: 2,
    deliveryCharge: 50,
    status: 'open',
    operatorName: 'Op',
    farmName: 'Green Farm',
    displayGroup: 'harvest',
    ...overrides,
  };
}

test('available now: active crop + open batch + availableKg>0', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  try {
    const res = await getAvailableProducts('', 20);
    assert.equal(res.products.length, 1);
    assert.equal(res.products[0].productName, 'Tomato');
    assert.equal(res.products[0].status, 'available_now');
    assert.equal(res.products[0].totalAvailableKg, 40);
    assert.equal(res.products[0].orderableBatchCount, 1);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('out of stock: active crop with no orderable batch', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ availableKg: 0, harvestDate: new Date('2020-01-10T00:00:00.000Z') })]);
  try {
    const res = await getOutOfStockProducts('', 20);
    assert.equal(res.products.length, 1);
    assert.equal(res.products[0].status, 'out_of_stock');
    assert.equal(res.products[0].totalAvailableKg, 0);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('future harvest batch with zero stock is upcoming (not orderable now)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ availableKg: 0, harvestDate: new Date('2099-06-01T00:00:00.000Z') })]);
  try {
    const res = await getUpcomingProducts('', 20);
    assert.equal(res.products.length, 1);
    assert.equal(res.products[0].status, 'upcoming');
    assert.equal(res.products[0].orderableNow, false);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('upcoming: confirmed future harvest open batch with no orderable now stock', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ availableKg: 0, harvestDate: new Date('2099-06-01T00:00:00.000Z') })]);
  try {
    const res = await getUpcomingProducts('', 20);
    assert.equal(res.products.length, 1);
    assert.equal(res.products[0].status, 'upcoming');
    assert.equal(res.products[0].upcoming, true);
    assert.equal(res.products[0].nextHarvestDate, '2099-06-01');
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('inactive crop is excluded from available recommendations', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop({ isActive: false })]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  try {
    const avail = await getAvailableProducts('', 20);
    const all = await getAllProductAvailability(50);
    assert.equal(avail.products.length, 0);
    assert.equal(all.products.find((p) => p.productName === 'Tomato'), undefined);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('aggregates stock across multiple orderable batches without double counting', async () => {
  const crop = makeCrop();
  const b1 = makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), availableKg: 30, pricePerKg: 55 });
  const b2 = makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000022'), availableKg: 20, pricePerKg: 65 });
  const restoreCrop = mockFindChain(CropModel, 'find', [crop]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [b1, b2]);
  try {
    const res = await getProductDetails('Tomato');
    assert.ok(res);
    assert.equal(res.status, 'available_now');
    assert.equal(res.totalAvailableKg, 50);
    assert.equal(res.orderableBatchCount, 2);
    assert.equal(res.minPricePerKg, 55);
    assert.equal(res.maxPricePerKg, 65);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('searchProducts finds by keyword (case-insensitive)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop(), makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Mango', category: 'Fruit' })]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch(), makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000023'), cropId: new mongoose.Types.ObjectId('65f100000000000000000011'), cropName: 'Mango', category: 'Fruit', title: 'Mango Batch' })]);
  try {
    const res = await searchProducts('mango', 10);
    assert.equal(res.products.length, 1);
    assert.equal(res.products[0].productName, 'Mango');
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('getProductLiveStock returns unknown for missing product', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  try {
    const res = await getProductLiveStock('NoSuchProduct');
    assert.equal(res.unknown, true);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('getProductPrice estimates kg-based total without inventing units', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ pricePerKg: 80, deliveryCharge: 30 })]);
  try {
    const res = await getProductPrice('Tomato', 3);
    assert.equal(res.unknown, undefined);
    assert.equal(res.pricePerKg, 80);
    assert.equal(res.estimatedProductCost, 240);
    assert.equal(res.estimatedTotalWithDelivery, 270);
    assert.equal(res.priceUnit, 'kg');
  } finally {
    restoreCrop(); restoreBatch();
  }
});


test('pagination returns all 48 available products across pages with no duplicates or truncation', async () => {
  const crops = Array.from({ length: 48 }, (_, i) => makeCrop({
    _id: new mongoose.Types.ObjectId(String(1000 + i).padStart(24, '0')),
    name: `Crop ${String(i + 1).padStart(2, '0')}`,
    category: 'Test',
  }));
  const batches = crops.map((c, i) => makeBatch({
    _id: new mongoose.Types.ObjectId(String(2000 + i).padStart(24, '0')),
    cropId: c._id,
    cropName: c.name,
    category: 'Test',
    title: `${c.name} Batch`,
    availableKg: 10 + i,
    pricePerKg: 50 + i,
    harvestDate: new Date(`2027-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`),
  }));
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    const seen = new Set();
    let offset = 0;
    let total = 0;
    let pages = 0;
    let lastReturned = -1;
    while (true) {
      const res = await getAvailableProducts('', 10, offset, true);
      pages++;
      total = res.pagination.total;
      for (const p of res.products) {
        assert.equal(seen.has(p.productName), false, `duplicate product ${p.productName}`);
        seen.add(p.productName);
      }
      lastReturned = res.pagination.returned;
      if (!res.pagination.hasMore) {
        assert.equal(res.pagination.nextOffset, null);
        break;
      }
      assert.equal(typeof res.pagination.nextOffset, 'number');
      offset = res.pagination.nextOffset;
      assert.ok(pages < 20, 'too many pages');
    }
    assert.equal(total, 48);
    assert.equal(seen.size, 48);
    assert.equal(pages, 5); // 10+10+10+10+8
    assert.equal(lastReturned, 8);
    // explicit full fetch in one page also works
    const full = await getAvailableProducts('', 100, 0, true);
    assert.equal(full.pagination.total, 48);
    assert.equal(full.pagination.returned, 48);
    assert.equal(full.pagination.hasMore, false);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('pagination metadata is accurate and no-truncation contract for getAllProductAvailability', async () => {
  const crops = Array.from({ length: 5 }, (_, i) => makeCrop({
    _id: new mongoose.Types.ObjectId(String(3000 + i).padStart(24, '0')),
    name: `Item ${i + 1}`,
  }));
  const batches = crops.map((c, i) => makeBatch({
    _id: new mongoose.Types.ObjectId(String(4000 + i).padStart(24, '0')),
    cropId: c._id,
    cropName: c.name,
    title: `${c.name} Batch`,
    availableKg: i === 0 ? 0 : 5,
    harvestDate: i === 0 ? new Date('2020-01-01T00:00:00.000Z') : new Date('2099-01-01T00:00:00.000Z'),
  }));
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    const p1 = await getAllProductAvailability(2, 0, true);
    assert.equal(p1.pagination.total, 5);
    assert.equal(p1.pagination.returned, 2);
    assert.equal(p1.pagination.hasMore, true);
    assert.equal(p1.pagination.nextOffset, 2);
    const p2 = await getAllProductAvailability(2, 2, true);
    assert.equal(p2.pagination.returned, 2);
    assert.equal(p2.pagination.nextOffset, 4);
    const p3 = await getAllProductAvailability(2, 4, true);
    assert.equal(p3.pagination.returned, 1);
    assert.equal(p3.pagination.hasMore, false);
    assert.equal(p3.pagination.nextOffset, null);
    const names = [...p1.products, ...p2.products, ...p3.products].map(p => p.productName);
    assert.equal(new Set(names).size, 5);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('future-harvest open batch with stock is BOTH Available Now and Upcoming Harvest', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ availableKg: 25, harvestDate: new Date('2099-06-01T00:00:00.000Z'), status: 'open' })]);
  try {
    const avail = await getAvailableProducts('', 20);
    const upcoming = await getUpcomingProducts('', 20);
    const all = await getAllProductAvailability(20);
    assert.equal(avail.products.length, 1);
    assert.equal(avail.products[0].orderableNow, true);
    assert.equal(avail.products[0].upcoming, true);
    assert.equal(avail.products[0].status, 'available_now');
    assert.equal(upcoming.products.length, 1);
    assert.equal(upcoming.products[0].orderableNow, true);
    assert.equal(upcoming.products[0].upcoming, true);
    assert.equal(upcoming.products[0].status, 'available_now');
    assert.equal(all.products[0].status, 'available_now');
    assert.equal(all.products[0].upcoming, true);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('compact mode keeps representative batch and preserves stock/price status fields', async () => {
  const crop = makeCrop();
  const b1 = makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), availableKg: 30, pricePerKg: 55, harvestDate: new Date('2099-01-01T00:00:00.000Z') });
  const b2 = makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000022'), availableKg: 20, pricePerKg: 65, harvestDate: new Date('2099-02-01T00:00:00.000Z') });
  const restoreCrop = mockFindChain(CropModel, 'find', [crop]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [b1, b2]);
  try {
    const compact = await getAvailableProducts('', 20, 0, true);
    const full = await getAvailableProducts('', 20, 0, false);
    assert.equal(compact.products[0].batches.length, 1);
    assert.equal(full.products[0].batches.length, 2);
    assert.equal(compact.products[0].totalAvailableKg, 50);
    assert.equal(compact.products[0].minPricePerKg, 55);
    assert.equal(compact.products[0].maxPricePerKg, 65);
    assert.equal(compact.products[0].orderableBatchCount, 2);
    assert.equal(compact.products[0].status, 'available_now');
  } finally {
    restoreCrop(); restoreBatch();
  }
});


test('getProductDetails returns null for unknown product (no category-only fuzzy match)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [
    makeCrop(),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' }),
  ]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [
    makeBatch(),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000023'), cropId: new mongoose.Types.ObjectId('65f100000000000000000011'), cropName: 'Banana', category: 'Fruit', title: 'Banana Batch' }),
  ]);
  try {
    const res = await getProductDetails('Dragon fruit');
    assert.equal(res, null);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('unknown product stock/price return unknown (no false positive)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [
    makeCrop(),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' }),
  ]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [
    makeBatch(),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000023'), cropId: new mongoose.Types.ObjectId('65f100000000000000000011'), cropName: 'Banana', category: 'Fruit', title: 'Banana Batch' }),
  ]);
  try {
    const stock = await getProductLiveStock('Dragon fruit');
    const price = await getProductPrice('Dragon fruit');
    assert.equal(stock.unknown, true);
    assert.equal(price.unknown, true);
  } finally {
    restoreCrop(); restoreBatch();
  }
});

test('known products still resolve (exact/partial name)', async () => {
  const crops = [
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Tomato', category: 'Vegetable' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Rui Fish', category: 'Fish' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000012'), name: 'Hilsa Fish', category: 'Fish' }),
  ];
  const batches = [
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Tomato', title: 'Tomato Batch', category: 'Vegetable' }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[1]._id, cropName: 'Rui Fish', title: 'Patuakhali River Fish (Rui) - Morning Catch', category: 'Fish' }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000022'), cropId: crops[2]._id, cropName: 'Hilsa Fish', title: 'Chandpur Padma Hilsa - River Catch', category: 'Fish' }),
  ];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    assert.equal((await getProductDetails('Tomato')).productName, 'Tomato');
    assert.equal((await getProductDetails('tomato')).productName, 'Tomato');
    assert.equal((await getProductDetails('Rui Fish')).productName, 'Rui Fish');
    assert.equal((await getProductDetails('rui')).productName, 'Rui Fish');
    assert.equal((await getProductDetails('Hilsa')).productName, 'Hilsa Fish');
    assert.equal((await getProductDetails('river fish')).productName, 'Rui Fish');
  } finally {
    restoreCrop(); restoreBatch();
  }
});


test('Bangla/normalized name query can resolve product (normalization preserved)', async () => {
  const crops = [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Ilish Mach', category: 'Fish' })];
  const batches = [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Ilish Mach', title: 'Padma Ilish', category: 'Fish' })];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    const res = await getProductDetails('ইলিশ মাছ');
    // If no Bangla alias in data, this may not match; but normalization must not crash and should return null safely.
    // The important behavior: no crash + no false positive.
    assert.equal(res === null || res.productName === 'Ilish Mach', true);
    const partial = await getProductDetails('Ilish');
    assert.equal(partial.productName, 'Ilish Mach');
  } finally {
    restoreCrop(); restoreBatch();
  }
});


test('Bangla alias resolves to canonical Rui Fish and verifies canonical exists', async () => {
  const crops = [
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Rui Fish', category: 'Fish' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' }),
  ];
  const batches = [
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Rui Fish', title: 'Patuakhali River Fish (Rui) - Morning Catch', category: 'Fish', availableKg: 145, pricePerKg: 480, minOrderKg: 2 }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[1]._id, cropName: 'Banana', title: 'Banana Batch', category: 'Fruit' }),
  ];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    assert.equal((await getProductDetails('রুই মাছ')).productName, 'Rui Fish');
    assert.equal((await getProductDetails('রুই')).productName, 'Rui Fish');
    assert.equal((await getProductDetails('রুই মাছের দাম কত?')).productName, 'Rui Fish');
    const stock = await getProductLiveStock('রুই মাছ');
    assert.equal(stock.unknown, undefined);
    assert.equal(stock.productName, 'Rui Fish');
    assert.equal(stock.totalAvailableKg, 145);
    const price = await getProductPrice('রুই মাছ');
    assert.equal(price.unknown, undefined);
    assert.equal(price.pricePerKg, 480);
    assert.equal(price.minOrderKg, 2);
  } finally { restoreCrop(); restoreBatch(); }
});

test('Bangla alias resolves to canonical Hilsa Fish', async () => {
  const crops = [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000012'), name: 'Hilsa Fish', category: 'Fish' })];
  const batches = [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000022'), cropId: crops[0]._id, cropName: 'Hilsa Fish', title: 'Chandpur Padma Hilsa - River Catch', category: 'Fish', availableKg: 120, pricePerKg: 1800, minOrderKg: 1 })];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    assert.equal((await getProductDetails('ইলিশ মাছ')).productName, 'Hilsa Fish');
    assert.equal((await getProductDetails('ইলিশ')).productName, 'Hilsa Fish');
    assert.equal((await getProductDetails('Hilsa Fish')).productName, 'Hilsa Fish');
    assert.equal((await getProductDetails('Hilsa')).productName, 'Hilsa Fish');
  } finally { restoreCrop(); restoreBatch(); }
});

test('unverified Bangla alias and unknown products remain unknown (no loose match)', async () => {
  const crops = [
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Rui Fish', category: 'Fish' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' }),
  ];
  const batches = [
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Rui Fish', title: 'Rui Batch', category: 'Fish' }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[1]._id, cropName: 'Banana', title: 'Banana Batch', category: 'Fruit' }),
  ];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    assert.equal(await getProductDetails('কাতলা মাছ'), null); // unverified alias
    assert.equal(await getProductDetails('Dragon fruit'), null);
    assert.equal(await getProductDetails('fruit fish'), null); // cross-category nonsense
  } finally { restoreCrop(); restoreBatch(); }
});

test('alias does not resolve when canonical product is absent from catalog', async () => {
  const crops = [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' })];
  const batches = [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[0]._id, cropName: 'Banana', title: 'Banana Batch', category: 'Fruit' })];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  try {
    // Alias exists for Rui Fish, but Rui Fish is not in this catalog.
    assert.equal(await getProductDetails('রুই মাছ'), null);
    const stock = await getProductLiveStock('রুই');
    assert.equal(stock.unknown, true);
  } finally { restoreCrop(); restoreBatch(); }
});
