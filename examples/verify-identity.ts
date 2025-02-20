import { MetadataValidator } from '../src/core/metadata-validator';

async function main() {
  const validator = new MetadataValidator({
    cacheTimeout: 3600,
    retryAttempts: 3,
    verificationTimeout: 5000
  });

  // Test verification
  const identifiers = [
    'vveerrgg@vveerrgg.online',
    'test@example.com'
  ];

  console.log('Starting verification...\n');

  for (const identifier of identifiers) {
    console.log(`Verifying ${identifier}...`);
    const result = await validator.verify(identifier);
    console.log(JSON.stringify(result, null, 2));
    console.log();

    if (result.isValid) {
      console.log('Generating badge...');
      const badge = await validator.generateBadge(identifier, {
        style: 'modern',
        colors: {
          background: '#1a1a1a',
          text: '#ffffff'
        }
      });
      console.log('Badge SVG:', badge);
      console.log();
    }
  }
}

main().catch(console.error);
