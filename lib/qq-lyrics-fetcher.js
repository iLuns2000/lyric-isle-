const https = require('https');
const { parseLRC } = require('./lrc-parser');
const LRUCache = require('./lru-cache');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

class QQLyricsFetcher {
  constructor() {
    this._cache = new LRUCache(50);
  }

  async fetch(title, artist) {
    const key = `${title}|${artist}`;
    const cached = this._cache.get(key);
    if (cached !== undefined) return cached;

    const searchResult = await this._search(`${title} ${artist}`);
    if (!searchResult) return { lyrics: [], picDataUrl: null };

    const { songmid, albummid } = searchResult;

    const [lrc, picDataUrl] = await Promise.all([
      this._getLyrics(songmid).then(parseLRC),
      albummid ? this._downloadCover(albummid).catch(() => null) : Promise.resolve(null),
    ]);

    const result = { lyrics: lrc, picDataUrl };
    this._cache.set(key, result);
    return result;
  }

  /* ─── QQ search ─── */

  _search(keyword) {
    return new Promise((resolve) => {
      const path = `/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(keyword)}&format=json&p=1&n=1`;
      https.get({
        hostname: 'c.y.qq.com',
        path,
        headers: { 'User-Agent': UA },
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            const song = json.data?.song?.list?.[0];
            if (song && song.songmid) {
              resolve({ songmid: song.songmid, albummid: song.albummid || null });
            } else {
              resolve(null);
            }
          } catch { resolve(null); }
        });
      }).on('error', () => resolve(null))
        .setTimeout(6000, function () { this.destroy(); resolve(null); });
    });
  }

  /* ─── QQ lyrics ─── */

  _getLyrics(songmid) {
    return new Promise((resolve) => {
      https.get({
        hostname: 'c.y.qq.com',
        path: `/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${songmid}&format=json&nobase64=1`,
        headers: { 'User-Agent': UA, 'Referer': 'https://y.qq.com' },
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            resolve(json.lyric || json.lrc?.lyric || '');
          } catch { resolve(''); }
        });
      }).on('error', () => resolve(''))
        .setTimeout(6000, function () { this.destroy(); resolve(''); });
    });
  }

  /* ─── QQ album cover ─── */

  _downloadCover(albummid) {
    return new Promise((resolve, reject) => {
      const url = `https://y.qq.com/music/photo_new/T002R300x300M000${albummid}.jpg`;
      https.get(url, {
        headers: { 'User-Agent': UA, 'Referer': 'https://y.qq.com' },
        timeout: 5000,
      }, (res) => {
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

}

module.exports = QQLyricsFetcher;
