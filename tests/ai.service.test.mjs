import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { CropModel } from '../dist/modules/crop/crop.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { askHarvestAssistant } from '../dist/modules/ai/ai.service.js';

function mockFindChain(model, method, rows) {
  const original = model[method];
  model[method] = () => ({
    select() {
      return { lean: async () => rows };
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

function textResponse(text) {
  return { text, candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] };
}
function toolCallResponse(name, args) {
  return { candidates: [{ content: { parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }] };
}

test('unknown product returns empty recommendations (no unrelated leakage)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop(), makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' })]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch(), makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000023'), cropId: new mongoose.Types.ObjectId('65f100000000000000000011'), cropName: 'Banana', category: 'Fruit', title: 'Banana Batch', availableKg: 20 })]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getProductDetails', { query: 'Dragon fruit' });
    return textResponse('KrishiHaat catalog-e Dragon fruit nei.');
  } } };
  try {
    const res = await askHarvestAssistant('Dragon fruit available?', { aiClient, sleepFn: async () => {} });
    assert.equal(res.answer.includes('Dragon fruit'), true);
    assert.deepEqual(res.recommendedBatches, []);
  } finally { restoreCrop(); restoreBatch(); }
});

test('known product can return recommendations', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getProductDetails', { query: 'Tomato' });
    return textResponse('Tomato available.');
  } } };
  try {
    const res = await askHarvestAssistant('Tomato price?', { aiClient, sleepFn: async () => {} });
    assert.equal(res.recommendedBatches.length, 1);
    assert.equal(res.recommendedBatches[0].title, 'Tomato Batch');
  } finally { restoreCrop(); restoreBatch(); }
});

test('retryable transient error retries once then succeeds', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) throw Object.assign(new Error('Service unavailable (503)'), { status: 503 });
    return textResponse('Recovered answer');
  } } };
  try {
    const res = await askHarvestAssistant('Hello tomato', { aiClient, sleepFn: async () => {} });
    assert.equal(res.answer, 'Recovered answer');
    assert.equal(calls, 2);
  } finally { restoreCrop(); restoreBatch(); }
});

test('second transient failure stops after max attempts', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    throw Object.assign(new Error('Service unavailable (503)'), { status: 503 });
  } } };
  try {
    await assert.rejects(() => askHarvestAssistant('Hello tomato', { aiClient, sleepFn: async () => {} }), (err) => {
      assert.equal(err.statusCode, 503);
      return true;
    });
    assert.equal(calls, 2);
  } finally { restoreCrop(); restoreBatch(); }
});

test('non-retryable auth/config error is not retried', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    throw new Error('API key invalid');
  } } };
  try {
    await assert.rejects(() => askHarvestAssistant('Hello tomato', { aiClient, sleepFn: async () => {} }), (err) => {
      assert.equal(err.statusCode, 503);
      return true;
    });
    assert.equal(calls, 1);
  } finally { restoreCrop(); restoreBatch(); }
});

test('deterministic complete-list request bypasses Gemini', async () => {
  const crops = Array.from({ length: 3 }, (_, i) => makeCrop({ _id: new mongoose.Types.ObjectId(String(1000+i).padStart(24,'0')), name: `Crop ${i+1}` }));
  const batches = crops.map((c, i) => makeBatch({ _id: new mongoose.Types.ObjectId(String(2000+i).padStart(24,'0')), cropId: c._id, cropName: c.name, title: `${c.name} Batch` }));
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => { calls++; throw new Error('should not be called'); } } };
  try {
    const res = await askHarvestAssistant('আজকে কোন কোন পণ্য পাওয়া যাচ্ছে?', { aiClient, sleepFn: async () => {} });
    assert.equal(calls, 0);
    assert.match(res.answer, /no truncation/);
    assert.ok(res.answer.includes('মোট দেখানো হয়েছে: 3/3'));
    assert.equal(Array.isArray(res.recommendedBatches), true);
  } finally { restoreCrop(); restoreBatch(); }
});

test('loop exhaustion returns controlled 502 when model never returns text', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    // always return a tool call to consume rounds
    return toolCallResponse('getProductLiveStock', { query: 'Tomato' });
  } } };
  try {
    await assert.rejects(() => askHarvestAssistant('Tomato stock?', { aiClient, sleepFn: async () => {} }), (err) => {
      assert.equal(err.statusCode, 502);
      return true;
    });
    assert.equal(calls, 3);
  } finally { restoreCrop(); restoreBatch(); }
});


