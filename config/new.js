const crypto = require('crypto');

// Generate a 32-byte (256-bit) random string, encoded as base64
const jwtSecret = crypto.randomBytes(32).toString('base64');
console.log(jwtSecret);