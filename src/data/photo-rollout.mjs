// Two-stage, business-approved migration of the 16 existing public photos.
// Stage 1: seed and verify managed copies without removing static coverage.
// Stage 2: turn import off permanently and route old URLs to managed copies.
export const legacyImport = process.env.PHOTO_LEGACY_IMPORT !== undefined
  ? process.env.PHOTO_LEGACY_IMPORT === "true" : true;
export const legacyCutover = process.env.PHOTO_LEGACY_CUTOVER !== undefined
  ? process.env.PHOTO_LEGACY_CUTOVER === "true" : false;
