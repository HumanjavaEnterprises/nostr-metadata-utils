import { describe, it, expect } from 'vitest';
import { MetadataValidator } from '../core/metadata-validator.js';

describe('MetadataValidator', () => {
  it('should create instance with default options', () => {
    const validator = new MetadataValidator();
    expect(validator).toBeDefined();
  });

  it('should verify an identifier', async () => {
    const validator = new MetadataValidator();
    const result = await validator.verify('vveerrgg@vveerrgg.online');
    expect(result).toBeDefined();
    expect(result.identifier).toBe('vveerrgg@vveerrgg.online');
  });

  it('should handle batch verification', async () => {
    const validator = new MetadataValidator();
    const identifiers = [
      'vveerrgg@vveerrgg.online',
      'test@example.com'
    ];
    const results = await validator.verifyBatch(identifiers);
    expect(results).toHaveLength(2);
    expect(results[0].identifier).toBe(identifiers[0]);
    expect(results[1].identifier).toBe(identifiers[1]);
  });

  it('should generate a badge', async () => {
    const validator = new MetadataValidator();
    const badge = await validator.generateBadge('vveerrgg@vveerrgg.online', {
      style: 'modern',
      colors: {
        background: '#1a1a1a',
        text: '#ffffff'
      }
    });
    expect(badge).toContain('svg');
    // Badge will show either "Verified" or "Unverified" depending on DNS availability
    expect(badge).toMatch(/Verified|Unverified/);
  });
});
