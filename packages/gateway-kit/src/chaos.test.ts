import { describe, expect, it } from 'vitest';
import { CHAOS_PRESET_IDS, CHAOS_PRESETS, chaosOf, isChaosPresetId } from './chaos.ts';

describe('chaos presets', () => {
  it('describes every preset id exactly once', () => {
    expect(CHAOS_PRESETS.map((p) => p.id)).toEqual([...CHAOS_PRESET_IDS]);
    for (const preset of CHAOS_PRESETS) expect(preset.effect.length).toBeGreaterThan(10);
  });

  it('reads the preset from order meta', () => {
    expect(chaosOf({ meta: { chaos: 'late_success' } })).toBe('late_success');
    expect(chaosOf({ meta: { chaos: 'explode' } })).toBeNull();
    expect(chaosOf({})).toBeNull();
    expect(chaosOf(null)).toBeNull();
  });

  it('validates preset ids', () => {
    expect(isChaosPresetId('missing_webhook')).toBe(true);
    expect(isChaosPresetId('MISSING_WEBHOOK')).toBe(false);
  });
});
