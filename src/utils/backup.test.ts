import { describe, it, expect, vi } from 'vitest';
import {
  createBackupPayload,
  exportBackupJson,
  parseAndValidateBackup,
  downloadBackupFile
} from './backup';
import type { SRSState } from '../types';

describe('backup utility', () => {
  it('creates structured backup payload and JSON', () => {
    const masteredIds = new Set<string>(['w1', 'w2']);
    const srsData: Record<string, SRSState> = {
      w1: { level: 2, lastReview: 1000 },
      w2: { level: 5, lastReview: 2000 }
    };

    const payload = createBackupPayload(masteredIds, srsData);
    expect(payload.version).toBe(1);
    expect(payload.masteredIds).toEqual(['w1', 'w2']);
    expect(payload.srsData).toEqual(srsData);

    const jsonStr = exportBackupJson(masteredIds, srsData);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.masteredIds).toEqual(['w1', 'w2']);
    expect(parsed.srsData.w1.level).toBe(2);
  });

  it('keeps the FSRS values of a card through export and import', () => {
    const w1 = { level: 2, lastReview: 1000, stability: 4.2, difficulty: 5.1 };
    const result = parseAndValidateBackup(exportBackupJson(new Set(), { w1 }));
    expect(result.data?.srsData).toEqual({ w1 });
  });

  it('validates and parses valid backup payload', () => {
    const validJson = JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      masteredIds: ['w1', 'w2'],
      srsData: {
        w1: { level: 3, lastReview: 12345 }
      }
    });

    const result = parseAndValidateBackup(validJson);
    expect(result.success).toBe(true);
    expect(result.data?.masteredIds).toEqual(['w1', 'w2']);
    expect(result.data?.srsData.w1.level).toBe(3);
  });

  it('clamps invalid SRS levels to 0..5 range', () => {
    const json = JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      masteredIds: ['w1'],
      srsData: {
        w1: { level: 99, lastReview: 12345 },
        w2: { level: -5, lastReview: 12345 }
      }
    });

    const result = parseAndValidateBackup(json);
    expect(result.success).toBe(true);
    expect(result.data?.srsData.w1.level).toBe(5);
    expect(result.data?.srsData.w2.level).toBe(0);
  });

  it('rejects invalid JSON or malformed structures', () => {
    expect(parseAndValidateBackup('invalid json').success).toBe(false);
    expect(parseAndValidateBackup('null').success).toBe(false);
    expect(
      parseAndValidateBackup(JSON.stringify({ masteredIds: 'not an array', srsData: {} })).success
    ).toBe(false);
    expect(parseAndValidateBackup(JSON.stringify({ masteredIds: [], srsData: [] })).success).toBe(
      false
    );
  });

  it('rejects backup files that exceed maximum allowed size of 5 MB', () => {
    const hugePayload = ' '.repeat(5 * 1024 * 1024 + 10);
    const result = parseAndValidateBackup(hugePayload);
    expect(result.success).toBe(false);
    expect(result.error).toContain('exceeds maximum allowed size');
  });

  it('protects against prototype pollution by ignoring __proto__ and constructor keys', () => {
    const maliciousJson = JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      masteredIds: ['w1'],
      srsData: {
        __proto__: { level: 5, lastReview: 100 },
        constructor: { level: 5, lastReview: 100 },
        prototype: { level: 5, lastReview: 100 },
        w1: { level: 2, lastReview: 200 }
      }
    });

    const result = parseAndValidateBackup(maliciousJson);
    expect(result.success).toBe(true);
    expect(result.data?.srsData).not.toHaveProperty('__proto__');
    expect(result.data?.srsData).not.toHaveProperty('constructor');
    expect(result.data?.srsData).not.toHaveProperty('prototype');
    expect(result.data?.srsData.w1.level).toBe(2);
    // Verify Object.prototype is unharmed
    expect(({} as Record<string, unknown>).level).toBeUndefined();
  });

  it('ignores entries with NaN or non-finite numbers', () => {
    const corruptedJson =
      '{"masteredIds":[],"srsData":{"valid":{"level":3,"lastReview":100},"bad1":{"level":null,"lastReview":100},"bad2":{"level":"five","lastReview":100}}}';
    const result = parseAndValidateBackup(corruptedJson);
    expect(result.success).toBe(true);
    expect(result.data?.srsData.valid).toBeDefined();
    expect(result.data?.srsData.bad1).toBeUndefined();
    expect(result.data?.srsData.bad2).toBeUndefined();
  });

  it('rejects backup with too many masteredIds entries', () => {
    const hugeList = Array.from({ length: 25001 }, (_, i) => `id-${i}`);
    const result = parseAndValidateBackup(JSON.stringify({ masteredIds: hugeList, srsData: {} }));
    expect(result.success).toBe(false);
    expect(result.error).toContain('exceeds maximum of 25000 entries');
  });

  it('triggers browser download link in downloadBackupFile', () => {
    const clickSpy = vi.fn();
    const createElementSpy = vi.spyOn(document, 'createElement').mockReturnValue({
      set href(_val: string) {},
      set download(_val: string) {},
      click: clickSpy
    } as unknown as HTMLAnchorElement);

    downloadBackupFile(new Set<string>(['w1']), {});
    expect(createElementSpy).toHaveBeenCalledWith('a');
    expect(clickSpy).toHaveBeenCalled();
  });
});
