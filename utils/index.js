const winston = require('winston');

// Console transport works on both Node servers and read-only serverless runtimes.
// Never write request bodies, credentials or provider payloads to logs.
const logger = winston.createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [new winston.transports.Console()],
});

module.exports = { logger };
