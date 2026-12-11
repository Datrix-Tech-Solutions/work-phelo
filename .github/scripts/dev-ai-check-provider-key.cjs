function providerKeyStatus(key) {
  if (typeof key !== 'string' || key.length === 0) return 'missing';
  if (key.length > 512) return 'length-out-of-range';
  if (/[^!-~]/.test(key)) return 'contains-space-or-non-printable-ascii';
  if (!key.startsWith('sk-') || key.length === 3) return 'invalid-prefix';
  return 'accepted';
}

if (require.main === module) {
  const status = providerKeyStatus(process.env.AI_DEV_OPENAI_API_KEY);
  console.log('Staged DEV OpenAI key format: ' + status);
  if (status !== 'accepted') process.exitCode = 1;
}

module.exports = { providerKeyStatus };
