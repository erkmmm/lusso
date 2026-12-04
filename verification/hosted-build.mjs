if (process.argv.includes('--release') || process.env.CF_PAGES === '1' || process.env.NETLIFY === 'true') {
  console.error('Use the approved GitHub Release Lusso workflow for production. Legacy hosted builds and local uploads are disabled.');
  process.exitCode = 1;
}
