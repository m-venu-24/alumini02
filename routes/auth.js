import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User, Notification } from "../models/index.js";
import { sign, validate, requireAuth, audit } from "../middleware/auth.js";

const r = Router();
const isProd = process.env.NODE_ENV === "production";
const cookie = { 
  httpOnly: true, 
  sameSite: isProd ? "none" : "lax", 
  secure: isProd, 
  maxAge: 7 * 864e5,
  domain: isProd ? undefined : undefined // Let browser handle domain
};
const safeUser = (u) => ({
  _id: u._id, id: u._id, name: u.name, email: u.email, role: u.role,
  dateOfBirth: u.dateOfBirth || null, accountStatus: u.accountStatus, verificationStatus: u.verificationStatus, profile: u.profile || {},
});

const profileSchema = z.object({
  department: z.string().trim().optional(),
  year: z.coerce.number().int().min(1).max(6).optional(),
  batch: z.string().trim().optional(),
  employer: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  bio: z.string().trim().optional(),
  skills: z.array(z.string().trim()).optional(),
  expertise: z.array(z.string().trim()).optional(),
  interests: z.array(z.string().trim()).optional(),
}).optional();

r.post("/register", validate(z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["student", "alumni"]).default("student"),
  dateOfBirth: z.string().optional(),
  profile: profileSchema,
})), async (req, res, next) => {
  try {
    if (await User.findOne({ email: req.body.email })) return res.status(409).json({ error: "Email already registered" });
    const u = await User.create({
      name: req.body.name,
      email: req.body.email,
      role: req.body.role,
      dateOfBirth: req.body.dateOfBirth ? new Date(req.body.dateOfBirth) : undefined,
      profile: req.body.profile || {},
      passwordHash: await bcrypt.hash(req.body.password, 12),
    });
    await Notification.create({
      recipientId: u._id,
      type: "account",
      message: "Welcome to Alumni Bridge! Your account is awaiting institutional verification.",
    });
    await audit(u._id, "user.register", "User", u._id, { role: u.role });
    const token = sign(u);
    res.cookie("token", token, cookie).status(201).json({ ...safeUser(u), token });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ error: "Email already registered" });
    next(err);
  }
});

r.post("/login", validate(z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
})), async (req, res, next) => {
  try {
    const u = await User.findOne({ email: req.body.email }).select("+passwordHash");
    if (!u || !u.passwordHash || !(await bcrypt.compare(req.body.password, u.passwordHash))) return res.status(401).json({ error: "Wrong email or password" });
    if (u.accountStatus !== "active") return res.status(403).json({ error: "Account is suspended" });
    const token = sign(u);
    res.cookie("token", token, cookie).json({ ...safeUser(u), token });
  } catch (err) {
    next(err);
  }
});

r.post("/logout", (_q, res) => res.clearCookie("token", { httpOnly: cookie.httpOnly, sameSite: cookie.sameSite, secure: cookie.secure }).json({ ok: true }));
r.get("/me", requireAuth, (req, res) => res.json(safeUser(req.user)));

r.patch("/profile", requireAuth, validate(z.object({
  name: z.string().trim().min(2).optional(),
  dateOfBirth: z.string().optional(),
  profile: profileSchema,
})), async (req, res, next) => {
  try {
    const updates = {};
    if (req.body.name) updates.name = req.body.name;
    if (req.body.dateOfBirth) updates.dateOfBirth = new Date(req.body.dateOfBirth);
    if (req.body.profile) updates.profile = { ...(req.user.profile?.toObject?.() || req.user.profile || {}), ...req.body.profile };
    const u = await User.findByIdAndUpdate(req.user._id, updates, { new: true });
    await audit(req.user._id, "user.profile.update", "User", u._id);
    res.json(safeUser(u));
  } catch (err) {
    next(err);
  }
});

export default r;
