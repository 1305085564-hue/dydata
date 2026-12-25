function roundDurationSeconds(seconds: number): number | null {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  return Math.round(seconds * 100) / 100;
}

/**
 * 解析均播时长为总秒数，兼容纯秒数、中文分秒（如 1分15秒 / 1分15.5秒 / 1分 / 1小时2分3秒）、
 * 英文分秒（如 1m15s / 1min15s）以及冒号格式（如 01:15 / 1:02:03）。
 */
export function parseDurationSeconds(raw: unknown): number | null {
  if (raw == null || raw === "") {
    return null;
  }

  if (typeof raw === "number") {
    return roundDurationSeconds(raw);
  }

  if (typeof raw !== "string") {
    return null;
  }

  // 全角数字与标点转半角，去掉所有空白和千分位逗号
  const normalized = raw
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ")
    .replace(/[\s,]/g, "");

  if (!normalized || normalized.startsWith("-") || normalized.includes("%")) {
    return null;
  }

  // 1. 冒号格式：MM:SS(.d) 或 HH:MM:SS(.d)
  const hmsColonMatch = normalized.match(/^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hmsColonMatch) {
    const hours = Number(hmsColonMatch[1]);
    const minutes = Number(hmsColonMatch[2]);
    const seconds = Number(hmsColonMatch[3]);
    if (minutes >= 60 || seconds >= 60) return null;
    return roundDurationSeconds(hours * 3600 + minutes * 60 + seconds);
  }

  const msColonMatch = normalized.match(/^(\d{1,3}):(\d{1,2}(?:\.\d+)?)$/);
  if (msColonMatch) {
    const minutes = Number(msColonMatch[1]);
    const seconds = Number(msColonMatch[2]);
    if (seconds >= 60) return null;
    return roundDurationSeconds(minutes * 60 + seconds);
  }

  // 2. 中文时/分/秒格式：如 1分15秒、1分15.5秒、1分15、1分钟、1小时2分3秒
  const cnMatch = normalized.match(
    /^(?:(\d+(?:\.\d+)?)小?时)?(?:(\d+(?:\.\d+)?)分钟?)?(?:(\d+(?:\.\d+)?)(?:秒钟?|s|S)?)?$/,
  );
  if (cnMatch && (cnMatch[1] !== undefined || cnMatch[2] !== undefined)) {
    const hours = cnMatch[1] !== undefined ? Number(cnMatch[1]) : 0;
    const minutes = cnMatch[2] !== undefined ? Number(cnMatch[2]) : 0;
    const seconds = cnMatch[3] !== undefined ? Number(cnMatch[3]) : 0;
    return roundDurationSeconds(hours * 3600 + minutes * 60 + seconds);
  }

  // 3. 英文 h/m/s 格式：如 1m15s、1min15.5sec、1m15、2m、1h2m3s
  const enMatch = normalized.match(
    /^(?:(\d+(?:\.\d+)?)(?:hours?|hrs?|h))?(?:(\d+(?:\.\d+)?)(?:mins?|m))?(?:(\d+(?:\.\d+)?)(?:secs?|s)?)?$/i,
  );
  if (enMatch && (enMatch[1] !== undefined || enMatch[2] !== undefined)) {
    const hours = enMatch[1] !== undefined ? Number(enMatch[1]) : 0;
    const minutes = enMatch[2] !== undefined ? Number(enMatch[2]) : 0;
    const seconds = enMatch[3] !== undefined ? Number(enMatch[3]) : 0;
    return roundDurationSeconds(hours * 3600 + minutes * 60 + seconds);
  }

  // 4. 纯秒数（可带 秒/秒钟/s/S/sec/secs 后缀）
  const plainSecMatch = normalized.match(/^(\d+(?:\.\d+)?)(?:秒钟?|secs?|s)?$/i);
  if (plainSecMatch) {
    return roundDurationSeconds(Number(plainSecMatch[1]));
  }

  return null;
}
