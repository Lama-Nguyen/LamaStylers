import * as crypto from 'node:crypto';

function createCloudinarySignature(params: any, apiSecret: any) {
  if (!apiSecret) throw new TypeError('Cloudinary API secret is required')
  const stringToSign = Object.keys(params)
    .filter((key: any) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key: any) => `${key}=${params[key]}`)
    .join('&')

  return crypto.createHash('sha1').update(stringToSign + apiSecret).digest('hex')
}

export { createCloudinarySignature };
