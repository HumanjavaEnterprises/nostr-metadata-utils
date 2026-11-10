import { MetadataValidator } from '../src/index.js';

// Usage: npx tsx examples/verify-identity.ts <name@domain> <hex-pubkey>
async function main() {
  const [identifier, pubkey] = process.argv.slice(2);
  if (!identifier || !pubkey) {
    console.error('usage: verify-identity.ts <name@domain> <hex-pubkey>');
    process.exit(1);
  }
  const validator = new MetadataValidator({ cacheTimeout: 3600, verificationTimeout: 5000 });
  const result = await validator.verify(identifier, pubkey);
  console.log(JSON.stringify(result, null, 2));
  console.log(await validator.generateBadge(identifier, pubkey, { colors: { background: '#1a1a1a', text: '#ffffff' } }));
}

main().catch(console.error);
