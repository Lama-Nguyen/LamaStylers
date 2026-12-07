// Cloudinary public IDs include folder separators; DB IDs are one path segment.
// Keep the original public ID in the document data for Cloudinary cleanup.
export const pendingUploadDocId = publicId => {
  if (typeof publicId !== 'string' || publicId.length === 0) {
    throw new TypeError('Cloudinary public ID must be a non-empty string')
  }
  return encodeURIComponent(publicId)
}
