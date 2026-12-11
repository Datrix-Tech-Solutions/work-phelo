const { createHash, timingSafeEqual } = require('node:crypto');

function compareKey(key, reference) {
  if (!reference) return 'reference-missing';
  if (!/^[a-f0-9]{64}$/.test(reference) || !key || key !== key.trim()) return 'invalid-input';
  const actual = createHash('sha256').update(key, 'utf8').digest();
  try {
    return timingSafeEqual(actual, Buffer.from(reference, 'hex')) ? 'match' : 'mismatch';
  } finally {
    actual.fill(0);
  }
}

function hasRuntimeKeyShape(key) {
  return typeof key === 'string' && /^[!-~]{1,512}$/.test(key);
}

if (require.main === module) {
  const key = process.env.AI_DEV_OPENAI_API_KEY;
  const result = compareKey(key, process.env.AI_DEV_OPENAI_KEY_SHA256);
  console.log('Staged DEV OpenAI key identity: ' + result);
  if (result === 'match') {
    const supported = hasRuntimeKeyShape(key);
    console.log('Staged DEV OpenAI key runtime shape: ' + (supported ? 'accepted' : 'rejected'));
    if (!supported) process.exitCode = 1;
  } else if (result !== 'reference-missing') {
    process.exitCode = 1;
  }
}

module.exports = { compareKey, hasRuntimeKeyShape };
