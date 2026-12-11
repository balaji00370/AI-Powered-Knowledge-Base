import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import multer from 'multer';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid id');

/** Validates req.body / req.query / req.params and stores the result on req.valid. */
export const validate = (schema, from = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[from] ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    return next(new HttpError(400, `${issue.path.join('.') || from}: ${issue.message}`));
  }
  req.valid = { ...req.valid, ...result.data };
  next();
};

export function requireAuth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  try {
    req.userId = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }).sub;
    next();
  } catch {
    next(new HttpError(401, 'Please log in again'));
  }
}

const limiter = (limit, windowMinutes, extra = {}) => rateLimit({
  windowMs: windowMinutes * 60_000,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  ...extra,
});

export const makeLimiters = () => ({
  general: limiter(600, 15),
  auth: limiter(30, 15),
  // Paid API calls: limit per user rather than per IP.
  ai: limiter(30, 5, { keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip) }),
});

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = err.status ?? 500;
  let message = err.message;
  if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    if (status === 413) message = `File is larger than ${config.maxFileBytes / 1024 / 1024} MB`;
  }
  if (status >= 500) {
    console.error(err);
    message = 'Something went wrong';
  }
  res.status(status).json({ error: message });
}
