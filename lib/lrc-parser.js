function parseLRC(text) {
  if (!text) return [];
  const re = /\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/g;
  const lines = [];
  let m;
  while ((m = re.exec(text))) {
    const mm = parseInt(m[1], 10);
    const ss = parseInt(m[2], 10);
    const ms = parseInt(m[3].padEnd(3, '0'), 10);
    const t = mm * 60 + ss + ms / 1000;
    const txt = m[4].trim();
    if (txt) lines.push({ time: t, text: txt });
  }
  return lines.sort((a, b) => a.time - b.time);
}

module.exports = { parseLRC };
