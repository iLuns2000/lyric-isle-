const fs = require('fs');
const path = require('path');

class Logger {
  constructor(logDir) {
    this.logDir = logDir;
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    this._stream = null;
    this._open();
  }

  _open() {
    const f = path.join(this.logDir, 'app.log');
    this._stream = fs.createWriteStream(f, { flags: 'a' });
  }

  _write(level, source, message) {
    const ts = new Date().toISOString();
    const line = `[${ts}] [${level}] [${source}] ${message}\n`;
    try { this._stream.write(line); } catch {}
    if (level === 'ERROR') {
      try { console.error(line.trim()); } catch {}
    }
  }

  info(source, msg)    { this._write('INFO',  source, msg); }
  warn(source, msg)    { this._write('WARN',  source, msg); }
  error(source, msg)   { this._write('ERROR', source, msg); }

  close() {
    try { this._stream.end(); } catch {}
  }
}

module.exports = Logger;
