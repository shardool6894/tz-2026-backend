const NITW_DOMAIN = "nitw.ac.in";

const isNitwEmail = (email) => {
  if (typeof email !== "string") return false;
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0]) return false;
  const domain = parts[1];
  return domain === NITW_DOMAIN || domain.endsWith("." + NITW_DOMAIN);
};

const { folderFor } = require('../utils/uploads');

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || 'dpjrslhwg';

const CLOUDINARY_PATH = /^\/[A-Za-z0-9_-]+\/(image|raw)\/(upload|authenticated)\/(?:[A-Za-z0-9_,.-]+\/)*[A-Za-z0-9_.-]+$/;

// Set REQUIRE_SIGNED_UPLOADS=true once the frontend uploads through /api/uploads/sign. Until then
// the old public-preset URLs are still accepted so registration keeps working during the rollout.
const signedUploadsRequired = () => process.env.REQUIRE_SIGNED_UPLOADS === 'true';

// With `email` given and signed uploads required, the file must be a private upload inside that
// email's own folder, i.e. one the backend signed for this person.
const isOurCloudinaryUrl = (value, { email } = {}) => {
    if (typeof value !== 'string' || value.length > 500) return false;
    let url;
    try {
        url = new URL(value);
    } catch {
        return false;
    }
    // Only a plain delivery URL for an uploaded image/file: no credentials, port, query string,
    // fragment, path traversal or odd characters that could smuggle other content into the admin views.
    const plainOk = (
        url.protocol === 'https:' &&
        url.hostname === 'res.cloudinary.com' &&
        !url.username && !url.password && !url.port && !url.search && !url.hash &&
        CLOUDINARY_PATH.test(url.pathname) &&
        url.pathname.startsWith(`/${CLOUD_NAME}/`)
    );
    if (!plainOk || !signedUploadsRequired()) return plainOk;
    return (
        typeof email === 'string' && email !== '' &&
        /^\/[^/]+\/(image|raw)\/authenticated\//.test(url.pathname) &&
        url.pathname.includes(`/${folderFor(email)}/`)
    );
};

const normalizeTransactionId = (value) =>
    typeof value === 'string' ? value.trim().toUpperCase() : '';

const isValidTransactionId = (value) =>
    /^[A-Z0-9/_-]{6,64}$/.test(normalizeTransactionId(value));

const validateUploads = ({ email, idDocumentUrl, paymentScreenshotUrl, transactionId, requiresPayment }) => {
    // Fall back to the old lead-only rule if a caller doesn't pass the flag
    const needsPayment = requiresPayment ?? !isNitwEmail(email);

    if (!isOurCloudinaryUrl(idDocumentUrl, { email })) {
        return 'A valid ID document upload is required';
    }
    if (needsPayment && !isOurCloudinaryUrl(paymentScreenshotUrl, { email })) {
        return 'A valid payment screenshot upload is required when any team member is not from NITW';
    }
    if (needsPayment && !isValidTransactionId(transactionId)) {
        return 'A valid transaction ID / UTR is required when any team member is not from NITW';
    }
    return null;
};

module.exports = { isNitwEmail, isOurCloudinaryUrl, normalizeTransactionId, isValidTransactionId, validateUploads };
