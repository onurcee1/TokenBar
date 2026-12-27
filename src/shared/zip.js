(function (root) {
  "use strict";

  // Precomputed IEEE 802.3 CRC-32 lookup table
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(str) {
    return new TextEncoder().encode(String(str || ""));
  }

  function dosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    return { dosDate, dosTime };
  }

  function sanitizeZipPath(rawPath) {
    return String(rawPath || "file.txt")
      .replace(/\\/g, "/")
      .replace(/^[a-zA-Z]:/, "")
      .replace(/^\/+/, "")
      .split("/")
      .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, "_").trim())
      .filter((seg) => seg && seg !== "." && seg !== "..")
      .join("/") || "file.txt";
  }

  /**
   * Build a valid standard PKZIP (STORE method, UTF-8 filenames) Uint8Array
   * with zero external libraries. Tested against Python zipfile & OS unzip tools.
   *
   * @param {Array<{name: string, content: string|Uint8Array}>} files
   * @returns {Uint8Array}
   */
  function buildZip(files, now = new Date()) {
    const { dosDate, dosTime } = dosDateTime(now);
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    const seen = new Set();

    for (const file of Array.isArray(files) ? files : []) {
      if (!file) continue;
      let cleanName = sanitizeZipPath(file.name);
      if (seen.has(cleanName.toLowerCase())) {
        const dot = cleanName.lastIndexOf(".");
        let n = 2;
        while (seen.has((dot > 0 ? `${cleanName.slice(0, dot)}-${n}${cleanName.slice(dot)}` : `${cleanName}-${n}`).toLowerCase())) {
          n++;
        }
        cleanName = dot > 0 ? `${cleanName.slice(0, dot)}-${n}${cleanName.slice(dot)}` : `${cleanName}-${n}`;
      }
      seen.add(cleanName.toLowerCase());

      const nameBytes = encodeUtf8(cleanName);
      const dataBytes = file.content instanceof Uint8Array ? file.content : encodeUtf8(file.content);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 bytes + name)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true);         // version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // general purpose bit flag (UTF-8)
      lv.setUint16(8, 0, true);          // compression method (0 = STORE)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);      // compressed size
      lv.setUint32(22, size, true);      // uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // extra len
      localHeader.set(nameBytes, 30);

      localChunks.push(localHeader, dataBytes);

      // Central directory header (46 bytes + name)
      const cdHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cdHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // signature
      cv.setUint16(4, 20, true);         // version made by
      cv.setUint16(6, 20, true);         // version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // method STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);         // extra len
      cv.setUint16(32, 0, true);         // comment len
      cv.setUint16(34, 0, true);         // disk number start
      cv.setUint16(36, 0, true);         // internal attrs
      cv.setUint32(38, 0, true);         // external attrs
      cv.setUint32(42, offset, true);    // relative offset of local header
      cdHeader.set(nameBytes, 46);

      centralChunks.push(cdHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralSize = centralChunks.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, centralChunks.length, true);
    ev.setUint16(10, centralChunks.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of localChunks) {
      out.set(chunk, pos);
      pos += chunk.length;
    }
    for (const chunk of centralChunks) {
      out.set(chunk, pos);
      pos += chunk.length;
    }
    out.set(eocd, pos);
    return out;
  }

  const api = {
    crc32,
    sanitizeZipPath,
    buildZip
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarZip = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
