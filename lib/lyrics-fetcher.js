const https = require('https');
const { parseLRC } = require('./lrc-parser');
const LRUCache = require('./lru-cache');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

class LyricsFetcher {
  constructor() {
    this._cache = new LRUCache(50);
  }

  async fetch(title, artist) {
    const key = `${title}|${artist}`;
    const cached = this._cache.get(key);
    if (cached !== undefined) return cached;

    const searchResult = await this._search(`${title} ${artist}`);
    if (!searchResult) return { lyrics: [], picDataUrl: null };

    const { songId, picUrl } = searchResult;

    const [lrc, picDataUrl] = await Promise.all([
      this._getLyrics(songId).then(parseLRC),
      picUrl ? this._downloadImage(picUrl).catch(() => null) : Promise.resolve(null),
    ]);

    const result = { lyrics: lrc, picDataUrl };
    this._cache.set(key, result);
    return result;
  }

  /* ─── NetEase cloud search (returns picUrl + songId) ─── */

  _search(keyword) {
    return new Promise((resolve) => {
      const body = `s=${encodeURIComponent(keyword)}&type=1&limit=1`;
      const opts = {
        hostname: 'music.163.com',
        path: '/api/cloudsearch/pc',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
          'Referer': 'https://music.163.com',
        },
      };
      const req = https.request(opts, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            const song = json.result?.songs?.[0];
            if (song) {
              resolve({ songId: song.id, picUrl: song.al?.picUrl || null });
            } else {
              resolve(null);
            }
          } catch { resolve(null); }
        });
      });
      req.on('error', () => resolve(null));
      req.setTimeout(6000, () => { req.destroy(); resolve(null); });
      req.write(body);
      req.end();
    });
  }

  /* ─── Download album art → base64 data URL ─── */

  _downloadImage(url) {
    return new Promise((resolve, reject) => {
      // Upgrade http → https
      const u = url.startsWith('http:') ? url.replace('http:', 'https:') : url;
      const parsed = new URL(u);
      const opts = {
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        headers: { 'User-Agent': UA, 'Referer': 'https://music.163.com' },
        timeout: 5000,
      };
      https.get(opts, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return this._downloadImage(res.headers.location).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) { reject(new Error(`HTTP ${res.statusCode}`)); return; }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const b64 = buf.toString('base64');
          const mime = res.headers['content-type'] || 'image/jpeg';
          resolve(`data:${mime};base64,${b64}`);
        });
      }).on('error', reject).on('timeout', function () { this.destroy(); reject(new Error('timeout')); });
    });
  }

  /* ─── NetEase lyrics ─── */

  _getLyrics(songId) {
    return new Promise((resolve) => {
      const opts = {
        hostname: 'music.163.com',
        path: `/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`,
        method: 'GET',
        headers: { 'User-Agent': UA, 'Referer': 'https://music.163.com' },
      };
      const req = https.request(opts, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            resolve(json.lrc?.lyric || '');
          } catch { resolve(''); }
        });
      });
      req.on('error', () => resolve(''));
      req.setTimeout(6000, () => { req.destroy(); resolve(''); });
      req.end();
    });
  }

}

module.exports = LyricsFetcher;
