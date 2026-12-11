import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError, requireAuth, validate } from '../middleware/index.js';
import { User } from '../models/index.js';

const email = z.email().max(200).transform((v) => v.toLowerCase());
// bcrypt only uses the first 72 bytes.
const password = z.string().min(8).max(72);

const session = (user) => ({
  token: jwt.sign({ sub: String(user._id) }, config.jwtSecret, { expiresIn: '7d' }),
  user: { id: user._id, name: user.name, email: user.email },
});

export const authRoutes = Router();

authRoutes.post('/register', validate(z.object({ name: z.string().trim().min(1).max(80), email, password })), async (req, res) => {
  const { name, email: address, password: secret } = req.valid;
  try {
    const user = await User.create({ name, email: address, passwordHash: await bcrypt.hash(secret, 12) });
    res.status(201).json(session(user));
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'That email is already registered');
    throw err;
  }
});

authRoutes.post('/login', validate(z.object({ email, password: z.string().max(72) })), async (req, res) => {
  const user = await User.findOne({ email: req.valid.email });
  if (!user || !(await bcrypt.compare(req.valid.password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  res.json(session(user));
});

authRoutes.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError(401, 'Please log in again');
  res.json({ user: { id: user._id, name: user.name, email: user.email } });
});
