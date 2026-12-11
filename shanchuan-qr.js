/*!
 * Shanchuan Instant QR Bridge (shanchuan.win 极速秒出码跨站直传组件)
 * 内置 Project Nayuki qrcodegen (MIT) 离线矢量 SVG 引擎，0ms 弹窗 + 0.12s 秒出真实二维码 + R2/Blob 双通道直传
 */
(function (window, document) {
  "use strict";

  var SHANCHUAN_BASE = (window.SHANCHUAN_ORIGIN || "https://shanchuan.win").replace(/\/+$/, "");
  var ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  var CHUNK_THRESHOLD = 4200000; // > 4.2MB 自动启用分片并发直传
  var CHUNK_SIZE = 3800000;      // 每片 3.8MB，兼容 R2 预签名与 /blob 双通道

/**
 * @license QR Code generator library (TypeScript)
 * Copyright (c) Project Nayuki.
 * SPDX-License-Identifier: MIT
 */
var qrcodegen;
((qrcodegen2) => {
  const _QrCode = class _QrCode {
    /*-- Constructor (low level) and fields --*/
    // Creates a new QR Code with the given version number,
    // error correction level, data codeword bytes, and mask number.
    // This is a low-level API that most users should not use directly.
    // A mid-level API is the encodeSegments() function.
    constructor(version, errorCorrectionLevel, dataCodewords, msk) {
      this.version = version;
      this.errorCorrectionLevel = errorCorrectionLevel;
      // The modules of this QR Code (false = light, true = dark).
      // Immutable after constructor finishes. Accessed through getModule().
      this.modules = [];
      // Indicates function modules that are not subjected to masking. Discarded when constructor finishes.
      this.isFunction = [];
      if (version < _QrCode.MIN_VERSION || version > _QrCode.MAX_VERSION)
        throw new RangeError("Version value out of range");
      if (msk < -1 || msk > 7)
        throw new RangeError("Mask value out of range");
      this.size = version * 4 + 17;
      let row = [];
      for (let i = 0; i < this.size; i++)
        row.push(false);
      for (let i = 0; i < this.size; i++) {
        this.modules.push(row.slice());
        this.isFunction.push(row.slice());
      }
      this.drawFunctionPatterns();
      const allCodewords = this.addEccAndInterleave(dataCodewords);
      this.drawCodewords(allCodewords);
      if (msk == -1) {
        let minPenalty = 1e9;
        for (let i = 0; i < 8; i++) {
          this.applyMask(i);
          this.drawFormatBits(i);
          const penalty = this.getPenaltyScore();
          if (penalty < minPenalty) {
            msk = i;
            minPenalty = penalty;
          }
          this.applyMask(i);
        }
      }
      assert(0 <= msk && msk <= 7);
      this.mask = msk;
      this.applyMask(msk);
      this.drawFormatBits(msk);
      this.isFunction = [];
    }
    /*-- Static factory functions (high level) --*/
    // Returns a QR Code representing the given Unicode text string at the given error correction level.
    // As a conservative upper bound, this function is guaranteed to succeed for strings that have 738 or fewer
    // Unicode code points (not UTF-16 code units) if the low error correction level is used. The smallest possible
    // QR Code version is automatically chosen for the output. The ECC level of the result may be higher than the
    // ecl argument if it can be done without increasing the version.
    static encodeText(text, ecl) {
      const segs = qrcodegen2.QrSegment.makeSegments(text);
      return _QrCode.encodeSegments(segs, ecl);
    }
    // Returns a QR Code representing the given binary data at the given error correction level.
    // This function always encodes using the binary segment mode, not any text mode. The maximum number of
    // bytes allowed is 2953. The smallest possible QR Code version is automatically chosen for the output.
    // The ECC level of the result may be higher than the ecl argument if it can be done without increasing the version.
    static encodeBinary(data, ecl) {
      const seg = qrcodegen2.QrSegment.makeBytes(data);
      return _QrCode.encodeSegments([seg], ecl);
    }
    /*-- Static factory functions (mid level) --*/
    // Returns a QR Code representing the given segments with the given encoding parameters.
    // The smallest possible QR Code version within the given range is automatically
    // chosen for the output. Iff boostEcl is true, then the ECC level of the result
    // may be higher than the ecl argument if it can be done without increasing the
    // version. The mask number is either between 0 to 7 (inclusive) to force that
    // mask, or -1 to automatically choose an appropriate mask (which may be slow).
    // This function allows the user to create a custom sequence of segments that switches
    // between modes (such as alphanumeric and byte) to encode text in less space.
    // This is a mid-level API; the high-level API is encodeText() and encodeBinary().
    static encodeSegments(segs, ecl, minVersion = 1, maxVersion = 40, mask = -1, boostEcl = true) {
      if (!(_QrCode.MIN_VERSION <= minVersion && minVersion <= maxVersion && maxVersion <= _QrCode.MAX_VERSION) || mask < -1 || mask > 7)
        throw new RangeError("Invalid value");
      let version;
      let dataUsedBits;
      for (version = minVersion; ; version++) {
        const dataCapacityBits2 = _QrCode.getNumDataCodewords(version, ecl) * 8;
        const usedBits = QrSegment.getTotalBits(segs, version);
        if (usedBits <= dataCapacityBits2) {
          dataUsedBits = usedBits;
          break;
        }
        if (version >= maxVersion)
          throw new RangeError("Data too long");
      }
      for (const newEcl of [_QrCode.Ecc.MEDIUM, _QrCode.Ecc.QUARTILE, _QrCode.Ecc.HIGH]) {
        if (boostEcl && dataUsedBits <= _QrCode.getNumDataCodewords(version, newEcl) * 8)
          ecl = newEcl;
      }
      let bb = [];
      for (const seg of segs) {
        appendBits(seg.mode.modeBits, 4, bb);
        appendBits(seg.numChars, seg.mode.numCharCountBits(version), bb);
        for (const b of seg.getData())
          bb.push(b);
      }
      assert(bb.length == dataUsedBits);
      const dataCapacityBits = _QrCode.getNumDataCodewords(version, ecl) * 8;
      assert(bb.length <= dataCapacityBits);
      appendBits(0, Math.min(4, dataCapacityBits - bb.length), bb);
      appendBits(0, (8 - bb.length % 8) % 8, bb);
      assert(bb.length % 8 == 0);
      for (let padByte = 236; bb.length < dataCapacityBits; padByte ^= 236 ^ 17)
        appendBits(padByte, 8, bb);
      let dataCodewords = [];
      while (dataCodewords.length * 8 < bb.length)
        dataCodewords.push(0);
      bb.forEach((b, i) => dataCodewords[i >>> 3] |= b << 7 - (i & 7));
      return new _QrCode(version, ecl, dataCodewords, mask);
    }
    /*-- Accessor methods --*/
    // Returns the color of the module (pixel) at the given coordinates, which is false
    // for light or true for dark. The top left corner has the coordinates (x=0, y=0).
    // If the given coordinates are out of bounds, then false (light) is returned.
    getModule(x, y) {
      return 0 <= x && x < this.size && 0 <= y && y < this.size && this.modules[y][x];
    }
    // Modified to expose modules for easy access
    getModules() {
      return this.modules;
    }
    /*-- Private helper methods for constructor: Drawing function modules --*/
    // Reads this object's version field, and draws and marks all function modules.
    drawFunctionPatterns() {
      for (let i = 0; i < this.size; i++) {
        this.setFunctionModule(6, i, i % 2 == 0);
        this.setFunctionModule(i, 6, i % 2 == 0);
      }
      this.drawFinderPattern(3, 3);
      this.drawFinderPattern(this.size - 4, 3);
      this.drawFinderPattern(3, this.size - 4);
      const alignPatPos = this.getAlignmentPatternPositions();
      const numAlign = alignPatPos.length;
      for (let i = 0; i < numAlign; i++) {
        for (let j = 0; j < numAlign; j++) {
          if (!(i == 0 && j == 0 || i == 0 && j == numAlign - 1 || i == numAlign - 1 && j == 0))
            this.drawAlignmentPattern(alignPatPos[i], alignPatPos[j]);
        }
      }
      this.drawFormatBits(0);
      this.drawVersion();
    }
    // Draws two copies of the format bits (with its own error correction code)
    // based on the given mask and this object's error correction level field.
    drawFormatBits(mask) {
      const data = this.errorCorrectionLevel.formatBits << 3 | mask;
      let rem = data;
      for (let i = 0; i < 10; i++)
        rem = rem << 1 ^ (rem >>> 9) * 1335;
      const bits = (data << 10 | rem) ^ 21522;
      assert(bits >>> 15 == 0);
      for (let i = 0; i <= 5; i++)
        this.setFunctionModule(8, i, getBit(bits, i));
      this.setFunctionModule(8, 7, getBit(bits, 6));
      this.setFunctionModule(8, 8, getBit(bits, 7));
      this.setFunctionModule(7, 8, getBit(bits, 8));
      for (let i = 9; i < 15; i++)
        this.setFunctionModule(14 - i, 8, getBit(bits, i));
      for (let i = 0; i < 8; i++)
        this.setFunctionModule(this.size - 1 - i, 8, getBit(bits, i));
      for (let i = 8; i < 15; i++)
        this.setFunctionModule(8, this.size - 15 + i, getBit(bits, i));
      this.setFunctionModule(8, this.size - 8, true);
    }
    // Draws two copies of the version bits (with its own error correction code),
    // based on this object's version field, iff 7 <= version <= 40.
    drawVersion() {
      if (this.version < 7)
        return;
      let rem = this.version;
      for (let i = 0; i < 12; i++)
        rem = rem << 1 ^ (rem >>> 11) * 7973;
      const bits = this.version << 12 | rem;
      assert(bits >>> 18 == 0);
      for (let i = 0; i < 18; i++) {
        const color = getBit(bits, i);
        const a = this.size - 11 + i % 3;
        const b = Math.floor(i / 3);
        this.setFunctionModule(a, b, color);
        this.setFunctionModule(b, a, color);
      }
    }
    // Draws a 9*9 finder pattern including the border separator,
    // with the center module at (x, y). Modules can be out of bounds.
    drawFinderPattern(x, y) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          const xx = x + dx;
          const yy = y + dy;
          if (0 <= xx && xx < this.size && 0 <= yy && yy < this.size)
            this.setFunctionModule(xx, yy, dist != 2 && dist != 4);
        }
      }
    }
    // Draws a 5*5 alignment pattern, with the center module
    // at (x, y). All modules must be in bounds.
    drawAlignmentPattern(x, y) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++)
          this.setFunctionModule(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) != 1);
      }
    }
    // Sets the color of a module and marks it as a function module.
    // Only used by the constructor. Coordinates must be in bounds.
    setFunctionModule(x, y, isDark) {
      this.modules[y][x] = isDark;
      this.isFunction[y][x] = true;
    }
    /*-- Private helper methods for constructor: Codewords and masking --*/
    // Returns a new byte string representing the given data with the appropriate error correction
    // codewords appended to it, based on this object's version and error correction level.
    addEccAndInterleave(data) {
      const ver = this.version;
      const ecl = this.errorCorrectionLevel;
      if (data.length != _QrCode.getNumDataCodewords(ver, ecl))
        throw new RangeError("Invalid argument");
      const numBlocks = _QrCode.NUM_ERROR_CORRECTION_BLOCKS[ecl.ordinal][ver];
      const blockEccLen = _QrCode.ECC_CODEWORDS_PER_BLOCK[ecl.ordinal][ver];
      const rawCodewords = Math.floor(_QrCode.getNumRawDataModules(ver) / 8);
      const numShortBlocks = numBlocks - rawCodewords % numBlocks;
      const shortBlockLen = Math.floor(rawCodewords / numBlocks);
      let blocks = [];
      const rsDiv = _QrCode.reedSolomonComputeDivisor(blockEccLen);
      for (let i = 0, k = 0; i < numBlocks; i++) {
        let dat = data.slice(k, k + shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1));
        k += dat.length;
        const ecc = _QrCode.reedSolomonComputeRemainder(dat, rsDiv);
        if (i < numShortBlocks)
          dat.push(0);
        blocks.push(dat.concat(ecc));
      }
      let result = [];
      for (let i = 0; i < blocks[0].length; i++) {
        blocks.forEach((block, j) => {
          if (i != shortBlockLen - blockEccLen || j >= numShortBlocks)
            result.push(block[i]);
        });
      }
      assert(result.length == rawCodewords);
      return result;
    }
    // Draws the given sequence of 8-bit codewords (data and error correction) onto the entire
    // data area of this QR Code. Function modules need to be marked off before this is called.
    drawCodewords(data) {
      if (data.length != Math.floor(_QrCode.getNumRawDataModules(this.version) / 8))
        throw new RangeError("Invalid argument");
      let i = 0;
      for (let right = this.size - 1; right >= 1; right -= 2) {
        if (right == 6)
          right = 5;
        for (let vert = 0; vert < this.size; vert++) {
          for (let j = 0; j < 2; j++) {
            const x = right - j;
            const upward = (right + 1 & 2) == 0;
            const y = upward ? this.size - 1 - vert : vert;
            if (!this.isFunction[y][x] && i < data.length * 8) {
              this.modules[y][x] = getBit(data[i >>> 3], 7 - (i & 7));
              i++;
            }
          }
        }
      }
      assert(i == data.length * 8);
    }
    // XORs the codeword modules in this QR Code with the given mask pattern.
    // The function modules must be marked and the codeword bits must be drawn
    // before masking. Due to the arithmetic of XOR, calling applyMask() with
    // the same mask value a second time will undo the mask. A final well-formed
    // QR Code needs exactly one (not zero, two, etc.) mask applied.
    applyMask(mask) {
      if (mask < 0 || mask > 7)
        throw new RangeError("Mask value out of range");
      for (let y = 0; y < this.size; y++) {
        for (let x = 0; x < this.size; x++) {
          let invert;
          switch (mask) {
            case 0:
              invert = (x + y) % 2 == 0;
              break;
            case 1:
              invert = y % 2 == 0;
              break;
            case 2:
              invert = x % 3 == 0;
              break;
            case 3:
              invert = (x + y) % 3 == 0;
              break;
            case 4:
              invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 == 0;
              break;
            case 5:
              invert = x * y % 2 + x * y % 3 == 0;
              break;
            case 6:
              invert = (x * y % 2 + x * y % 3) % 2 == 0;
              break;
            case 7:
              invert = ((x + y) % 2 + x * y % 3) % 2 == 0;
              break;
            default:
              throw new Error("Unreachable");
          }
          if (!this.isFunction[y][x] && invert)
            this.modules[y][x] = !this.modules[y][x];
        }
      }
    }
    // Calculates and returns the penalty score based on state of this QR Code's current modules.
    // This is used by the automatic mask choice algorithm to find the mask pattern that yields the lowest score.
    getPenaltyScore() {
      let result = 0;
      for (let y = 0; y < this.size; y++) {
        let runColor = false;
        let runX = 0;
        let runHistory = [0, 0, 0, 0, 0, 0, 0];
        for (let x = 0; x < this.size; x++) {
          if (this.modules[y][x] == runColor) {
            runX++;
            if (runX == 5)
              result += _QrCode.PENALTY_N1;
            else if (runX > 5)
              result++;
          } else {
            this.finderPenaltyAddHistory(runX, runHistory);
            if (!runColor)
              result += this.finderPenaltyCountPatterns(runHistory) * _QrCode.PENALTY_N3;
            runColor = this.modules[y][x];
            runX = 1;
          }
        }
        result += this.finderPenaltyTerminateAndCount(runColor, runX, runHistory) * _QrCode.PENALTY_N3;
      }
      for (let x = 0; x < this.size; x++) {
        let runColor = false;
        let runY = 0;
        let runHistory = [0, 0, 0, 0, 0, 0, 0];
        for (let y = 0; y < this.size; y++) {
          if (this.modules[y][x] == runColor) {
            runY++;
            if (runY == 5)
              result += _QrCode.PENALTY_N1;
            else if (runY > 5)
              result++;
          } else {
            this.finderPenaltyAddHistory(runY, runHistory);
            if (!runColor)
              result += this.finderPenaltyCountPatterns(runHistory) * _QrCode.PENALTY_N3;
            runColor = this.modules[y][x];
            runY = 1;
          }
        }
        result += this.finderPenaltyTerminateAndCount(runColor, runY, runHistory) * _QrCode.PENALTY_N3;
      }
      for (let y = 0; y < this.size - 1; y++) {
        for (let x = 0; x < this.size - 1; x++) {
          const color = this.modules[y][x];
          if (color == this.modules[y][x + 1] && color == this.modules[y + 1][x] && color == this.modules[y + 1][x + 1])
            result += _QrCode.PENALTY_N2;
        }
      }
      let dark = 0;
      for (const row of this.modules)
        dark = row.reduce((sum, color) => sum + (color ? 1 : 0), dark);
      const total = this.size * this.size;
      const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      assert(0 <= k && k <= 9);
      result += k * _QrCode.PENALTY_N4;
      assert(0 <= result && result <= 2568888);
      return result;
    }
    /*-- Private helper functions --*/
    // Returns an ascending list of positions of alignment patterns for this version number.
    // Each position is in the range [0,177), and are used on both the x and y axes.
    // This could be implemented as lookup table of 40 variable-length lists of integers.
    getAlignmentPatternPositions() {
      if (this.version == 1)
        return [];
      else {
        const numAlign = Math.floor(this.version / 7) + 2;
        const step = this.version == 32 ? 26 : Math.ceil((this.version * 4 + 4) / (numAlign * 2 - 2)) * 2;
        let result = [6];
        for (let pos = this.size - 7; result.length < numAlign; pos -= step)
          result.splice(1, 0, pos);
        return result;
      }
    }
    // Returns the number of data bits that can be stored in a QR Code of the given version number, after
    // all function modules are excluded. This includes remainder bits, so it might not be a multiple of 8.
    // The result is in the range [208, 29648]. This could be implemented as a 40-entry lookup table.
    static getNumRawDataModules(ver) {
      if (ver < _QrCode.MIN_VERSION || ver > _QrCode.MAX_VERSION)
        throw new RangeError("Version number out of range");
      let result = (16 * ver + 128) * ver + 64;
      if (ver >= 2) {
        const numAlign = Math.floor(ver / 7) + 2;
        result -= (25 * numAlign - 10) * numAlign - 55;
        if (ver >= 7)
          result -= 36;
      }
      assert(208 <= result && result <= 29648);
      return result;
    }
    // Returns the number of 8-bit data (i.e. not error correction) codewords contained in any
    // QR Code of the given version number and error correction level, with remainder bits discarded.
    // This stateless pure function could be implemented as a (40*4)-cell lookup table.
    static getNumDataCodewords(ver, ecl) {
      return Math.floor(_QrCode.getNumRawDataModules(ver) / 8) - _QrCode.ECC_CODEWORDS_PER_BLOCK[ecl.ordinal][ver] * _QrCode.NUM_ERROR_CORRECTION_BLOCKS[ecl.ordinal][ver];
    }
    // Returns a Reed-Solomon ECC generator polynomial for the given degree. This could be
    // implemented as a lookup table over all possible parameter values, instead of as an algorithm.
    static reedSolomonComputeDivisor(degree) {
      if (degree < 1 || degree > 255)
        throw new RangeError("Degree out of range");
      let result = [];
      for (let i = 0; i < degree - 1; i++)
        result.push(0);
      result.push(1);
      let root = 1;
      for (let i = 0; i < degree; i++) {
        for (let j = 0; j < result.length; j++) {
          result[j] = _QrCode.reedSolomonMultiply(result[j], root);
          if (j + 1 < result.length)
            result[j] ^= result[j + 1];
        }
        root = _QrCode.reedSolomonMultiply(root, 2);
      }
      return result;
    }
    // Returns the Reed-Solomon error correction codeword for the given data and divisor polynomials.
    static reedSolomonComputeRemainder(data, divisor) {
      let result = divisor.map((_) => 0);
      for (const b of data) {
        const factor = b ^ result.shift();
        result.push(0);
        divisor.forEach((coef, i) => result[i] ^= _QrCode.reedSolomonMultiply(coef, factor));
      }
      return result;
    }
    // Returns the product of the two given field elements modulo GF(2^8/0x11D). The arguments and result
    // are unsigned 8-bit integers. This could be implemented as a lookup table of 256*256 entries of uint8.
    static reedSolomonMultiply(x, y) {
      if (x >>> 8 != 0 || y >>> 8 != 0)
        throw new RangeError("Byte out of range");
      let z = 0;
      for (let i = 7; i >= 0; i--) {
        z = z << 1 ^ (z >>> 7) * 285;
        z ^= (y >>> i & 1) * x;
      }
      assert(z >>> 8 == 0);
      return z;
    }
    // Can only be called immediately after a light run is added, and
    // returns either 0, 1, or 2. A helper function for getPenaltyScore().
    finderPenaltyCountPatterns(runHistory) {
      const n = runHistory[1];
      assert(n <= this.size * 3);
      const core = n > 0 && runHistory[2] == n && runHistory[3] == n * 3 && runHistory[4] == n && runHistory[5] == n;
      return (core && runHistory[0] >= n * 4 && runHistory[6] >= n ? 1 : 0) + (core && runHistory[6] >= n * 4 && runHistory[0] >= n ? 1 : 0);
    }
    // Must be called at the end of a line (row or column) of modules. A helper function for getPenaltyScore().
    finderPenaltyTerminateAndCount(currentRunColor, currentRunLength, runHistory) {
      if (currentRunColor) {
        this.finderPenaltyAddHistory(currentRunLength, runHistory);
        currentRunLength = 0;
      }
      currentRunLength += this.size;
      this.finderPenaltyAddHistory(currentRunLength, runHistory);
      return this.finderPenaltyCountPatterns(runHistory);
    }
    // Pushes the given value to the front and drops the last value. A helper function for getPenaltyScore().
    finderPenaltyAddHistory(currentRunLength, runHistory) {
      if (runHistory[0] == 0)
        currentRunLength += this.size;
      runHistory.pop();
      runHistory.unshift(currentRunLength);
    }
  };
  /*-- Constants and tables --*/
  // The minimum version number supported in the QR Code Model 2 standard.
  _QrCode.MIN_VERSION = 1;
  // The maximum version number supported in the QR Code Model 2 standard.
  _QrCode.MAX_VERSION = 40;
  // For use in getPenaltyScore(), when evaluating which mask is best.
  _QrCode.PENALTY_N1 = 3;
  _QrCode.PENALTY_N2 = 3;
  _QrCode.PENALTY_N3 = 40;
  _QrCode.PENALTY_N4 = 10;
  _QrCode.ECC_CODEWORDS_PER_BLOCK = [
    // Version: (note that index 0 is for padding, and is set to an illegal value)
    //0,  1,  2,  3,  4,  5,  6,  7,  8,  9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40    Error correction level
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    // Low
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    // Medium
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    // Quartile
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
    // High
  ];
  _QrCode.NUM_ERROR_CORRECTION_BLOCKS = [
    // Version: (note that index 0 is for padding, and is set to an illegal value)
    //0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40    Error correction level
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    // Low
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    // Medium
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    // Quartile
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
    // High
  ];
  let QrCode = _QrCode;
  qrcodegen2.QrCode = _QrCode;
  function appendBits(val, len, bb) {
    if (len < 0 || len > 31 || val >>> len != 0)
      throw new RangeError("Value out of range");
    for (let i = len - 1; i >= 0; i--)
      bb.push(val >>> i & 1);
  }
  function getBit(x, i) {
    return (x >>> i & 1) != 0;
  }
  function assert(cond) {
    if (!cond)
      throw new Error("Assertion error");
  }
  const _QrSegment = class _QrSegment {
    /*-- Constructor (low level) and fields --*/
    // Creates a new QR Code segment with the given attributes and data.
    // The character count (numChars) must agree with the mode and the bit buffer length,
    // but the constraint isn't checked. The given bit buffer is cloned and stored.
    constructor(mode, numChars, bitData) {
      this.mode = mode;
      this.numChars = numChars;
      this.bitData = bitData;
      if (numChars < 0)
        throw new RangeError("Invalid argument");
      this.bitData = bitData.slice();
    }
    /*-- Static factory functions (mid level) --*/
    // Returns a segment representing the given binary data encoded in
    // byte mode. All input byte arrays are acceptable. Any text string
    // can be converted to UTF-8 bytes and encoded as a byte mode segment.
    static makeBytes(data) {
      let bb = [];
      for (const b of data)
        appendBits(b, 8, bb);
      return new _QrSegment(_QrSegment.Mode.BYTE, data.length, bb);
    }
    // Returns a segment representing the given string of decimal digits encoded in numeric mode.
    static makeNumeric(digits) {
      if (!_QrSegment.isNumeric(digits))
        throw new RangeError("String contains non-numeric characters");
      let bb = [];
      for (let i = 0; i < digits.length; ) {
        const n = Math.min(digits.length - i, 3);
        appendBits(parseInt(digits.substring(i, i + n), 10), n * 3 + 1, bb);
        i += n;
      }
      return new _QrSegment(_QrSegment.Mode.NUMERIC, digits.length, bb);
    }
    // Returns a segment representing the given text string encoded in alphanumeric mode.
    // The characters allowed are: 0 to 9, A to Z (uppercase only), space,
    // dollar, percent, asterisk, plus, hyphen, period, slash, colon.
    static makeAlphanumeric(text) {
      if (!_QrSegment.isAlphanumeric(text))
        throw new RangeError("String contains unencodable characters in alphanumeric mode");
      let bb = [];
      let i;
      for (i = 0; i + 2 <= text.length; i += 2) {
        let temp = _QrSegment.ALPHANUMERIC_CHARSET.indexOf(text.charAt(i)) * 45;
        temp += _QrSegment.ALPHANUMERIC_CHARSET.indexOf(text.charAt(i + 1));
        appendBits(temp, 11, bb);
      }
      if (i < text.length)
        appendBits(_QrSegment.ALPHANUMERIC_CHARSET.indexOf(text.charAt(i)), 6, bb);
      return new _QrSegment(_QrSegment.Mode.ALPHANUMERIC, text.length, bb);
    }
    // Returns a new mutable list of zero or more segments to represent the given Unicode text string.
    // The result may use various segment modes and switch modes to optimize the length of the bit stream.
    static makeSegments(text) {
      if (text == "")
        return [];
      else if (_QrSegment.isNumeric(text))
        return [_QrSegment.makeNumeric(text)];
      else if (_QrSegment.isAlphanumeric(text))
        return [_QrSegment.makeAlphanumeric(text)];
      else
        return [_QrSegment.makeBytes(_QrSegment.toUtf8ByteArray(text))];
    }
    // Returns a segment representing an Extended Channel Interpretation
    // (ECI) designator with the given assignment value.
    static makeEci(assignVal) {
      let bb = [];
      if (assignVal < 0)
        throw new RangeError("ECI assignment value out of range");
      else if (assignVal < 1 << 7)
        appendBits(assignVal, 8, bb);
      else if (assignVal < 1 << 14) {
        appendBits(2, 2, bb);
        appendBits(assignVal, 14, bb);
      } else if (assignVal < 1e6) {
        appendBits(6, 3, bb);
        appendBits(assignVal, 21, bb);
      } else
        throw new RangeError("ECI assignment value out of range");
      return new _QrSegment(_QrSegment.Mode.ECI, 0, bb);
    }
    // Tests whether the given string can be encoded as a segment in numeric mode.
    // A string is encodable iff each character is in the range 0 to 9.
    static isNumeric(text) {
      return _QrSegment.NUMERIC_REGEX.test(text);
    }
    // Tests whether the given string can be encoded as a segment in alphanumeric mode.
    // A string is encodable iff each character is in the following set: 0 to 9, A to Z
    // (uppercase only), space, dollar, percent, asterisk, plus, hyphen, period, slash, colon.
    static isAlphanumeric(text) {
      return _QrSegment.ALPHANUMERIC_REGEX.test(text);
    }
    /*-- Methods --*/
    // Returns a new copy of the data bits of this segment.
    getData() {
      return this.bitData.slice();
    }
    // (Package-private) Calculates and returns the number of bits needed to encode the given segments at
    // the given version. The result is infinity if a segment has too many characters to fit its length field.
    static getTotalBits(segs, version) {
      let result = 0;
      for (const seg of segs) {
        const ccbits = seg.mode.numCharCountBits(version);
        if (seg.numChars >= 1 << ccbits)
          return Infinity;
        result += 4 + ccbits + seg.bitData.length;
      }
      return result;
    }
    // Returns a new array of bytes representing the given string encoded in UTF-8.
    static toUtf8ByteArray(str) {
      str = encodeURI(str);
      let result = [];
      for (let i = 0; i < str.length; i++) {
        if (str.charAt(i) != "%")
          result.push(str.charCodeAt(i));
        else {
          result.push(parseInt(str.substring(i + 1, i + 3), 16));
          i += 2;
        }
      }
      return result;
    }
  };
  /*-- Constants --*/
  // Describes precisely all strings that are encodable in numeric mode.
  _QrSegment.NUMERIC_REGEX = /^[0-9]*$/;
  // Describes precisely all strings that are encodable in alphanumeric mode.
  _QrSegment.ALPHANUMERIC_REGEX = /^[A-Z0-9 $%*+.\/:-]*$/;
  // The set of all legal characters in alphanumeric mode,
  // where each character value maps to the index in the string.
  _QrSegment.ALPHANUMERIC_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  let QrSegment = _QrSegment;
  qrcodegen2.QrSegment = _QrSegment;
})(qrcodegen || (qrcodegen = {}));
((qrcodegen2) => {
  let QrCode;
  ((QrCode2) => {
    const _Ecc = class _Ecc {
      // The QR Code can tolerate about 30% erroneous codewords
      /*-- Constructor and fields --*/
      constructor(ordinal, formatBits) {
        this.ordinal = ordinal;
        this.formatBits = formatBits;
      }
    };
    /*-- Constants --*/
    _Ecc.LOW = new _Ecc(0, 1);
    // The QR Code can tolerate about  7% erroneous codewords
    _Ecc.MEDIUM = new _Ecc(1, 0);
    // The QR Code can tolerate about 15% erroneous codewords
    _Ecc.QUARTILE = new _Ecc(2, 3);
    // The QR Code can tolerate about 25% erroneous codewords
    _Ecc.HIGH = new _Ecc(3, 2);
    let Ecc = _Ecc;
    QrCode2.Ecc = _Ecc;
  })(QrCode = qrcodegen2.QrCode || (qrcodegen2.QrCode = {}));
})(qrcodegen || (qrcodegen = {}));
((qrcodegen2) => {
  let QrSegment;
  ((QrSegment2) => {
    const _Mode = class _Mode {
      /*-- Constructor and fields --*/
      constructor(modeBits, numBitsCharCount) {
        this.modeBits = modeBits;
        this.numBitsCharCount = numBitsCharCount;
      }
      /*-- Method --*/
      // (Package-private) Returns the bit width of the character count field for a segment in
      // this mode in a QR Code at the given version number. The result is in the range [0, 16].
      numCharCountBits(ver) {
        return this.numBitsCharCount[Math.floor((ver + 7) / 17)];
      }
    };
    /*-- Constants --*/
    _Mode.NUMERIC = new _Mode(1, [10, 12, 14]);
    _Mode.ALPHANUMERIC = new _Mode(2, [9, 11, 13]);
    _Mode.BYTE = new _Mode(4, [8, 16, 16]);
    _Mode.KANJI = new _Mode(8, [8, 10, 12]);
    _Mode.ECI = new _Mode(7, [0, 0, 0]);
    let Mode = _Mode;
    QrSegment2.Mode = _Mode;
  })(QrSegment = qrcodegen2.QrSegment || (qrcodegen2.QrSegment = {}));
})(qrcodegen || (qrcodegen = {}));
var qrcodegen_default = qrcodegen;

  function generateQrPath(modules, margin) {
    margin = margin || 0;
    var ops = [];
    modules.forEach(function (row, y) {
      var start = null;
      row.forEach(function (cell, x) {
        if (!cell && start !== null) {
          ops.push("M" + (start + margin) + " " + (y + margin) + "h" + (x - start) + "v1H" + (start + margin) + "z");
          start = null;
          return;
        }
        if (x === row.length - 1) {
          if (!cell) return;
          if (start === null) {
            ops.push("M" + (x + margin) + "," + (y + margin) + " h1v1H" + (x + margin) + "z");
          } else {
            ops.push("M" + (start + margin) + "," + (y + margin) + " h" + (x + 1 - start) + "v1H" + (start + margin) + "z");
          }
          return;
        }
        if (cell && start === null) start = x;
      });
    });
    return ops.join("");
  }

  function renderQrSvg(url, sizePx) {
    sizePx = sizePx || 248;
    var qr = qrcodegen.QrCode.encodeText(String(url || ""), qrcodegen.QrCode.Ecc.MEDIUM);
    var cells = qr.getModules();
    var margin = 2;
    var numCells = cells.length + margin * 2;
    var fgPath = generateQrPath(cells, margin);
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + numCells + " " + numCells +
      '" width="' + sizePx + '" height="' + sizePx + '" shape-rendering="crispEdges" role="img" aria-label="闪传扫码下载二维码">' +
      '<path fill="#FFFFFF" d="M0,0 h' + numCells + "v" + numCells + 'H0z"/>' +
      '<path fill="#090d16" d="' + fgPath + '"/>' +
      "</svg>"
    );
  }

  var QR_ICON_SVG =
    '<svg class="sc-qr-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/>' +
    '<rect x="14" y="3" width="7" height="7" rx="1.5"/>' +
    '<rect x="3" y="14" width="7" height="7" rx="1.5"/>' +
    '<rect x="5.6" y="5.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/>' +
    '<rect x="16.6" y="5.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/>' +
    '<rect x="5.6" y="16.6" width="1.8" height="1.8" fill="currentColor" stroke="none"/>' +
    '<path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/>' +
    "</svg>";

  // shanchuan.win 官方金色折角文档 + 白色反向双箭头图标 (1:1 矢量还原)
  var BRAND_LOGO_SVG =
    '<svg class="sc-brand-ic" width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">' +
    '<path d="M7 3h18a3 3 0 0 1 3 3v16.5L20.5 29H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z" fill="#F7BE38"/>' +
    '<path d="M28 22.5H22.5a2 2 0 0 0-2 2V29L28 22.5Z" fill="#D49412"/>' +
    '<path d="M10.5 13h10.5m0 0-3.2-3.2M21 13l-3.2 3.2" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M21.5 19.5H11m0 0 3.2-3.2M11 19.5l3.2 3.2" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    "</svg>";

  function randTransferId() {
    var arr = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < 6; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    var out = "";
    for (var j = 0; j < 6; j++) out += ID_ALPHABET[arr[j] % ID_ALPHABET.length];
    return out;
  }

  function randItemId() {
    var arr = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < 6; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    var hex = "";
    for (var j = 0; j < 6; j++) hex += ("0" + arr[j].toString(16)).slice(-2);
    return hex;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function safeExt(filename, mime) {
    var m = String(filename || "").match(/\.([a-zA-Z0-9]{2,5})$/);
    if (m) return m[1].toLowerCase();
    mime = String(mime || "").toLowerCase();
    if (mime.indexOf("png") >= 0) return "png";
    if (mime.indexOf("jpeg") >= 0 || mime.indexOf("jpg") >= 0) return "jpg";
    if (mime.indexOf("webp") >= 0) return "webp";
    if (mime.indexOf("gif") >= 0) return "gif";
    if (mime.indexOf("webm") >= 0) return "webm";
    if (mime.indexOf("mp4") >= 0) return "mp4";
    return "bin";
  }

  function dataUrlToBlob(src) {
    if (!src) return Promise.reject(new Error("内容为空"));
    if (src instanceof Blob) return Promise.resolve(src);
    var str = String(src);
    if (str.indexOf("data:") === 0) {
      var parts = str.split(",");
      var meta = parts[0] || "";
      var b64 = parts[1] || "";
      var mimeMatch = meta.match(/data:([^;]+)/);
      var mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
      var bin = atob(b64);
      var len = bin.length;
      var u8 = new Uint8Array(len);
      for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
      return Promise.resolve(new Blob([u8], { type: mime }));
    }
    return fetch(str).then(function (r) {
      if (!r.ok) throw new Error("读取媒体数据失败");
      return r.blob();
    });
  }

  // 缓存最近已上传的二维码（画面未变化二次点击 0ms 秒开）
  var _qrCache = {};
  var _activeJobId = 0;
  var _activeXhrs = [];
  var _modalInjected = false;
  var _zoomLarge = false;
  var _currentUrl = "";
  var _lastRetryFn = null;

  function abortActiveXhrs() {
    while (_activeXhrs.length) {
      var x = _activeXhrs.pop();
      try { x.abort(); } catch (e) {}
    }
  }

  function injectModalOnce() {
    if (_modalInjected || typeof document === "undefined") return;
    _modalInjected = true;
    var css = [
      ".sc-qr-mask{position:fixed;inset:0;z-index:9800;background:rgba(5,9,20,.74);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:none;align-items:center;justify-content:center;padding:18px;animation:scFadeIn .16s ease;}",
      ".sc-qr-mask.show{display:flex;}",
      "@keyframes scFadeIn{from{opacity:0;}to{opacity:1;}}",
      "@keyframes scCardPop{from{opacity:0;transform:scale(.94) translateY(8px);}to{opacity:1;transform:none;}}",
      "@keyframes scScan{0%{top:10px;opacity:0;}18%{opacity:.95;}82%{opacity:.95;}100%{top:calc(100% - 14px);opacity:0;}}",
      "@keyframes scPulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.45;transform:scale(.88);}}",
      "@keyframes scSpin{to{transform:rotate(360deg);}}",
      ".sc-qr-card{position:relative;width:100%;max-width:440px;border-radius:26px;padding:22px 22px 20px;background:linear-gradient(165deg,#11192e 0%,#090d18 100%);border:1px solid rgba(255,255,255,.12);box-shadow:0 28px 80px rgba(0,0,0,.62),0 0 40px rgba(56,189,248,.12);color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;animation:scCardPop .2s cubic-bezier(.16,1,.3,1);overflow:hidden;}",
      ".sc-qr-card.zoom{max-width:500px;}",
      ".sc-qr-glow{position:absolute;top:-70px;left:50%;transform:translateX(-50%);width:280px;height:140px;background:radial-gradient(circle,rgba(56,189,248,.24) 0%,rgba(99,102,241,.08) 55%,transparent 75%);pointer-events:none;}",
      ".sc-qr-top{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;}",
      ".sc-qr-badge{display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(56,189,248,.13);color:#7dd3fc;border:1px solid rgba(56,189,248,.28);}",
      ".sc-qr-badge.done{background:rgba(16,185,129,.14);color:#6ee7b7;border-color:rgba(16,185,129,.3);}",
      ".sc-qr-badge.err{background:rgba(244,63,94,.16);color:#fda4af;border-color:rgba(244,63,94,.32);}",
      ".sc-qr-dot{width:7px;height:7px;border-radius:50%;background:currentColor;animation:scPulse 1.4s infinite;}",
      ".sc-qr-top-r{display:flex;align-items:center;gap:7px;}",
      ".sc-qr-ttl{font-size:11.5px;color:#94a3b8;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.09);padding:4px 9px;border-radius:999px;white-space:nowrap;}",
      ".sc-qr-close{width:31px;height:31px;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.07);color:#cbd5e1;font-size:17px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:.18s;}",
      ".sc-qr-close:hover{background:rgba(255,255,255,.18);color:#fff;transform:scale(1.05);}",
      ".sc-qr-title{font-size:17px;font-weight:800;color:#fff;text-align:center;letter-spacing:.2px;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".sc-qr-sub{font-size:12.5px;color:#94a3b8;text-align:center;margin-bottom:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".sc-qr-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;}",
      ".sc-qr-box{position:relative;background:#ffffff;border-radius:22px;padding:15px;box-shadow:0 16px 46px rgba(0,0,0,.45),0 0 0 5px rgba(255,255,255,.06);display:flex;align-items:center;justify-content:center;min-width:278px;min-height:278px;transition:all .2s ease;cursor:zoom-in;}",
      ".sc-qr-card.zoom .sc-qr-box{min-width:356px;min-height:356px;cursor:zoom-out;}",
      ".sc-qr-box svg{display:block;border-radius:6px;}",
      ".sc-qr-wait{display:flex;flex-direction:column;align-items:center;gap:11px;color:#0f172a;font-size:13px;font-weight:700;}",
      ".sc-qr-spin{width:34px;height:34px;border-radius:50%;border:3.2px solid #e2e8f0;border-top-color:#0284c7;animation:scSpin .65s linear infinite;}",
      ".sc-qr-laser{position:absolute;left:14px;right:14px;height:2.5px;border-radius:999px;background:linear-gradient(90deg,transparent,#0ea5e9,#6366f1,transparent);box-shadow:0 0 12px rgba(14,165,233,.75);pointer-events:none;display:none;animation:scScan 2.1s ease-in-out infinite;}",
      ".sc-qr-box.syncing .sc-qr-laser{display:block;}",
      ".sc-qr-zoom-tip{margin-top:9px;font-size:11.5px;color:#7dd3fc;opacity:.85;cursor:pointer;user-select:none;}",
      ".sc-qr-zoom-tip:hover{opacity:1;text-decoration:underline;}",
      ".sc-brand-jump{margin-top:12px;display:flex;align-items:center;justify-content:center;gap:9px;width:100%;padding:10px 14px;border-radius:14px;background:linear-gradient(135deg,rgba(247,190,56,.18),rgba(245,158,11,.10));border:1.5px solid rgba(247,190,56,.52);color:#fef3c7;text-decoration:none;font-weight:800;box-shadow:0 6px 20px rgba(245,158,11,.16);transition:transform .18s cubic-bezier(.22,1,.36,1),box-shadow .18s ease,background .18s ease;}",
      ".sc-brand-jump:hover{transform:translateY(-2px);background:linear-gradient(135deg,rgba(247,190,56,.28),rgba(245,158,11,.18));box-shadow:0 10px 26px rgba(245,158,11,.28);color:#fff;}",
      ".sc-brand-jump .sbj-name{font-size:15.5px;font-weight:900;color:#fde68a;letter-spacing:.5px;}",
      ".sc-brand-jump .sbj-sep{width:1px;height:14px;background:rgba(253,230,138,.35);}",
      ".sc-brand-jump .sbj-tip{font-size:12.5px;font-weight:700;color:#fef08a;}",
      ".sc-qr-prog-wrap{margin-top:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:15px;padding:11px 13px;}",
      ".sc-qr-prog-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;margin-bottom:7px;}",
      ".sc-qr-prog-txt{color:#e2e8f0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".sc-qr-prog-pct{color:#38bdf8;font-weight:800;font-variant-numeric:tabular-nums;flex:0 0 auto;}",
      ".sc-qr-prog-wrap.done .sc-qr-prog-pct{color:#34d399;}",
      ".sc-qr-bar{height:7px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;}",
      ".sc-qr-fill{height:100%;width:8%;border-radius:999px;background:linear-gradient(90deg,#6366f1,#0ea5e9,#22d3ee);transition:width .18s ease;}",
      ".sc-qr-prog-wrap.done .sc-qr-fill{background:linear-gradient(90deg,#10b981,#34d399);}",
      ".sc-qr-prog-wrap.err .sc-qr-fill{background:#f43f5e;}",
      ".sc-qr-retry{margin-top:8px;width:100%;padding:7px 12px;border-radius:10px;border:1px solid rgba(244,63,94,.4);background:rgba(244,63,94,.16);color:#fecdd3;font-size:12.5px;font-weight:700;cursor:pointer;display:none;}",
      ".sc-qr-retry.show{display:block;}",
      ".sc-qr-retry:hover{background:rgba(244,63,94,.28);}",
      ".sc-qr-url-row{margin-top:12px;display:flex;align-items:center;gap:7px;}",
      ".sc-qr-url{flex:1;min-width:0;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.1);border-radius:11px;padding:8px 11px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:all;}",
      ".sc-qr-act{flex:0 0 auto;padding:8px 12px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.09);color:#fff;font-size:12px;font-weight:700;cursor:pointer;transition:.16s;text-decoration:none;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}",
      ".sc-qr-act:hover{background:rgba(255,255,255,.18);transform:translateY(-1px);}",
      ".sc-qr-act.pri{background:linear-gradient(135deg,#0284c7,#4f46e5);border-color:transparent;}",
      ".sc-qr-act.pri:hover{filter:brightness(1.1);}",
      ".sc-qr-foot{margin-top:11px;text-align:center;font-size:11.5px;color:#64748b;}"
    ].join("\n");
    var st = document.createElement("style");
    st.id = "scQrStyle";
    st.textContent = css;
    document.head.appendChild(st);

    var mask = document.createElement("div");
    mask.className = "sc-qr-mask";
    mask.id = "scQrModalMask";
    mask.innerHTML =
      '<div class="sc-qr-card" id="scQrCard">' +
        '<div class="sc-qr-glow"></div>' +
        '<div class="sc-qr-top">' +
          '<span class="sc-qr-badge" id="scQrBadge"><span class="sc-qr-dot"></span><span id="scQrBadgeTxt">正在极速出码…</span></span>' +
          '<div class="sc-qr-top-r">' +
            '<span class="sc-qr-ttl">⚡ shanchuan.win · 72h 有效</span>' +
            '<button type="button" class="sc-qr-close" id="scQrClose" title="关闭 (Esc)">×</button>' +
          "</div>" +
        "</div>" +
        '<div class="sc-qr-title" id="scQrTitle">扫码下载到手机</div>' +
        '<div class="sc-qr-sub" id="scQrSub">使用手机相机、微信或浏览器扫一扫即可预览与保存</div>' +
        '<div class="sc-qr-stage">' +
          '<div class="sc-qr-box syncing" id="scQrBox" title="点击切换超大二维码">' +
            '<div class="sc-qr-laser"></div>' +
            '<div class="sc-qr-wait" id="scQrInner"><div class="sc-qr-spin"></div><span>0.1 秒极速生成二维码…</span></div>' +
          "</div>" +
          '<div class="sc-qr-zoom-tip" id="scQrZoomBtn">🔍 点击二维码放大 / 缩小，方便远距离扫码</div>' +
          '<a class="sc-brand-jump" id="scBrandSiteLink" href="https://shanchuan.win/" target="_blank" rel="noopener" title="点击直接访问 shanchuan.win 传输其他文件">' +
            BRAND_LOGO_SVG +
            '<span class="sbj-name">闪传</span>' +
            '<span class="sbj-sep"></span>' +
            '<span class="sbj-tip">点此访问 shanchuan.win 传输其他文件 ↗</span>' +
          "</a>" +
        "</div>" +
        '<div class="sc-qr-prog-wrap" id="scQrProgWrap">' +
          '<div class="sc-qr-prog-top">' +
            '<span class="sc-qr-prog-txt" id="scQrProgTxt">正在连接闪传云端…</span>' +
            '<span class="sc-qr-prog-pct" id="scQrProgPct">5%</span>' +
          "</div>" +
          '<div class="sc-qr-bar"><div class="sc-qr-fill" id="scQrFill"></div></div>' +
          '<button type="button" class="sc-qr-retry" id="scQrRetry">↻ 重新极速上传</button>' +
        "</div>" +
        '<div class="sc-qr-url-row">' +
          '<div class="sc-qr-url" id="scQrUrl">https://shanchuan.win/…</div>' +
          '<button type="button" class="sc-qr-act" id="scQrCopy">复制链接</button>' +
          '<a class="sc-qr-act pri" id="scQrOpen" href="https://shanchuan.win" target="_blank" rel="noopener">打开闪传 ↗</a>' +
        "</div>" +
        '<div class="sc-qr-foot">与 shanchuan.win 云端直连 · 二维码秒出，支持边传边扫</div>' +
      "</div>";
    document.body.appendChild(mask);

    function closeQr() {
      mask.classList.remove("show");
    }
    function toggleZoom() {
      _zoomLarge = !_zoomLarge;
      var card = document.getElementById("scQrCard");
      if (card) card.classList.toggle("zoom", _zoomLarge);
      if (_currentUrl) paintQrUrl(_currentUrl);
    }
    document.getElementById("scQrClose").addEventListener("click", closeQr);
    mask.addEventListener("click", function (e) {
      if (e.target === mask) closeQr();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mask.classList.contains("show")) closeQr();
    });
    document.getElementById("scQrBox").addEventListener("click", toggleZoom);
    document.getElementById("scQrZoomBtn").addEventListener("click", toggleZoom);
    document.getElementById("scQrRetry").addEventListener("click", function () {
      if (typeof _lastRetryFn === "function") _lastRetryFn();
    });
    document.getElementById("scQrCopy").addEventListener("click", function () {
      if (!_currentUrl) return;
      var btn = this;
      var ok = function () {
        btn.textContent = "✓ 已复制";
        setTimeout(function () { btn.textContent = "复制链接"; }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(_currentUrl).then(ok).catch(function () {
          fallbackCopy(_currentUrl); ok();
        });
      } else {
        fallbackCopy(_currentUrl); ok();
      }
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
  }

  function openQrModalUI(title, sub) {
    injectModalOnce();
    _currentUrl = "";
    document.getElementById("scQrTitle").textContent = title || "扫码下载到手机";
    document.getElementById("scQrSub").textContent = sub || "手机相机 / 微信 / 浏览器扫一扫即可接收下载";
    var badge = document.getElementById("scQrBadge");
    badge.className = "sc-qr-badge";
    document.getElementById("scQrBadgeTxt").textContent = "正在极速出码…";
    var box = document.getElementById("scQrBox");
    box.classList.add("syncing");
    document.getElementById("scQrInner").innerHTML =
      '<div class="sc-qr-spin"></div><span>0.1 秒极速生成二维码…</span>';
    var pw = document.getElementById("scQrProgWrap");
    pw.className = "sc-qr-prog-wrap";
    document.getElementById("scQrProgTxt").textContent = "正在预占闪传短链…";
    document.getElementById("scQrProgPct").textContent = "6%";
    document.getElementById("scQrFill").style.width = "6%";
    document.getElementById("scQrRetry").classList.remove("show");
    document.getElementById("scQrUrl").textContent = SHANCHUAN_BASE + "/r/…";
    document.getElementById("scQrOpen").href = SHANCHUAN_BASE;
    document.getElementById("scQrModalMask").classList.add("show");
  }

  function paintQrUrl(url) {
    _currentUrl = url;
    var size = _zoomLarge ? 326 : 248;
    document.getElementById("scQrInner").innerHTML = renderQrSvg(url, size);
    document.getElementById("scQrUrl").textContent = url;
    document.getElementById("scQrOpen").href = url;
  }

  function updateQrProgress(pct, txt, state) {
    pct = Math.max(1, Math.min(100, Math.round(pct || 0)));
    var pw = document.getElementById("scQrProgWrap");
    var badge = document.getElementById("scQrBadge");
    var box = document.getElementById("scQrBox");
    document.getElementById("scQrProgTxt").textContent = txt || "";
    document.getElementById("scQrProgPct").textContent = state === "err" ? "失败" : pct + "%";
    document.getElementById("scQrFill").style.width = (state === "err" ? 100 : pct) + "%";
    if (state === "done") {
      pw.className = "sc-qr-prog-wrap done";
      badge.className = "sc-qr-badge done";
      document.getElementById("scQrBadgeTxt").textContent = "已同步闪传 · 扫码秒下";
      box.classList.remove("syncing");
      document.getElementById("scQrRetry").classList.remove("show");
    } else if (state === "err") {
      pw.className = "sc-qr-prog-wrap err";
      badge.className = "sc-qr-badge err";
      document.getElementById("scQrBadgeTxt").textContent = "上传受阻 · 可点重试";
      box.classList.remove("syncing");
      document.getElementById("scQrRetry").classList.add("show");
    } else {
      pw.className = "sc-qr-prog-wrap";
      badge.className = "sc-qr-badge";
      document.getElementById("scQrBadgeTxt").textContent = _currentUrl ? "二维码已就绪 · 边传边扫" : "正在极速出码…";
      box.classList.add("syncing");
    }
  }

  function xhrPutBinary(url, blob, headers, onProgress) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      _activeXhrs.push(xhr);
      xhr.open("PUT", url, true);
      if (headers) {
        Object.keys(headers).forEach(function (k) {
          if (headers[k] != null) xhr.setRequestHeader(k, headers[k]);
        });
      }
      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = function (ev) {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress(ev.loaded, ev.total);
          }
        };
      }
      xhr.onload = function () {
        var idx = _activeXhrs.indexOf(xhr);
        if (idx >= 0) _activeXhrs.splice(idx, 1);
        if (xhr.status >= 200 && xhr.status < 300) {
          var json = null;
          try { json = xhr.responseText ? JSON.parse(xhr.responseText) : {}; } catch (e) { json = {}; }
          resolve(json);
        } else {
          var errMsg = "HTTP " + xhr.status;
          try {
            var ej = JSON.parse(xhr.responseText || "{}");
            if (ej.error) errMsg = ej.error;
          } catch (e2) {}
          reject(new Error(errMsg));
        }
      };
      xhr.onerror = function () {
        var idx = _activeXhrs.indexOf(xhr);
        if (idx >= 0) _activeXhrs.splice(idx, 1);
        reject(new Error("网络连接异常"));
      };
      xhr.onabort = function () {
        reject(new Error("ABORTED"));
      };
      xhr.send(blob);
    });
  }

  function buildShareUrl(id, secret) {
    return SHANCHUAN_BASE + "/r/" + encodeURIComponent(id) + (secret ? "?k=" + encodeURIComponent(secret) : "");
  }

  /**
   * 极速分享纯文本到 shanchuan.win 并秒出大图二维码
   */
  function shareText(opts) {
    opts = opts || {};
    var text = String(opts.text || "").trim();
    if (!text) return Promise.reject(new Error("文本内容为空"));
    var cacheKey = opts.cacheKey || ("txt:" + text.length + ":" + text.slice(0, 64) + ":" + text.slice(-64));
    var hit = _qrCache[cacheKey];
    if (hit && hit.expiresAt > Date.now() + 60000) {
      openQrModalUI(opts.title || "对话文本 · 扫码查看/复制", opts.subtitle || "已命中极速缓存 · 手机扫码直接查看与一键复制");
      paintQrUrl(hit.shareUrl);
      updateQrProgress(100, "✅ 已就绪（0ms 秒开），手机扫码即可查看与复制文字", "done");
      return Promise.resolve(hit);
    }

    _lastRetryFn = function () { shareText(Object.assign({}, opts, { cacheKey: null })); };
    abortActiveXhrs();
    var jobId = ++_activeJobId;
    var byteLen = new TextEncoder().encode(text).length;
    openQrModalUI(
      opts.title || "对话文本 · 扫码查看/复制",
      (opts.filename || "聊天对话记录.txt") + " · " + formatBytes(byteLen)
    );

    var proposedId = randTransferId();
    var itemId = randItemId();
    return fetch(SHANCHUAN_BASE + "/api/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: proposedId,
        items: [{
          id: itemId,
          type: "text",
          name: opts.filename || "聊天对话记录.txt",
          size: byteLen,
          mimeType: "text/plain; charset=utf-8",
          content: text
        }]
      })
    })
      .then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error((j && j.error) || ("闪传接口返回 " + r.status));
          return j;
        });
      })
      .then(function (res) {
        if (jobId !== _activeJobId) return null;
        var shareUrl = buildShareUrl(res.id, res.secret);
        paintQrUrl(shareUrl);
        updateQrProgress(100, "✅ 文字已同步至闪传云端，手机扫码直接复制", "done");
        var entry = { id: res.id, secret: res.secret, shareUrl: shareUrl, expiresAt: res.expiresAt || (Date.now() + 72 * 3600 * 1000) };
        if (cacheKey) _qrCache[cacheKey] = entry;
        return entry;
      })
      .catch(function (err) {
        if (jobId !== _activeJobId || (err && err.message === "ABORTED")) return null;
        updateQrProgress(100, "连接 shanchuan.win 失败：" + (err && err.message ? err.message : "请检查网络"), "err");
        return null;
      });
  }

  /**
   * 极速分享图片 / 视频到 shanchuan.win：
   * 点击 0ms 弹窗 -> 并行预建单 (~120ms 立即渲染真实可扫二维码，不等截图渲染完！) + 并行直传 R2 / Blob -> 自动激活！
   */
  function shareMedia(opts) {
    opts = opts || {};
    var cacheKey = opts.cacheKey || null;
    if (cacheKey && _qrCache[cacheKey] && _qrCache[cacheKey].expiresAt > Date.now() + 60000) {
      var cached = _qrCache[cacheKey];
      openQrModalUI(opts.title || "扫码下载到手机", (opts.filename || "高清文件") + " · 已同步就绪");
      paintQrUrl(cached.shareUrl);
      updateQrProgress(100, "✅ 已就绪（0ms 秒开），手机扫码直接保存原件", "done");
      return Promise.resolve(cached);
    }

    _lastRetryFn = function () { shareMedia(Object.assign({}, opts, { cacheKey: null })); };
    abortActiveXhrs();
    var jobId = ++_activeJobId;

    var mediaType = opts.type === "video" ? "video" : "image";
    var mimeType = opts.mimeType || (mediaType === "video" ? "video/mp4" : "image/png");
    var ext = safeExt(opts.filename, mimeType);
    var filename = opts.filename || ((mediaType === "video" ? "chat-video." : "chat-image.") + ext);
    var estSize = Math.max(1024, Math.min(99 * 1024 * 1024, Math.round(opts.estimatedSize || (mediaType === "video" ? 3 * 1024 * 1024 : 480 * 1024))));

    openQrModalUI(
      opts.title || (mediaType === "video" ? "扫码下载高清影片" : "扫码保存高清大图"),
      filename + " · 手机相机 / 微信扫一扫直接保存"
    );

    var proposedId = randTransferId();
    var itemId = randItemId();
    var relPath = itemId + "." + ext;

    var isSameOrigin = false;
    try { isSameOrigin = (window.location && window.location.origin === SHANCHUAN_BASE); } catch (e) {}

    // 通道 1（t=0ms 立即起飞）：向 shanchuan.win 预建传输单，~120ms 秒拿真实短链，不等截图渲染完立即弹出二维码！
    var reservePayload = {
      id: proposedId,
      items: [{
        id: itemId,
        type: mediaType,
        name: filename,
        size: estSize,
        mimeType: mimeType,
        poster: opts.poster || undefined,
        duration: opts.duration || undefined,
        uploading: true
      }]
    };
    if (isSameOrigin) {
      reservePayload.uploadTargets = [{ key: itemId, relPath: relPath }];
    }
    var reservePromise = fetch(SHANCHUAN_BASE + "/api/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reservePayload)
    })
      .then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error((j && j.error) || ("闪传预建单失败 HTTP " + r.status));
          return j;
        });
      })
      .then(function (manifestRes) {
        if (jobId === _activeJobId) {
          var url = buildShareUrl(manifestRes.id, manifestRes.secret);
          paintQrUrl(url);
          updateQrProgress(18, "二维码已生成！正在准备高清文件并直传云端…", "sync");
        }
        return manifestRes;
      });

    // 通道 2（t=0ms 同时并行起飞）：生成/读取本地图片或视频 Blob（例如 html2canvas 3x 渲染）
    var blobPromise = Promise.resolve().then(function () {
      if (opts.blob instanceof Blob) return opts.blob;
      if (typeof opts.getBlob === "function") return opts.getBlob();
      if (opts.src) return dataUrlToBlob(opts.src);
      throw new Error("未提供待上传的文件内容");
    });

    return Promise.all([reservePromise, blobPromise])
      .then(function (pair) {
        if (jobId !== _activeJobId) return null;
        var manifestRes = pair[0];
        var blob = pair[1];
        if (!blob || !blob.size) throw new Error("生成的文件为空");

        var transferId = manifestRes.id;
        var secret = manifestRes.secret || "";
        var shareUrl = buildShareUrl(transferId, secret);
        var actualMime = blob.type || mimeType;
        var actualExt = safeExt(filename, actualMime);
        var finalName = filename.replace(/\.[a-zA-Z0-9]{2,5}$/, "") + "." + actualExt;
        var keyQuery = secret ? ("?k=" + encodeURIComponent(secret)) : "";
        var startTs = performance.now();

        document.getElementById("scQrSub").textContent =
          finalName + " (" + formatBytes(blob.size) + ") · 手机扫码即可接收保存";

        function reportSpeed(loaded, total) {
          if (jobId !== _activeJobId) return;
          var ratio = Math.min(1, Math.max(0, loaded / Math.max(1, total)));
          var pct = Math.round(20 + ratio * 76);
          var sec = Math.max(0.15, (performance.now() - startTs) / 1000);
          var spd = loaded / sec;
          var spdTxt = spd > 2048 ? (" · " + formatBytes(spd) + "/s") : "";
          updateQrProgress(pct, "正在极速上传到闪传云端 " + formatBytes(loaded) + " / " + formatBytes(total) + spdTxt, "sync");
        }

        // ====== 分支 A：常规大小（<= 4.2MB，覆盖几乎全部高清 PNG 截图与短视频）======
        if (blob.size <= CHUNK_THRESHOLD) {
          var tokenEntry = isSameOrigin && manifestRes.uploadTokens && manifestRes.uploadTokens[itemId];
          var uploadDonePromise;
          if (tokenEntry && tokenEntry.putUrl && tokenEntry.publicUrl) {
            // 优先一跳直传 Cloudflare R2 全球边缘节点，随后 PATCH 激活，失败自动无缝切 /blob 直传
            uploadDonePromise = xhrPutBinary(
              tokenEntry.putUrl,
              blob,
              { "Content-Type": actualMime },
              reportSpeed
            )
              .then(function () {
                return fetch(SHANCHUAN_BASE + "/api/transfer/" + encodeURIComponent(transferId) + keyQuery, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    items: [{
                      id: itemId,
                      blobUrl: tokenEntry.publicUrl,
                      size: blob.size,
                      mimeType: actualMime,
                      name: finalName
                    }]
                  })
                });
              })
              .then(function (pr) {
                if (!pr.ok) throw new Error("PATCH 激活失败");
              })
              .catch(function (r2Err) {
                if (r2Err && r2Err.message === "ABORTED") throw r2Err;
                var fbUrl = SHANCHUAN_BASE + "/api/transfer/" + encodeURIComponent(transferId) + "/blob" +
                  keyQuery + (keyQuery ? "&" : "?") +
                  "itemId=" + encodeURIComponent(itemId) +
                  "&autoPatch=1&totalSize=" + blob.size +
                  "&name=" + encodeURIComponent(finalName) +
                  "&mimeType=" + encodeURIComponent(actualMime);
                return xhrPutBinary(fbUrl, blob, { "Content-Type": actualMime }, reportSpeed);
              });
          } else {
            // 一次往返二进制直传并自动激活 manifest
            var putBlobUrl = SHANCHUAN_BASE + "/api/transfer/" + encodeURIComponent(transferId) + "/blob" +
              keyQuery + (keyQuery ? "&" : "?") +
              "itemId=" + encodeURIComponent(itemId) +
              "&autoPatch=1&totalSize=" + blob.size +
              "&name=" + encodeURIComponent(finalName) +
              "&mimeType=" + encodeURIComponent(actualMime);
            uploadDonePromise = xhrPutBinary(putBlobUrl, blob, { "Content-Type": actualMime }, reportSpeed);
          }

          return uploadDonePromise.then(function () {
            if (jobId !== _activeJobId) return null;
            updateQrProgress(100, "✅ 100% 已同步至闪传！手机相机或微信扫码直接下载", "done");
            var entry = {
              id: transferId,
              secret: secret,
              shareUrl: shareUrl,
              expiresAt: manifestRes.expiresAt || (Date.now() + 72 * 3600 * 1000)
            };
            if (cacheKey) _qrCache[cacheKey] = entry;
            return entry;
          });
        }

        // ====== 分支 B：超清长视频（> 4.2MB）自动 3.8MB 并发分片直传 ======
        var chunkTotal = Math.ceil(blob.size / CHUNK_SIZE);
        var chunks = [];
        var targets = [];
        for (var ci = 0; ci < chunkTotal; ci++) {
          var s = ci * CHUNK_SIZE;
          var e = Math.min(blob.size, s + CHUNK_SIZE);
          var slice = blob.slice(s, e, actualMime);
          var cKey = "c" + ci;
          var cPath = "transfers/" + transferId + "/" + itemId + "_p" + ci + "." + actualExt;
          chunks.push({ idx: ci, key: cKey, blob: slice, pathname: cPath });
          targets.push({ key: cKey, pathname: cPath, size: slice.size });
        }

        var presignJob = isSameOrigin
          ? fetch(SHANCHUAN_BASE + "/api/transfer/upload-token", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "r2-presign-batch", targets: targets })
            }).then(function (r) { return r.ok ? r.json() : { mode: "fallback" }; }).catch(function () { return { mode: "fallback" }; })
          : Promise.resolve({ mode: "fallback" });

        return presignJob
          .then(function (presignRes) {
            var r2Tokens = (presignRes && presignRes.mode === "r2" && presignRes.tokens) ? presignRes.tokens : null;
            var loadedArr = new Array(chunkTotal).fill(0);
            var completedChunks = [];
            var cursor = 0;
            var concurrency = Math.min(4, chunkTotal);

            function syncTotalProgress() {
              var sum = 0;
              for (var k = 0; k < loadedArr.length; k++) sum += loadedArr[k];
              reportSpeed(sum, blob.size);
            }

            function uploadOneChunk(ch) {
              var tk = r2Tokens && r2Tokens[ch.key];
              var p;
              if (tk && tk.putUrl && tk.publicUrl) {
                p = xhrPutBinary(tk.putUrl, ch.blob, { "Content-Type": actualMime }, function (l) {
                  loadedArr[ch.idx] = l;
                  syncTotalProgress();
                }).then(function () {
                  return tk.publicUrl;
                }).catch(function (err) {
                  if (err && err.message === "ABORTED") throw err;
                  return uploadChunkViaApi(ch);
                });
              } else {
                p = uploadChunkViaApi(ch);
              }
              return p.then(function (finalBlobUrl) {
                loadedArr[ch.idx] = ch.blob.size;
                syncTotalProgress();
                completedChunks.push({ idx: ch.idx, blobUrl: finalBlobUrl });
              });
            }

            function uploadChunkViaApi(ch) {
              var u = SHANCHUAN_BASE + "/api/transfer/" + encodeURIComponent(transferId) + "/blob" +
                keyQuery + (keyQuery ? "&" : "?") +
                "itemId=" + encodeURIComponent(itemId) +
                "&chunkIdx=" + ch.idx +
                "&name=" + encodeURIComponent(finalName) +
                "&mimeType=" + encodeURIComponent(actualMime);
              return xhrPutBinary(u, ch.blob, { "Content-Type": actualMime }, function (l) {
                loadedArr[ch.idx] = l;
                syncTotalProgress();
              }).then(function (j) {
                if (!j || !j.blobUrl) throw new Error("分片未返回云端地址");
                return j.blobUrl;
              });
            }

            var workers = [];
            for (var w = 0; w < concurrency; w++) {
              workers.push((function loop() {
                if (cursor >= chunks.length) return Promise.resolve();
                var ch = chunks[cursor++];
                return uploadOneChunk(ch).then(loop);
              })());
            }
            return Promise.all(workers).then(function () {
              completedChunks.sort(function (a, b) { return a.idx - b.idx; });
              return fetch(SHANCHUAN_BASE + "/api/transfer/" + encodeURIComponent(transferId) + keyQuery, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  items: [{
                    id: itemId,
                    chunkTotal: chunkTotal,
                    chunkSize: CHUNK_SIZE,
                    chunks: completedChunks,
                    size: blob.size,
                    mimeType: actualMime,
                    name: finalName
                  }]
                })
              }).then(function (pr) {
                if (!pr.ok) throw new Error("合并视频分片失败");
              });
            });
          })
          .then(function () {
            if (jobId !== _activeJobId) return null;
            updateQrProgress(100, "✅ 100% 高清视频已同步至闪传！手机扫码直接保存", "done");
            var entry = {
              id: transferId,
              secret: secret,
              shareUrl: shareUrl,
              expiresAt: manifestRes.expiresAt || (Date.now() + 72 * 3600 * 1000)
            };
            if (cacheKey) _qrCache[cacheKey] = entry;
            return entry;
          });
      })
      .catch(function (err) {
        if (jobId !== _activeJobId || (err && err.message === "ABORTED")) return null;
        updateQrProgress(100, "上传失败：" + (err && err.message ? err.message : "请检查网络后重试"), "err");
        return null;
      });
  }

  // =========================================================================
  // safeHtml2Canvas: 彻底解决第三方浏览器插件 (Tailwind v4 等) 或新版浏览器注入
  // oklch() / oklab() / lch() / lab() / hwb() / color-mix() / color() 导致
  // html2canvas 报错 "Attempting to parse an unsupported color function oklch"
  // 同时通过 ignoreElements 剪除无关编辑栏与插件节点，让导出速度提升 3~5 倍！
  // =========================================================================
  var _MODERN_COLOR_RE = /\b(?:oklch|oklab|lch|lab|hwb|color-mix|color|light-dark)\s*\(/i;
  var _MODERN_FN_HEAD = /\b(oklch|oklab|lch|lab|hwb|color-mix|color|light-dark)\s*\(/gi;
  var _c1x1 = null, _ctx1x1 = null, _probeEl = null;
  var _rgbaCache = Object.create(null);

  function ensureColorRasterizer() {
    if (!_c1x1 && typeof document !== "undefined") {
      _c1x1 = document.createElement("canvas");
      _c1x1.width = 1;
      _c1x1.height = 1;
      _ctx1x1 = _c1x1.getContext("2d", { willReadFrequently: true });
    }
    return _ctx1x1;
  }

  function modernExprToRgba(expr) {
    var key = expr.trim();
    if (_rgbaCache[key]) return _rgbaCache[key];
    // 若原始 <style> 文本中带有尚未展开的 var(--xxx)，留到克隆树 getComputedStyle 阶段再精准转换
    if (key.indexOf("var(") >= 0) return expr;

    var ctx = ensureColorRasterizer();
    if (!ctx) return "rgba(0,0,0,0)";

    var resolved = key;
    try {
      if (!_probeEl && document.body) {
        _probeEl = document.createElement("span");
        _probeEl.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:0;height:0;pointer-events:none;visibility:hidden;";
        document.body.appendChild(_probeEl);
      }
      if (_probeEl) {
        _probeEl.style.color = "rgba(0,0,0,0)";
        _probeEl.style.color = key;
        var csCol = window.getComputedStyle(_probeEl).color;
        if (csCol) resolved = csCol;
      }
    } catch (e) {}

    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = resolved;
      ctx.fillRect(0, 0, 1, 1);
      var d = ctx.getImageData(0, 0, 1, 1).data;
      var out;
      if (d[3] === 0) {
        out = "rgba(0,0,0,0)";
      } else if (d[3] === 255) {
        out = "rgb(" + d[0] + "," + d[1] + "," + d[2] + ")";
      } else {
        out = "rgba(" + d[0] + "," + d[1] + "," + d[2] + "," + Number((d[3] / 255).toFixed(4)) + ")";
      }
      _rgbaCache[key] = out;
      return out;
    } catch (e2) {
      return "rgba(0,0,0,0)";
    }
  }

  function replaceModernColorFns(text) {
    if (!text || !_MODERN_COLOR_RE.test(text)) return text;
    var out = "";
    var idx = 0;
    var len = text.length;
    _MODERN_FN_HEAD.lastIndex = 0;
    var m;
    while ((m = _MODERN_FN_HEAD.exec(text)) !== null) {
      var start = m.index;
      if (start < idx) continue;
      out += text.slice(idx, start);
      var openParen = start + m[0].length - 1;
      var depth = 1;
      var pos = openParen + 1;
      while (pos < len && depth > 0) {
        var ch = text.charCodeAt(pos);
        if (ch === 40) depth++;      // '('
        else if (ch === 41) depth--; // ')'
        pos++;
      }
      var fullExpr = text.slice(start, pos);
      out += modernExprToRgba(fullExpr);
      idx = pos;
      _MODERN_FN_HEAD.lastIndex = pos;
    }
    out += text.slice(idx);
    return out;
  }

  var _COLOR_PROPS = [
    "color",
    "background-color",
    "background-image",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "outline-color",
    "text-decoration-color",
    "column-rule-color",
    "box-shadow",
    "text-shadow",
    "-webkit-text-stroke-color",
    "caret-color",
    "accent-color",
    "fill",
    "stroke",
    "stop-color",
    "flood-color"
  ];

  function wrapGetComputedStyleWithColorProxy(win) {
    if (!win || !win.getComputedStyle || win.__h2cGcsProxied || typeof Proxy === "undefined") return null;
    var rawGcs = win.getComputedStyle.bind(win);
    win.__h2cGcsProxied = true;
    win.getComputedStyle = function (el, pseudo) {
      var decl = rawGcs(el, pseudo);
      if (!decl) return decl;
      return new Proxy(decl, {
        get: function (target, prop) {
          if (prop === "getPropertyValue") {
            return function (name) {
              var v = target.getPropertyValue(name);
              return typeof v === "string" && _MODERN_COLOR_RE.test(v) ? replaceModernColorFns(v) : v;
            };
          }
          var val = target[prop];
          if (typeof val === "function") return val.bind(target);
          if (typeof val === "string" && _MODERN_COLOR_RE.test(val)) {
            return replaceModernColorFns(val);
          }
          return val;
        }
      });
    };
    return function restoreGcs() {
      win.getComputedStyle = rawGcs;
      win.__h2cGcsProxied = false;
    };
  }

  function sanitizeClonedDocForH2C(doc) {
    if (!doc) return;
    if (doc.defaultView) {
      wrapGetComputedStyleWithColorProxy(doc.defaultView);
    }
    // 1) 移除克隆文档里所有浏览器扩展样式表与所有脚本
    var extLinks = doc.querySelectorAll("link[href], script");
    for (var i = 0; i < extLinks.length; i++) {
      var node = extLinks[i];
      if (node.tagName === "SCRIPT") {
        if (node.parentNode) node.parentNode.removeChild(node);
        continue;
      }
      var href = String(node.getAttribute("href") || "");
      if (/^(chrome-extension|moz-extension|safari-extension|edge-extension):/i.test(href)) {
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    }

    // 2) 将所有 <style> 标签中的 oklch/oklab/color-mix 等现代颜色函数批量转为 rgb/rgba
    var styles = doc.querySelectorAll("style");
    for (var s = 0; s < styles.length; s++) {
      var cssTxt = styles[s].textContent || "";
      if (_MODERN_COLOR_RE.test(cssTxt)) {
        styles[s].textContent = replaceModernColorFns(cssTxt);
      }
    }

    // 3) 遍历克隆文档中保留的所有元素及 ::before / ::after 伪元素计算样式，彻底清零任何残留 oklch
    var win = doc.defaultView || window;
    if (!win || !win.getComputedStyle) return;
    var allEls = [doc.documentElement, doc.body];
    var bodyNodes = doc.body ? doc.body.querySelectorAll("*") : [];
    for (var b = 0; b < bodyNodes.length; b++) allEls.push(bodyNodes[b]);

    var pseudoRules = [];
    var psUid = 0;

    for (var e = 0; e < allEls.length; e++) {
      var el = allEls[e];
      if (!el || !el.style) continue;

      var inlineSt = el.getAttribute && el.getAttribute("style");
      if (inlineSt && _MODERN_COLOR_RE.test(inlineSt)) {
        el.setAttribute("style", replaceModernColorFns(inlineSt));
      }

      var cs = win.getComputedStyle(el);
      for (var p = 0; p < _COLOR_PROPS.length; p++) {
        var prop = _COLOR_PROPS[p];
        var val = cs.getPropertyValue(prop);
        if (val && _MODERN_COLOR_RE.test(val)) {
          el.style.setProperty(prop, replaceModernColorFns(val), "important");
        }
      }

      // 检查 ::before 与 ::after 伪元素（Tailwind v4 常注入 *,::before,::after{border-color:oklch(...)}）
      var pseudos = ["::before", "::after"];
      for (var k = 0; k < 2; k++) {
        var ps = pseudos[k];
        var pcs = win.getComputedStyle(el, ps);
        if (!pcs) continue;
        var fixes = [];
        for (var pp = 0; pp < _COLOR_PROPS.length; pp++) {
          var pProp = _COLOR_PROPS[pp];
          var pVal = pcs.getPropertyValue(pProp);
          if (pVal && _MODERN_COLOR_RE.test(pVal)) {
            fixes.push(pProp + ":" + replaceModernColorFns(pVal) + " !important");
          }
        }
        if (fixes.length) {
          var tagAttr = el.getAttribute("data-h2c-ps");
          if (!tagAttr) {
            tagAttr = "p" + (++psUid);
            el.setAttribute("data-h2c-ps", tagAttr);
          }
          pseudoRules.push('[data-h2c-ps="' + tagAttr + '"]' + ps + "{" + fixes.join(";") + ";}");
        }
      }
    }

    if (pseudoRules.length && doc.head) {
      var fixStyle = doc.createElement("style");
      fixStyle.textContent = pseudoRules.join("\n");
      doc.head.appendChild(fixStyle);
    }
  }

  function safeHtml2Canvas(targetEl, opts) {
    if (typeof window.html2canvas !== "function") {
      return Promise.reject(new Error("截图引擎 html2canvas 未加载"));
    }
    opts = opts || {};
    var keepAncestors = new Set();
    var cur = targetEl;
    while (cur) {
      keepAncestors.add(cur);
      cur = cur.parentNode;
    }
    var userIgnore = opts.ignoreElements;
    var userOnClone = opts.onclone;

    var mergedOpts = Object.assign({}, opts, {
      ignoreElements: function (el) {
        if (typeof userIgnore === "function" && userIgnore(el)) return true;
        if (!el || !el.tagName) return false;
        if (el === document.documentElement || el === document.head || el === document.body) return false;
        if (el === _probeEl) return true;
        if (document.head && document.head.contains(el)) {
          if (el.tagName === "SCRIPT") return true;
          if (el.tagName === "LINK") {
            var h = String(el.getAttribute("href") || "");
            if (/^(chrome-extension|moz-extension|safari-extension|edge-extension):/i.test(h)) return true;
          }
          return false;
        }
        // 只克隆截图目标元素的祖先链与内部子孙节点，彻底隔离编辑栏与所有第三方浏览器插件悬浮窗 DOM！
        if (keepAncestors.has(el) || targetEl.contains(el)) return false;
        return true;
      },
      onclone: function (clonedDoc, clonedEl) {
        if (typeof userOnClone === "function") {
          userOnClone(clonedDoc, clonedEl);
        }
        sanitizeClonedDocForH2C(clonedDoc);
      }
    });

    var restoreMainGcs = wrapGetComputedStyleWithColorProxy(window);
    return window.html2canvas(targetEl, mergedOpts).then(
      function (cv) {
        if (restoreMainGcs) restoreMainGcs();
        return cv;
      },
      function (err) {
        if (restoreMainGcs) restoreMainGcs();
        throw err;
      }
    );
  }

  window.safeHtml2Canvas = safeHtml2Canvas;
  window.ShanchuanQR = {
    ICON_SVG: QR_ICON_SVG,
    BRAND_LOGO_SVG: BRAND_LOGO_SVG,
    SITE_URL: SHANCHUAN_BASE + "/",
    renderQrSvg: renderQrSvg,
    dataUrlToBlob: dataUrlToBlob,
    shareText: shareText,
    shareMedia: shareMedia,
    safeHtml2Canvas: safeHtml2Canvas
  };
})(typeof window !== "undefined" ? window : globalThis, typeof document !== "undefined" ? document : undefined);
