const { execFile } = require('child_process');
const path = require('path');
const psScript = path.join(__dirname, 'lib', 'smtc-query.ps1');

console.log('=== SMTC Debug Test ===');
console.log('Script:', psScript);
console.log('');

execFile('powershell.exe', [
  '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psScript,
], { encoding: 'utf8', timeout: 10000 }, (err, stdout, stderr) => {
  if (err) console.log('[ERROR]', err.message);
  if (stderr) console.log('[STDERR]', stderr.trim());
  console.log('[RAW]', JSON.stringify(stdout));

  if (stdout && stdout.trim() && stdout.trim() !== 'null') {
    try {
      const d = JSON.parse(stdout.trim());
      console.log('');
      console.log('SUCCESS! Got track info:');
      console.log('  Title:', d.title);
      console.log('  Artist:', d.artist);
      console.log('  Album:', d.album);
      console.log('  Status:', d.status);
      console.log('  Position:', d.position, '/', d.duration);
    } catch(e) {
      console.log('[PARSE ERROR]', e.message);
    }
  } else {
    console.log('');
    console.log('No data. Checklist:');
    console.log('  1) NetEase Cloud Music must be PLAYING (not paused)');
    console.log('  2) SMTC enabled in NetEase settings');
    console.log('  3) Run: powershell -File lib/smtc-query.ps1');
  }
});