test('nudge path is bounded (no infinite loop)', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    return { candidates: [{ content: { parts: [{ text: '' }] }, finishReason: 'STOP' }] };
  } } };
  try {
    await assert.rejects(() => askHarvestAssistant('Tomato stock?', { aiClient, sleepFn: async () => {} }), (err) => {
      assert.equal(err.statusCode, 502);
      return true;
    });
    // one nudge allowed, then controlled exhaustion within MAX_TOOL_ROUNDS
    assert.ok(calls <= 3);
  } finally { restoreCrop(); restoreBatch(); }
});

test('timeout error is classified as 504 and not retried after deadline/budget exhaustion', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  let t = 0;
  const now = () => t;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    // simulate timeout error; advance time so no retry budget remains
    t += 25000;
    const err = new Error('Gemini request timed out');
    throw err;
  } } };
  try {
    await assert.rejects(() => askHarvestAssistant('Tomato stock?', { aiClient, sleepFn: async () => {}, now }), (err) => {
      assert.equal(err.statusCode, 504);
      return true;
    });
    assert.equal(calls, 1);
  } finally { restoreCrop(); restoreBatch(); }
});


test('Bangla alias query resolves to real product and keeps recommendations', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Rui Fish', category: 'Fish' })]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: new mongoose.Types.ObjectId('65f100000000000000000011'), cropName: 'Rui Fish', title: 'Rui Batch', category: 'Fish', availableKg: 145, pricePerKg: 480, minOrderKg: 2 })]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getProductDetails', { query: 'রুই মাছ' });
    return textResponse('Rui Fish price is 480/kg.');
  } } };
  try {
    const res = await askHarvestAssistant('রুই মাছ কত টাকা কেজি?', { aiClient, sleepFn: async () => {} });
    assert.equal(res.recommendedBatches.length, 1);
    assert.equal(res.recommendedBatches[0].title, 'Rui Batch');
  } finally { restoreCrop(); restoreBatch(); }
});


test('specific-product query ignores broad list tool recommendations and keeps resolved product only', async () => {
  const crops = [
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Rui Fish', category: 'Fish' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Banana', category: 'Fruit' }),
  ];
  const batches = [
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Rui Fish', title: 'Rui Batch', category: 'Fish', availableKg: 145, pricePerKg: 480, minOrderKg: 2 }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[1]._id, cropName: 'Banana', title: 'Banana Batch', category: 'Fruit', availableKg: 20 }),
  ];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getAvailableProducts', { query: '' });
    if (calls === 2) return toolCallResponse('getProductDetails', { query: 'Rui Fish' });
    return textResponse('Rui Fish min order is 2kg.');
  } } };
  try {
    const res = await askHarvestAssistant('Rui fish minimum order?', { aiClient, sleepFn: async () => {} });
    assert.deepEqual(res.recommendedBatches, [{ id: '65f100000000000000000020', title: 'Rui Batch' }]);
  } finally { restoreCrop(); restoreBatch(); }
});

test('broad list tool alone does not produce recommendations for specific-product flow', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop()]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch()]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getAvailableProducts', { query: '' });
    return textResponse('Rui info not found from list.');
  } } };
  try {
    const res = await askHarvestAssistant('Rui fish minimum order?', { aiClient, sleepFn: async () => {} });
    assert.deepEqual(res.recommendedBatches, []);
  } finally { restoreCrop(); restoreBatch(); }
});

test('specific product price tool resolves identity but no batch recommendations when payload has no batches', async () => {
  const restoreCrop = mockFindChain(CropModel, 'find', [makeCrop({ name: 'Rui Fish', category: 'Fish' })]);
  const restoreBatch = mockFindChain(BatchModel, 'find', [makeBatch({ cropName: 'Rui Fish', title: 'Rui Batch', category: 'Fish', availableKg: 145, pricePerKg: 480, minOrderKg: 2 })]);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getAvailableProducts', { query: '' });
    if (calls === 2) return toolCallResponse('getProductPrice', { query: 'Rui Fish' });
    return textResponse('Rui Fish is 480/kg.');
  } } };
  try {
    const res = await askHarvestAssistant('Rui fish price?', { aiClient, sleepFn: async () => {} });
    // no unrelated list batches; getProductPrice payload has no batches so none collected
    assert.deepEqual(res.recommendedBatches, []);
  } finally { restoreCrop(); restoreBatch(); }
});

