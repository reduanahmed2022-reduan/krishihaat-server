import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { getSeedPlan, orderSeeds, cropSeeds } from '../dist/scripts/seed.js';

const ROOT = path.resolve(process.cwd(), '..');
const CROPS_DIR = path.join(ROOT, 'krishihaat-client', 'public', 'images', 'crops');

function readImageFiles() {
  return fs.readdirSync(CROPS_DIR).filter((n) => n !== 'PHOTO_SOURCES.md').sort();
}

test('seed definitions import does not execute main (no DB side effects at import)', () => {
  // If main() had executed on import, it would have thrown (missing env/DB) or exited.
  assert.ok(Array.isArray(cropSeeds));
  assert.ok(Array.isArray(orderSeeds));
});

test('open seed dataset has exactly 48 products: 24 homepage + 24 harvest', () => {
  const plan = getSeedPlan('operator@example.com');
  assert.equal(plan.openBatches.length, 48);
  const homepage = plan.openBatches.filter((b) => b.displayGroup === 'homepage');
  const harvest = plan.openBatches.filter((b) => b.displayGroup === 'harvest');
  assert.equal(homepage.length, 24);
  assert.equal(harvest.length, 24);
  assert.equal(plan.historyBatches.length, 2);
  assert.ok(plan.historyBatches.every((b) => b.displayGroup === undefined));
});

test('open products contain exactly 2 fish (Rui and Hilsa) and 46 non-fish', () => {
  const { openBatches } = getSeedPlan('operator@example.com');
  const fish = openBatches.filter((b) => b.category === 'Fish');
  assert.equal(fish.length, 2);
  const names = fish.map((b) => b.cropName).sort();
  assert.deepEqual(names, ['Hilsa Fish', 'Rui Fish']);
  const titles = fish.map((b) => b.title).sort();
  assert.ok(titles.some((t) => t.includes('Rui')));
  assert.ok(titles.some((t) => t.includes('Hilsa')));
  const nonFish = openBatches.filter((b) => b.category !== 'Fish');
  assert.equal(nonFish.length, 46);
});

test('all open product IDs/titles/images are unique and no overlap between groups', () => {
  const { openBatches } = getSeedPlan('operator@example.com');
  const titles = openBatches.map((b) => b.title);
  const images = openBatches.map((b) => b.image);
  const keys = openBatches.map((b) => `${b.title}::${b.operatorEmail}`);
  assert.equal(new Set(titles).size, titles.length);
  assert.equal(new Set(images).size, images.length);
  assert.equal(new Set(keys).size, keys.length);

  const homepage = new Set(openBatches.filter((b) => b.displayGroup === 'homepage').map((b) => b.title));
  const harvest = new Set(openBatches.filter((b) => b.displayGroup === 'harvest').map((b) => b.title));
  for (const t of homepage) assert.ok(!harvest.has(t), `overlap: ${t}`);
});

test('every open product maps to an existing local image file and uses all 48 images', () => {
  const { openBatches } = getSeedPlan('operator@example.com');
  const files = readImageFiles();
  assert.equal(files.length, 48);
  const fileSet = new Set(files);

  const mapped = new Set();
  for (const b of openBatches) {
    assert.match(b.image, /^\/images\/crops\/[a-z0-9-]+\.jpg$/);
    const filename = b.image.replace('/images/crops/', '');
    assert.ok(fileSet.has(filename), `missing image file for ${b.title}: ${filename}`);
    mapped.add(filename);
  }
  assert.equal(mapped.size, 48);
  assert.deepEqual([...mapped].sort(), files);
});

test('no external image URLs in seed data', () => {
  const plan = getSeedPlan('operator@example.com');
  for (const c of cropSeeds) assert.ok(!/^https?:/i.test(c.image), 'crop external url: ' + c.name);
  for (const b of plan.batches) assert.ok(!/^https?:/i.test(b.image), 'batch external url: ' + b.title);
});

test('all mapped image files decode as valid non-zero JPEGs', async () => {
  // lightweight signature check + non-zero; Node has no built-in JPEG decoder, but we validate magic bytes and size.
  const files = readImageFiles();
  for (const name of files) {
    const p = path.join(CROPS_DIR, name);
    const stat = fs.statSync(p);
    assert.ok(stat.size > 1000, `${name} too small`);
    const fd = fs.openSync(p, 'r');
    const buf = Buffer.alloc(3);
    fs.readSync(fd, buf, 0, 3, 0);
    fs.closeSync(fd);
    // JPEG starts with FF D8 FF
    assert.equal(buf[0], 0xff, `${name} not jpeg`);
    assert.equal(buf[1], 0xd8, `${name} not jpeg`);
    assert.equal(buf[2], 0xff, `${name} not jpeg`);
  }
});

test('seed batch records satisfy schema-shaped constraints', () => {
  const { openBatches, historyBatches } = getSeedPlan('operator@example.com');
  const all = [...openBatches, ...historyBatches];
  const allowedStatus = new Set(['open', 'dispatched', 'delivered', 'cancelled']);
  const allowedGroup = new Set(['homepage', 'harvest']);
  for (const b of all) {
    assert.ok(b.title.trim().length > 0);
    assert.ok(b.cropName.trim().length > 0);
    assert.ok(b.description.trim().length > 0);
    assert.ok(b.image.startsWith('/images/crops/'));
    assert.ok(b.district.trim().length > 0);
    assert.ok(Number.isFinite(b.harvestOffsetDays));
    assert.ok(b.totalKg > 0);
    assert.ok(b.availableKg >= 0 && b.availableKg <= b.totalKg);
    assert.ok(b.pricePerKg > 0);
    assert.ok(Number.isInteger(b.minOrderKg) && b.minOrderKg >= 1 && b.minOrderKg <= b.totalKg);
    assert.ok(b.deliveryCharge >= 0);
    assert.ok(allowedStatus.has(b.status));
    assert.ok(b.operatorEmail.includes('@'));
    assert.ok(b.operatorName.trim().length > 0);
    assert.ok(b.farmName.trim().length > 0);
    if (b.displayGroup !== undefined) assert.ok(allowedGroup.has(b.displayGroup));
  }
  // open batches must have displayGroup
  for (const b of openBatches) assert.ok(b.displayGroup === 'homepage' || b.displayGroup === 'harvest');
});

test('history/dispatched/delivered records remain separate and order seeds reference existing titles', () => {
  const plan = getSeedPlan('operator@example.com');
  const historyTitles = plan.historyBatches.map((b) => b.title).sort();
  assert.deepEqual(historyTitles, [
    'Barishal Mustard Honey - Delivered Batch',
    'Rajshahi Himsagar Mango - Dispatched Batch',
  ]);
  assert.deepEqual(plan.historyBatches.map((b) => b.status).sort(), ['delivered', 'dispatched']);

  const allTitles = new Set(plan.batches.map((b) => b.title));
  for (const o of orderSeeds) {
    assert.ok(allTitles.has(o.batchTitle), `order seed references missing batch: ${o.batchTitle}`);
  }
});
