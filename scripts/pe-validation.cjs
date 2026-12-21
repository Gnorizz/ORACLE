'use strict';

const IMAGE_FILE_MACHINE_AMD64 = 0x8664;
const IMAGE_FILE_MACHINE_I386 = 0x014c;
const IMAGE_FILE_MACHINE_ARM64 = 0xaa64;
const IMAGE_FILE_DLL = 0x2000;
const IMAGE_NT_OPTIONAL_HDR32_MAGIC = 0x010b;
const IMAGE_NT_OPTIONAL_HDR64_MAGIC = 0x020b;

const DOS_HEADER_MIN_BYTES = 64;
const PE_HEADER_MIN_BYTES = 24; // 4-byte signature + 20-byte COFF header
const MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES = 112; // Fixed PE32+ header fields through NumberOfRvaAndSizes
const SECTION_HEADER_BYTES = 40;
const MAX_PE_SECTIONS = 96; // Windows PE loader maximum section count

function describeMachineType(machine) {
  if (machine === IMAGE_FILE_MACHINE_AMD64) return 'AMD64 (x64)';
  if (machine === IMAGE_FILE_MACHINE_I386) return 'i386 (x86)';
  if (machine === IMAGE_FILE_MACHINE_ARM64) return 'ARM64';
  return `0x${machine.toString(16)}`;
}

/**
 * Strictly validates that a binary buffer is structurally structured as a Windows
 * PE32+ AMD64 (0x8664) DLL with valid optional-header and section-table bounds.
 *
 * Note: PE structure validation does NOT prove Electron 45.8.2 ABI (150) or
 * runtime load compatibility — live loading inside Electron on Windows is still required.
 */
function validatePeAmd64Header(buffer, filePath = '<buffer>') {
  if (!Buffer.isBuffer(buffer) || buffer.length < DOS_HEADER_MIN_BYTES) {
    throw new Error(
      `Invalid native addon binary (${filePath}): truncated or missing Windows DOS/PE header (minimum ${DOS_HEADER_MIN_BYTES} bytes required).`
    );
  }

  // DOS magic "MZ"
  if (buffer[0] !== 0x4d || buffer[1] !== 0x5a) {
    throw new Error(
      `Invalid native addon binary (${filePath}): missing DOS MZ signature (not a Windows PE binary).`
    );
  }

  const peOffset = buffer.readUInt32LE(0x3c);
  if (
    !Number.isSafeInteger(peOffset) ||
    peOffset < DOS_HEADER_MIN_BYTES ||
    peOffset > buffer.length - PE_HEADER_MIN_BYTES
  ) {
    throw new Error(
      `Invalid native addon binary (${filePath}): PE header offset 0x${peOffset.toString(16)} is out of bounds.`
    );
  }

  // PE signature "PE\0\0"
  if (
    buffer[peOffset] !== 0x50 ||
    buffer[peOffset + 1] !== 0x45 ||
    buffer[peOffset + 2] !== 0x00 ||
    buffer[peOffset + 3] !== 0x00
  ) {
    throw new Error(
      `Invalid native addon binary (${filePath}): missing PE signature at offset 0x${peOffset.toString(16)}.`
    );
  }

  const machine = buffer.readUInt16LE(peOffset + 4);
  if (machine !== IMAGE_FILE_MACHINE_AMD64) {
    throw new Error(
      `Incompatible native addon architecture (${filePath}): expected Windows PE AMD64 (0x8664), found ${describeMachineType(machine)}.`
    );
  }

  const numberOfSections = buffer.readUInt16LE(peOffset + 6);
  if (numberOfSections < 1 || numberOfSections > MAX_PE_SECTIONS) {
    throw new Error(
      `Invalid native addon binary (${filePath}): invalid COFF section count ${numberOfSections} (expected 1..${MAX_PE_SECTIONS}).`
    );
  }

  const sizeOfOptionalHeader = buffer.readUInt16LE(peOffset + 20);
  if (sizeOfOptionalHeader < MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES) {
    throw new Error(
      `Invalid native addon binary (${filePath}): optional header size ${sizeOfOptionalHeader} is smaller than required PE32+ minimum (${MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES} bytes).`
    );
  }

  const characteristics = buffer.readUInt16LE(peOffset + 22);
  if ((characteristics & IMAGE_FILE_DLL) === 0) {
    throw new Error(
      `Invalid native addon binary (${filePath}): COFF characteristics 0x${characteristics.toString(16)} missing IMAGE_FILE_DLL (0x2000).`
    );
  }

  const optionalHeaderOffset = peOffset + PE_HEADER_MIN_BYTES;
  if (optionalHeaderOffset > buffer.length - sizeOfOptionalHeader) {
    throw new Error(
      `Invalid native addon binary (${filePath}): optional header extends out of bounds.`
    );
  }

  const optionalHeaderMagic = buffer.readUInt16LE(optionalHeaderOffset);
  if (optionalHeaderMagic === IMAGE_NT_OPTIONAL_HDR32_MAGIC) {
    throw new Error(
      `Incompatible native addon format (${filePath}): found PE32 (0x010b) instead of PE32+ (0x020b).`
    );
  }
  if (optionalHeaderMagic !== IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    throw new Error(
      `Invalid native addon binary (${filePath}): missing PE32+ optional header magic (expected 0x020b, found 0x${optionalHeaderMagic.toString(16)}).`
    );
  }

  const sectionTableOffset = optionalHeaderOffset + sizeOfOptionalHeader;
  const sectionTableSize = numberOfSections * SECTION_HEADER_BYTES;
  if (
    !Number.isSafeInteger(sectionTableOffset) ||
    !Number.isSafeInteger(sectionTableSize) ||
    sectionTableOffset > buffer.length ||
    sectionTableSize > buffer.length - sectionTableOffset
  ) {
    throw new Error(
      `Invalid native addon binary (${filePath}): section table is truncated or out of bounds.`
    );
  }

  return {
    peOffset,
    machine,
    architecture: 'x64',
    optionalHeaderMagic,
    characteristics,
    numberOfSections,
    sizeOfOptionalHeader,
    sectionTableOffset,
    sectionTableSize,
  };
}

module.exports = {
  IMAGE_FILE_MACHINE_AMD64,
  IMAGE_FILE_DLL,
  IMAGE_NT_OPTIONAL_HDR32_MAGIC,
  IMAGE_NT_OPTIONAL_HDR64_MAGIC,
  MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES,
  SECTION_HEADER_BYTES,
  MAX_PE_SECTIONS,
  validatePeAmd64Header,
};
