(function (root) {
  "use strict";

  const HEADER_SIZE = 512;
  const RECORD_SIZE = 26;
  const XOR_KEY = 0x5b;

  function ascii(bytes) {
    let value = "";
    for (const byte of bytes) value += String.fromCharCode(byte);
    return value;
  }

  function isRecordAt(bytes, offset, tag) {
    if (offset + RECORD_SIZE > bytes.length) return false;
    for (let i = 0; i < 4; i += 1) {
      if (bytes[offset + i] !== tag[i]) return false;
    }
    return (bytes[offset + 4] === 2 || bytes[offset + 4] === 3) &&
      bytes[offset + 5] === 0 && bytes[offset + 6] === 0 && bytes[offset + 7] === 0 &&
      bytes[offset + 24] === 0 && bytes[offset + 25] === 0;
  }

  function positionAt(view, offset) {
    return {
      latitude: view.getFloat32(offset + 12, false) * 180 / Math.PI,
      longitude: view.getFloat32(offset + 16, false) * 180 / Math.PI
    };
  }

  function isValidPosition(position) {
    return Number.isFinite(position.latitude) && Number.isFinite(position.longitude) &&
      Math.abs(position.latitude) <= 90 && Math.abs(position.longitude) <= 180 &&
      !(position.latitude === 0 && position.longitude === 0);
  }

  function timestampAt(view, offset) {
    const timestamp = (~view.getUint32(offset + 20, false)) >>> 0;
    if (timestamp === 0 || timestamp === 0xffffffff) return null;
    return new Date(timestamp * 1000).toISOString().replace(".000Z", "Z");
  }

  function layerName(bytes) {
    const length = bytes[4];
    if (!length || 5 + length > HEADER_SIZE) return "MaxSea track";
    const name = ascii(bytes.subarray(5, 5 + length)).replace(/\.ptf$/i, "").trim();
    return name || "MaxSea track";
  }

  function parsePtf(input) {
    const source = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (source.length < HEADER_SIZE + RECORD_SIZE * 2) {
      throw new Error("This file is too small to contain a MaxSea 800L track.");
    }
    if (ascii(source.subarray(0, 4)) !== "800L") {
      throw new Error("Unsupported PTF variant. This converter reads MaxSea Classic 800L binary track files.");
    }

    const bytes = new Uint8Array(source.length);
    bytes.set(source);
    for (let i = HEADER_SIZE; i < bytes.length; i += 1) bytes[i] ^= XOR_KEY;

    const view = new DataView(bytes.buffer);
    const tracks = [];
    let skippedRecords = 0;
    let offset = HEADER_SIZE;

    while (offset + RECORD_SIZE * 2 <= bytes.length) {
      const tag = bytes.subarray(offset, offset + 4);
      if (!isRecordAt(bytes, offset, tag) || !isRecordAt(bytes, offset + RECORD_SIZE, tag) ||
          !isValidPosition(positionAt(view, offset)) ||
          !isValidPosition(positionAt(view, offset + RECORD_SIZE))) {
        offset += 1;
        continue;
      }

      const segments = [];
      let segment = null;
      let pointCount = 0;
      let invalidRecords = 0;

      while (isRecordAt(bytes, offset, tag)) {
        const recordType = bytes[offset + 4];
        const position = positionAt(view, offset);

        if (isValidPosition(position)) {
          if (recordType === 2 || segment === null) {
            segment = [];
            segments.push(segment);
          }
          segment.push({
            latitude: position.latitude,
            longitude: position.longitude,
            time: timestampAt(view, offset)
          });
          pointCount += 1;
        } else {
          invalidRecords += 1;
          segment = null;
        }
        offset += RECORD_SIZE;
      }

      if (pointCount >= 2) {
        tracks.push({ segments, pointCount });
        skippedRecords += invalidRecords;
      } else {
        skippedRecords += pointCount + invalidRecords;
      }
    }

    const pointCount = tracks.reduce((sum, track) => sum + track.pointCount, 0);
    if (!pointCount) {
      throw new Error("No valid track points were found. The file may contain only marks or use another PTF layout.");
    }

    return {
      name: layerName(source),
      tracks,
      pointCount,
      skippedRecords
    };
  }

  function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&apos;"
    })[character]);
  }

  function coordinate(value) {
    const normalized = Math.abs(value) < 0.000000005 ? 0 : value;
    return normalized.toFixed(8);
  }

  function toGpx(result, name) {
    const outputName = name || result.name || "MaxSea track";
    const lines = [
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
      "<gpx version=\"1.1\" creator=\"Xaxero PTF2GPX\"",
      "  xmlns=\"http://www.topografix.com/GPX/1/1\"",
      "  xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"",
      "  xsi:schemaLocation=\"http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd\">",
      "  <metadata>",
      `    <name>${escapeXml(outputName)}</name>`,
      "  </metadata>"
    ];

    result.tracks.forEach((track, trackIndex) => {
      const trackName = result.tracks.length === 1 ? outputName : `${outputName} ${trackIndex + 1}`;
      lines.push("  <trk>", `    <name>${escapeXml(trackName)}</name>`);
      track.segments.forEach((segment) => {
        lines.push("    <trkseg>");
        segment.forEach((point) => {
          const attributes = `lat="${coordinate(point.latitude)}" lon="${coordinate(point.longitude)}"`;
          if (point.time) {
            lines.push(`      <trkpt ${attributes}><time>${point.time}</time></trkpt>`);
          } else {
            lines.push(`      <trkpt ${attributes}/>`);
          }
        });
        lines.push("    </trkseg>");
      });
      lines.push("  </trk>");
    });

    lines.push("</gpx>", "");
    return lines.join("\n");
  }

  root.PTF2GPX = { parsePtf, toGpx };
})(typeof globalThis !== "undefined" ? globalThis : window);
