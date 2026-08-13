const fs = require('fs');
const key = fs.readFileSync('./zap-shift-d9fad-firebase-adminsdk-fbsvc-74f86553c6.json', 'utf8')
const base64 = Buffer.from(key).toString('base64')
console.log(base64)