import { crc32 } from "node:zlib";

/**
 * No release stored a PNG in a record, but `sketchi@0.0.1` could export into the record directory,
 * and a file can be copied there. A `diagram.png` the manifest cannot list keeps the record or
 * revision unreadable, with the errors earlier releases gave.
 */
export const STRAY_PNG_FILE = "diagram.png";

/** PNG framing: signature, a nonzero IHDR and IEND, each with a valid CRC. */
export function hasPngStructure(bytes: Uint8Array): boolean {
	const signature = [137, 80, 78, 71, 13, 10, 26, 10];
	const end = bytes.byteLength - 12;
	return (
		bytes.byteLength >= 45 &&
		signature.every((byte, index) => bytes[index] === byte) &&
		readUint32(bytes, 8) === 13 &&
		String.fromCharCode(...bytes.subarray(12, 16)) === "IHDR" &&
		readUint32(bytes, 16) > 0 &&
		readUint32(bytes, 20) > 0 &&
		crc32(bytes.subarray(12, 29)) === readUint32(bytes, 29) &&
		readUint32(bytes, end) === 0 &&
		String.fromCharCode(...bytes.subarray(end + 4, end + 8)) === "IEND" &&
		crc32(bytes.subarray(end + 4, end + 8)) === readUint32(bytes, end + 8)
	);
}

function readUint32(bytes: Uint8Array, offset: number): number {
	return (
		((bytes[offset]! << 24) |
			(bytes[offset + 1]! << 16) |
			(bytes[offset + 2]! << 8) |
			bytes[offset + 3]!) >>>
		0
	);
}
