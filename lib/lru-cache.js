class LRUCache {
  constructor(max) {
    this.max = max;
    this._map = new Map();
  }

  get(key) {
    if (!this._map.has(key)) return undefined;
    const val = this._map.get(key);
    this._map.delete(key);
    this._map.set(key, val);
    return val;
  }

  set(key, val) {
    if (this._map.has(key)) this._map.delete(key);
    else if (this._map.size >= this.max) {
      this._map.delete(this._map.keys().next().value);
    }
    this._map.set(key, val);
  }
}

module.exports = LRUCache;
