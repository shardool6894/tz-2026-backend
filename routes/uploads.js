const express = require('express');
const router = express.Router();

const { signUploadRequest } = require('../controllers/uploadController');
const { requireGoogleRegistration } = require('../middleware/googleRegistration');
const limits = require('../middleware/rateLimits');

router.post('/sign', limits.uploadSign, requireGoogleRegistration, limits.uploadSignAccount, signUploadRequest);

module.exports = router;
