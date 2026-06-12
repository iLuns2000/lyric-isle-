const { execFile } = require('child_process');
const EventEmitter = require('events');
const path = require('path');

const PS_SCRIPT = path.join(__dirname, 'smtc-query.ps1');

class SmtcReader extends EventEmitter {
  constructor(interval = 1200, logger = null) {
    super();
    this.interval = interval;
    this._timer = null;
    this._stopped = false;
    this._prev = null;   // last known data
    this._prevKey = null; // title|artist key
    this._failCount = 0;  // consecutive poll failures
    this._logger = logger;
  }

  start() {
    this._stopped = false;
    this._poll();
  }

  stop() {
    this._stopped = true;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
  }

  _poll() {
    execFile('powershell.exe', [
      '-NoProfile', '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-File', PS_SCRIPT,
    ], { encoding: 'utf8', timeout: 8000 }, (err, stdout, stderr) => {
      if (err) {
        if (this._logger) this._logger.error('smtc:poll', `exec error: ${err.message}`);
        if (stderr && this._logger) this._logger.warn('smtc:poll', `stderr: ${stderr.trim()}`);
        this._handleNoData();
        this._scheduleNext();
        return;
      }
      const raw = (stdout || '').trim();
      console.log('[SMTC] raw output:', raw || '(empty)');
      if (!raw || raw === 'null') { this._handleNoData(); this._scheduleNext(); return; }

      let data;
      try { data = JSON.parse(raw); } catch (e) {
        if (this._logger) this._logger.error('smtc:parse', `${e.message} raw: ${raw.slice(0, 200)}`);
        this._handleNoData();
        this._scheduleNext();
        return;
      }
      if (data.error) {
        if (this._logger) this._logger.error('smtc:data', data.error);
        this._handleNoData();
        this._scheduleNext();
        return;
      }

      console.log('[SMTC] track:', data.title, '-', data.artist, '|', data.status);
      this._failCount = 0;
      const key = `${data.title}|${data.artist}`;
      if (key !== this._prevKey) {
        this._prevKey = key;
        this._prev = data;
        this.emit('track-change', data);
      } else {
        this._prev = data;
        this.emit('tick', data);
      }
      this._scheduleNext();
    });
  }

  _scheduleNext() {
    if (!this._stopped) {
      this._timer = setTimeout(() => this._poll(), this.interval);
    }
  }

  _handleNoData() {
    this._failCount++;
    if (this._failCount >= 3 && this._prevKey) {
      this._prevKey = null;
      this._prev = null;
      this._failCount = 0;
      this.emit('stopped');
    }
  }
}

module.exports = SmtcReader;