test('duplicate valid batches remain deduped and max 5 preserved', async () => {
  const crop = makeCrop({ name: 'Rui Fish', category: 'Fish' });
  const batches = Array.from({ length: 6 }, (_, i) => makeBatch({ _id: new mongoose.Types.ObjectId(String(3000+i).padStart(24,'0')), cropId: crop._id, cropName: 'Rui Fish', title: 'Rui Batch ' + (i+1), category: 'Fish', availableKg: 10+i }));
  const restoreCrop = mockFindChain(CropModel, 'find', [crop]);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getProductDetails', { query: 'Rui Fish' });
    if (calls === 2) return toolCallResponse('getProductLiveStock', { query: 'Rui Fish' }); // duplicate source
    return textResponse('Rui batches.');
  } } };
  try {
    const res = await askHarvestAssistant('Rui stock?', { aiClient, sleepFn: async () => {} });
    assert.equal(res.recommendedBatches.length, 5);
    const ids = res.recommendedBatches.map(b=>b.id);
    assert.equal(new Set(ids).size, 5);
  } finally { restoreCrop(); restoreBatch(); }
});

test('deterministic Available Now listing retains recommendations', async () => {
  const crops = [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Tomato', category: 'Vegetable' })];
  const batches = [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Tomato', title: 'Tomato Batch' })];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => { calls++; throw new Error('should not be called'); } } };
  try {
    const res = await askHarvestAssistant('Which products are available now?', { aiClient, sleepFn: async () => {} });
    assert.equal(calls, 0);
    assert.equal(res.recommendedBatches.length, 1);
    assert.equal(res.recommendedBatches[0].title, 'Tomato Batch');
  } finally { restoreCrop(); restoreBatch(); }
});


test('Hilsa-specific tool result returns only Hilsa recommendations', async () => {
  const crops = [
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000011'), name: 'Rui Fish', category: 'Fish' }),
    makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000012'), name: 'Hilsa Fish', category: 'Fish' }),
  ];
  const batches = [
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000021'), cropId: crops[0]._id, cropName: 'Rui Fish', title: 'Rui Batch', category: 'Fish' }),
    makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000022'), cropId: crops[1]._id, cropName: 'Hilsa Fish', title: 'Hilsa Batch', category: 'Fish' }),
  ];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => {
    calls++;
    if (calls === 1) return toolCallResponse('getAvailableProducts', { query: '' });
    if (calls === 2) return toolCallResponse('getProductDetails', { query: 'Hilsa Fish' });
    return textResponse('Hilsa is available.');
  } } };
  try {
    const res = await askHarvestAssistant('Hilsa available?', { aiClient, sleepFn: async () => {} });
    assert.deepEqual(res.recommendedBatches, [{ id: '65f100000000000000000022', title: 'Hilsa Batch' }]);
  } finally { restoreCrop(); restoreBatch(); }
});

test('deterministic Upcoming Harvest listing retains recommendations and bypasses Gemini', async () => {
  const crops = [makeCrop({ _id: new mongoose.Types.ObjectId('65f100000000000000000010'), name: 'Tomato', category: 'Vegetable' })];
  const batches = [makeBatch({ _id: new mongoose.Types.ObjectId('65f100000000000000000020'), cropId: crops[0]._id, cropName: 'Tomato', title: 'Tomato Batch', harvestDate: new Date('2099-01-10T00:00:00.000Z') })];
  const restoreCrop = mockFindChain(CropModel, 'find', crops);
  const restoreBatch = mockFindChain(BatchModel, 'find', batches);
  let calls = 0;
  const aiClient = { models: { generateContent: async () => { calls++; throw new Error('should not be called'); } } };
  try {
    const res = await askHarvestAssistant('আগামিতে কোন পণ্য পাওয়া যাবে?', { aiClient, sleepFn: async () => {} });
    assert.equal(calls, 0);
    assert.equal(res.recommendedBatches.length, 1);
    assert.equal(res.recommendedBatches[0].title, 'Tomato Batch');
  } finally { restoreCrop(); restoreBatch(); }
});
